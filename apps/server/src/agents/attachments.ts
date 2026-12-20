// Chat reference images. Stored under <dataDir>/projects/<id>/attachments (never project assets, never git) and
// served to agents through the `attachment_read` tool, scaled to at most 1280 px. Owner: lane FX10.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ToolError, type ToolOutputs } from '@motion-studio/agents';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PROJECT = 40;
export const MAX_SENT_ENTRIES = 200;
export const MAX_SIDE = 1280;
/** Uploads that were never sent with a message are deleted after this long (checked on upload and send). */
export const UNSENT_TTL_MS = 60 * 60 * 1000;
const SENT_FILE = '.sent.json';

// Per-project directory mutexes so concurrent save/markSent/remove/sweep calls never lose updates or race.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const task = (locks.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = task.then(
    () => undefined,
    () => undefined,
  );
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return task;
}

const TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
export const ATTACHMENT_MIME = /^image\/(png|jpeg|webp|gif)$/;

function sniff(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  if (bytes.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
}

// One grammar for saving and reading, so every name the saver returns (and the prompt lists) can be read back:
// a first character from FIRST, then up to 110 characters from REST, then an image extension.
const FIRST = 'A-Za-z0-9_';
const REST = 'A-Za-z0-9._-';
const EXTENSIONS = ['png', 'jpg', 'webp', 'gif'];
const VALID_NAME = new RegExp(`^[${FIRST}][${REST}]{0,110}\\.(${EXTENSIONS.join('|')})$`);
export const isAttachmentName = (name: string) => VALID_NAME.test(name);

/** A safe file name in the grammar above: no path, no spaces or unicode; unusable names become "image". */
export function safeName(raw: string, ext: string): string {
  const base = raw
    .replace(/^.*[\\/]/, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(new RegExp(`[^${REST}]+`, 'g'), '-')
    .replace(new RegExp(`^[^${FIRST}]+`), '')
    .slice(0, 60);
  return `${base || 'image'}.${ext}`;
}

function scale(input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'pipe',
        '-i',
        'pipe:0',
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${MAX_SIDE},iw)':'min(${MAX_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        'pipe:1',
      ],
      { windowsHide: true, timeout: 30000, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const chunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.once('error', reject);
    child.stdin.on('error', () => {});
    child.once('close', (code) => {
      const out = Buffer.concat(chunks);
      if (code === 0 && out.length) resolve(out);
      else reject(new Error('ffmpeg failed'));
    });
    child.stdin.end(input);
  });
}

/** PNG width and height from the IHDR chunk. */
function pngSize(bytes: Buffer) {
  if (sniff(bytes) !== 'image/png' || bytes.length < 24) return {};
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export class Attachments {
  constructor(private readonly root: (projectId: string) => string) {}
  private dir(projectId: string) {
    return join(this.root(projectId), 'attachments');
  }

  async save(projectId: string, rawName: string, bytes: Buffer): Promise<{ name: string; size: number }> {
    if (!bytes.length) throw new ToolError('Empty image.');
    if (bytes.length > MAX_ATTACHMENT_BYTES) throw new ToolError('Image exceeds 10 MiB.');
    const mime = sniff(bytes);
    if (!mime) throw new ToolError('Attach a PNG, JPEG, WebP or GIF image.');
    const dir = this.dir(projectId);
    return withLock(dir, async () => {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await this.sweepUnlocked(dir, UNSENT_TTL_MS, Date.now());
      const existing = new Set((await readdir(dir)).filter(isAttachmentName));
      if (existing.size >= MAX_ATTACHMENTS_PER_PROJECT)
        throw new ToolError('Too many attachments for this project.');
      const ext = TYPES[mime] as string;
      const first = safeName(rawName, ext);
      let name = first;
      for (let n = 2; existing.has(name); n++) name = first.replace(/(\.[a-z]+)$/, `-${n}$1`);
      if (!isAttachmentName(name))
        throw new ToolError('Could not name this image. Rename the file and try again.');
      await writeFile(join(dir, name), bytes, { mode: 0o600, flag: 'wx' });
      return { name, size: bytes.length };
    });
  }

  private async sentSet(dir: string): Promise<Set<string>> {
    try {
      const parsed: unknown = JSON.parse(await readFile(join(dir, SENT_FILE), 'utf8'));
      if (!Array.isArray(parsed)) return new Set();
      return new Set(
        parsed.filter((name): name is string => typeof name === 'string' && isAttachmentName(name)),
      );
    } catch {
      return new Set();
    }
  }

  private async writeSentAtomic(dir: string, entries: string[]) {
    const temp = join(dir, `.sent.${randomUUID()}.tmp`);
    try {
      const handle = await open(temp, 'wx', 0o600);
      try {
        await handle.writeFile(JSON.stringify(entries));
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (process.platform !== 'win32') await chmod(temp, 0o600);
      await rename(temp, join(dir, SENT_FILE));
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  /** Record that these images were sent with a chat message. Only sent images survive cleanup. */
  async markSent(projectId: string, names: readonly string[]) {
    const valid = names.filter((name) => isAttachmentName(name));
    if (!valid.length) return;
    const dir = this.dir(projectId);
    await withLock(dir, async () => {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const sent = await this.sentSet(dir);
      // Move newly sent names to the end so recently sent entries survive pruning.
      for (const name of valid) {
        sent.delete(name);
        sent.add(name);
      }
      let entries = [...sent];
      if (entries.length > MAX_SENT_ENTRIES) {
        const onDisk = new Set((await readdir(dir)).filter(isAttachmentName));
        const live = entries.filter((name) => onDisk.has(name));
        entries = live.length <= MAX_SENT_ENTRIES ? live : live.slice(-MAX_SENT_ENTRIES);
      }
      await this.writeSentAtomic(dir, entries);
    });
  }

  /** Delete an upload the user removed before sending. Sent images are kept. Returns whether a file was removed. */
  async remove(projectId: string, name: string): Promise<boolean> {
    if (!isAttachmentName(name)) return false;
    const dir = this.dir(projectId);
    return withLock(dir, async () => {
      if ((await this.sentSet(dir)).has(name)) return false;
      try {
        await rm(join(dir, name));
        return true;
      } catch {
        return false;
      }
    });
  }

  private async sweepUnlocked(dir: string, ttlMs: number, now: number) {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    const sent = await this.sentSet(dir);
    for (const name of names) {
      if (!isAttachmentName(name) || sent.has(name)) continue;
      try {
        const file = join(dir, name);
        if (now - (await stat(file)).mtimeMs > ttlMs) await rm(file);
      } catch {
        /* already gone */
      }
    }
  }

  /** Delete unsent uploads older than `ttlMs`. */
  async sweep(projectId: string, ttlMs = UNSENT_TTL_MS, now = Date.now()) {
    const dir = this.dir(projectId);
    await withLock(dir, () => this.sweepUnlocked(dir, ttlMs, now));
  }

  async info(projectId: string, names: readonly string[]): Promise<{ name: string; size: number }[]> {
    const out: { name: string; size: number }[] = [];
    for (const name of new Set(names)) {
      if (!isAttachmentName(name)) continue;
      try {
        out.push({ name, size: (await stat(join(this.dir(projectId), name))).size });
      } catch {
        /* skipped: unknown name */
      }
    }
    return out;
  }

  async read(projectId: string, name: string): Promise<ToolOutputs['attachment_read']> {
    if (!isAttachmentName(name)) throw new ToolError('Unknown attachment name. Use a name from the prompt.');
    let bytes: Buffer;
    try {
      bytes = await readFile(join(this.dir(projectId), name));
    } catch {
      throw new ToolError('Unknown attachment name. Use a name from the prompt.');
    }
    try {
      const png = await scale(bytes);
      return { name, mimeType: 'image/png', imageBase64: png.toString('base64'), ...pngSize(png) };
    } catch {
      // No ffmpeg: small images go through unscaled, large ones cannot be shown safely.
      if (bytes.length > 3 * 1024 * 1024)
        throw new ToolError('Image is too large to show and ffmpeg is unavailable to scale it.');
      return { name, mimeType: sniff(bytes) ?? 'image/png', imageBase64: bytes.toString('base64') };
    }
  }
}

export const attachmentsFor = (dataDir: string) => new Attachments((id) => join(dataDir, 'projects', id));
