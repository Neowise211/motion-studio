import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AgentTurn } from '@motion-studio/agents';
import { IdSchema } from '@motion-studio/core';
import { z } from 'zod';

/** What the next turn gets: at most this many turns and bytes, newest kept. */
export const MAX_HISTORY_TURNS = 12;
export const MAX_HISTORY_BYTES = 24 * 1024;
const MAX_STORED_TURNS = 60;
const MAX_TEXT = 8000;
const FILE = 'chat.json';

const EntrySchema = z.object({
  runId: IdSchema,
  at: z.string(),
  provider: z.string().max(40),
  prompt: z.string(),
  /** The agent's final text (as far as it got). */
  text: z.string(),
  status: z.enum(['done', 'cancelled', 'error']),
  proposalIds: z.array(IdSchema),
  /** Failure message when the turn did not finish. */
  error: z.string().optional(),
});
export type HistoryEntry = z.infer<typeof EntrySchema>;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… [cut]` : text);

/**
 * The turns as prompt messages, newest kept: at most 12 turns and 24 KB. `statuses` gives the final status of
 * each proposal id (a proposal that no longer exists is "removed").
 */
export function historyFor(
  entries: HistoryEntry[],
  statuses: ReadonlyMap<string, string>,
): AgentTurn['history'] {
  const out: AgentTurn['history'] = [];
  let bytes = 0;
  for (const entry of entries.slice(-MAX_HISTORY_TURNS).reverse()) {
    const lines = [clip(entry.text, 3000) || '(no text)'];
    if (entry.proposalIds.length)
      lines.push(
        `Proposals: ${entry.proposalIds.map((id) => `${id} (${statuses.get(id) ?? 'removed'})`).join(', ')}.`,
      );
    if (entry.status !== 'done')
      lines.push(
        entry.status === 'cancelled'
          ? 'This turn was stopped by the user.'
          : `This turn failed: ${entry.error ?? 'unknown error'}`,
      );
    const pair: AgentTurn['history'] = [
      { role: 'user', text: clip(entry.prompt, 2000) },
      { role: 'assistant', text: lines.join('\n') },
    ];
    const size = pair.reduce((n, m) => n + Buffer.byteLength(m.text) + 16, 0);
    if (bytes + size > MAX_HISTORY_BYTES) break;
    bytes += size;
    out.unshift(...pair);
  }
  return out;
}

/** The per-project conversation, in `<data dir>/projects/<id>/chat.json`. Not part of the project document. */
export class ChatHistory {
  private readonly queue = new Map<string, Promise<unknown>>();
  constructor(private readonly root: string) {}
  private file(projectId: string) {
    return join(this.root, IdSchema.parse(projectId), FILE);
  }
  async load(projectId: string): Promise<HistoryEntry[]> {
    await this.queue.get(projectId);
    return this.read(projectId);
  }
  private async read(projectId: string): Promise<HistoryEntry[]> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.file(projectId), 'utf8'));
      if (!Array.isArray(raw)) return [];
      return raw.flatMap((item) => {
        const parsed = EntrySchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      });
    } catch {
      return [];
    }
  }
  private serial<T>(projectId: string, task: () => Promise<T>) {
    const run = Promise.resolve(this.queue.get(projectId)).then(task, task);
    const tail = run.catch(() => {});
    this.queue.set(projectId, tail);
    void tail.then(() => {
      if (this.queue.get(projectId) === tail) this.queue.delete(projectId);
    });
    return run;
  }
  private async write(projectId: string, entries: HistoryEntry[]) {
    const file = this.file(projectId);
    await mkdir(join(file, '..'), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(entries), { mode: 0o600 });
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }
  append(projectId: string, entry: HistoryEntry) {
    return this.serial(projectId, async () => {
      const current = await this.read(projectId);
      const next = [
        ...current.filter((e) => e.runId !== entry.runId),
        { ...entry, text: clip(entry.text, MAX_TEXT) },
      ];
      await this.write(projectId, next.slice(-MAX_STORED_TURNS));
    });
  }
  /** "New conversation". */
  clear(projectId: string) {
    return this.serial(projectId, async () => {
      await rm(this.file(projectId), { force: true });
    });
  }
  async flush() {
    await Promise.all(this.queue.values());
  }
}
