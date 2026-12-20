import { randomUUID } from 'node:crypto';
import { open, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { IdSchema, type Proposal, ProposalSchema } from '@motion-studio/core';

export const MAX_PROPOSALS_PER_PROJECT = 50;
const FILE = 'proposals.json';

/**
 * Keeps at most `max` proposals of one project. Oldest non-pending ones go first; pending ones are only
 * dropped (oldest first) when nothing else is left to drop. Input and output are in creation order.
 */
export function prune(list: Proposal[], max = MAX_PROPOSALS_PER_PROJECT): Proposal[] {
  let excess = list.length - max;
  if (excess <= 0) return list;
  const drop = new Set<string>();
  for (const pass of [false, true]) {
    for (const p of list) {
      if (excess <= 0) break;
      if (drop.has(p.id) || (!pass && p.status === 'pending')) continue;
      drop.add(p.id);
      excess--;
    }
  }
  return list.filter((p) => !drop.has(p.id));
}

async function writeAtomic(path: string, data: string) {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** One `proposals.json` per project directory. Holds only validated `Proposal` records, never transcripts. */
export class ProposalDisk {
  private readonly queues = new Map<string, Promise<void>>();
  constructor(private readonly root: string) {}

  /** Every readable proposal on disk, oldest first. Corrupt files and invalid entries are skipped. */
  async loadAll(): Promise<Proposal[]> {
    const all: Proposal[] = [];
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(this.root, { withFileTypes: true });
    } catch {
      return all;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !IdSchema.safeParse(entry.name).success) continue;
      try {
        const raw: unknown = JSON.parse(await readFile(join(this.root, entry.name, FILE), 'utf8'));
        if (!Array.isArray(raw)) continue;
        for (const item of raw) {
          const parsed = ProposalSchema.safeParse(item);
          if (parsed.success && parsed.data.projectId === entry.name) all.push(parsed.data);
        }
      } catch {
        // missing or corrupt file: start with no proposals for this project
      }
    }
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Writes are serialized per project; the latest snapshot wins. */
  save(projectId: string, list: Proposal[]): Promise<void> {
    if (!IdSchema.safeParse(projectId).success) return Promise.resolve();
    const data = JSON.stringify(list);
    const next = (this.queues.get(projectId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => writeAtomic(join(this.root, projectId, FILE), data))
      .catch(() => undefined); // best effort: a failed save must not fail the edit
    this.queues.set(projectId, next);
    return next;
  }

  async flush() {
    await Promise.all(this.queues.values());
  }
}
