// The one place that reads and writes `<dataDir>/config.json`. Every writer (ElevenLabs key, image model, agent
// session settings) goes through `updateConfig`: updates run one at a time per file inside this process, each
// is read-modify-write on the freshly read file, unknown keys are kept, and the file is replaced atomically
// (temp file in the same directory, mode 600, rename). A file that exists but is unreadable or malformed is
// never overwritten: the update fails with a `ConfigError`.
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { HttpError } from '../http/errors';

export type Config = Record<string, unknown>;

export type AgentFinishSettings = {
  autoApplyProposals: boolean;
  allowAgentExport: boolean;
  allowAssetImport: boolean;
  importRoots: string[];
};

export const DEFAULT_AGENT_FINISH_SETTINGS: AgentFinishSettings = {
  autoApplyProposals: false,
  allowAgentExport: false,
  allowAssetImport: false,
  importRoots: [],
};

function parseEnvBool(value: string | undefined): boolean | undefined {
  const normalized = value?.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
}

function parseImportRoots(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is string =>
      typeof entry === 'string' && entry.length > 0 && !entry.includes('\0') && isAbsolute(entry),
  );
}

function parseEnvImportRoots(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return value
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !entry.includes('\0') && isAbsolute(entry));
}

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

/**
 * Resolve opt-in agent finish settings. Defaults are all `false` / `[]`.
 * Precedence: env (`MOTION_AUTO_APPLY`, `MOTION_ALLOW_AGENT_EXPORT`, `MOTION_ALLOW_ASSET_IMPORT`,
 * `MOTION_IMPORT_ROOTS`) overrides `config.json`, which overrides defaults.
 */
export async function readAgentFinishSettings(dataDir?: string): Promise<AgentFinishSettings> {
  const stored = typeof dataDir === 'string' ? await readConfig(dataDir) : {};
  const autoApply = parseEnvBool(process.env.MOTION_AUTO_APPLY);
  const allowExport = parseEnvBool(process.env.MOTION_ALLOW_AGENT_EXPORT);
  const allowImport = parseEnvBool(process.env.MOTION_ALLOW_ASSET_IMPORT);
  const envRoots = parseEnvImportRoots(process.env.MOTION_IMPORT_ROOTS);
  return {
    autoApplyProposals: autoApply ?? stored.autoApplyProposals === true,
    allowAgentExport: allowExport ?? stored.allowAgentExport === true,
    allowAssetImport: allowImport ?? stored.allowAssetImport === true,
    importRoots: envRoots ?? parseImportRoots(stored.importRoots),
  };
}

/** Persist opt-in agent finish settings to config.json through the serialized atomic writer. */
export const writeAgentFinishSettings = (dataDir: string, patch: Partial<AgentFinishSettings>) =>
  updateConfig(dataDir, (config) => {
    if (patch.autoApplyProposals !== undefined) config.autoApplyProposals = patch.autoApplyProposals;
    if (patch.allowAgentExport !== undefined) config.allowAgentExport = patch.allowAgentExport;
    if (patch.allowAssetImport !== undefined) config.allowAssetImport = patch.allowAssetImport;
    if (patch.importRoots !== undefined) config.importRoots = patch.importRoots;
  });
