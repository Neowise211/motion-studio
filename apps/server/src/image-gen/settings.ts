import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { ServerContext } from '../context';

export type ImageEndpoint = { baseURL: string; apiKey?: string; model?: string };

const configFile = (dataDir: string) => join(dataDir, 'config.json');

/** Parsed `config.json`, or `{}` when absent, unreadable or readable by group/others (mode must be 600). */
async function readConfig(dataDir: string): Promise<Record<string, unknown>> {
  const file = configFile(dataDir);
  try {
    if (process.platform !== 'win32' && (await stat(file)).mode & 0o077) return {};
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const Openai = z.object({ baseURL: z.string().min(1), apiKey: z.string().optional() }).passthrough();

/**
 * The same OpenAI-compatible endpoint the chat adapter reads: env first (never mixing credentials from
 * different sources), then the app options, then `config.json` (`openai` object or top-level keys).
 */
export async function readImageEndpoint(ctx: ServerContext): Promise<ImageEndpoint | undefined> {
  const stored = await readConfig(ctx.dataDir);
  const imageModel =
    typeof stored.imageModel === 'string' && stored.imageModel ? stored.imageModel : undefined;
  const { MOTION_OPENAI_BASE_URL: baseURL, MOTION_OPENAI_API_KEY: apiKey } = process.env;
  if (baseURL || apiKey) return baseURL ? { baseURL, apiKey, model: imageModel } : undefined;
  const configured = ctx.options.agents?.openai;
  if (configured?.baseURL)
    return { baseURL: configured.baseURL, apiKey: configured.apiKey, model: imageModel };
  const parsed = Openai.safeParse(stored.openai ?? stored);
  return parsed.success
    ? { baseURL: parsed.data.baseURL, apiKey: parsed.data.apiKey, model: imageModel }
    : undefined;
}

/** Set or clear one key of `config.json`, keeping every other key. The file is written with mode 600. */
export async function writeConfigValue(dataDir: string, name: string, value: string | undefined) {
  const file = configFile(dataDir);
  let current: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) current = parsed;
  } catch {
    /* absent config */
  }
  if (value) current[name] = value;
  else delete current[name];
  await writeFile(file, `${JSON.stringify(current, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') await chmod(file, 0o600);
}

export async function readImageModel(ctx: ServerContext): Promise<string | undefined> {
  const stored = await readConfig(ctx.dataDir);
  return typeof stored.imageModel === 'string' && stored.imageModel ? stored.imageModel : undefined;
}
