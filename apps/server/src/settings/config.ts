// The one place that reads and writes `<dataDir>/config.json`. Every writer (ElevenLabs key, image model, agent
// session settings) goes through `updateConfig`: updates run one at a time per file inside this process, each
// is read-modify-write on the freshly read file, unknown keys are kept, and the file is replaced atomically
// (temp file in the same directory, mode 600, rename). A file that exists but is unreadable or malformed is
// never overwritten: the update fails with a `ConfigError`.
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from '../http/errors';

export type Config = Record<string, unknown>;

/** Maps to HTTP 409 with a message the settings UI can show. */
export class ConfigError extends HttpError {
  constructor(message: string) {
    super(409, { code: 'INVALID_INPUT', message });
  }
}

const file = (dataDir: string) => join(dataDir, 'config.json');
const isRecord = (value: unknown): value is Config =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Parsed config for reading settings. Absent, unreadable, malformed or group/other-readable files give `{}`,
 * so secrets in a file with loose permissions are never used.
 */
export async function readConfig(dataDir: string): Promise<Config> {
  const path = file(dataDir);
  try {
    if (process.platform !== 'win32' && (await stat(path)).mode & 0o077) return {};
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function readForUpdate(path: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new ConfigError(
      'config.json could not be read. Fix its permissions or remove it, then save again.',
    );
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed)) return parsed;
  } catch {
    /* reported below */
  }
  throw new ConfigError('config.json is not a valid JSON object. Fix or remove it, then save again.');
}

const queues = new Map<string, Promise<unknown>>();

/**
 * Change config.json under the in-process mutex. `change` receives a copy of the current content (keep unknown
 * keys; delete a key to clear it) and returns nothing. Resolves with the content that was written.
 */
export function updateConfig(dataDir: string, change: (config: Config) => void): Promise<Config> {
  const path = file(dataDir);
  const run = async () => {
    const config = structuredClone(await readForUpdate(path));
    change(config);
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const temp = join(dataDir, `.config.${randomUUID()}.tmp`);
    try {
      const handle = await open(temp, 'wx', 0o600);
      try {
        await handle.writeFile(`${JSON.stringify(config, null, 2)}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (process.platform !== 'win32') await chmod(temp, 0o600);
      await rename(temp, path);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    return config;
  };
  const task = (queues.get(path) ?? Promise.resolve()).then(run, run);
  const tail = task.then(
    () => undefined,
    () => undefined,
  );
  queues.set(path, tail);
  void tail.then(() => {
    if (queues.get(path) === tail) queues.delete(path);
  });
  return task;
}

/** Set (string) or clear (undefined) one top-level key. */
export const setConfigValue = (dataDir: string, name: string, value: string | undefined) =>
  updateConfig(dataDir, (config) => {
    if (value) config[name] = value;
    else delete config[name];
  });
