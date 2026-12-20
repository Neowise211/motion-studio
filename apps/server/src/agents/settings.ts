import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ServerContext } from '../context';

export const DEFAULT_TURN_MINUTES = 3;
export const MIN_TURN_MINUTES = 1;
export const MAX_TURN_MINUTES = 60;
export type TurnMinutes = { minutes: number; source: 'env' | 'config' | 'default' };

const configFile = (dataDir: string) => join(dataDir, 'config.json');

async function readStored(dataDir: string): Promise<Record<string, unknown>> {
  const file = configFile(dataDir);
  try {
    if (process.platform !== 'win32' && (await stat(file)).mode & 0o077) return {};
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** A whole number of minutes in 1-60, or undefined for anything else. */
export function parseMinutes(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= MIN_TURN_MINUTES && n <= MAX_TURN_MINUTES
    ? n
    : undefined;
}

/** How long one chat turn may run: env `MOTION_AGENT_TURN_MINUTES`, then `agentTurnMinutes` in config.json, then 3. */
export async function turnMinutes(ctx: ServerContext): Promise<TurnMinutes> {
  const fromEnv = parseMinutes(process.env.MOTION_AGENT_TURN_MINUTES);
  if (fromEnv) return { minutes: fromEnv, source: 'env' };
  const stored = parseMinutes((await readStored(ctx.dataDir)).agentTurnMinutes);
  return stored
    ? { minutes: stored, source: 'config' }
    : { minutes: DEFAULT_TURN_MINUTES, source: 'default' };
}

/** Sets `agentTurnMinutes` in config.json, keeping every other key. The file is written with mode 600. */
export async function writeTurnMinutes(dataDir: string, minutes: number) {
  const file = configFile(dataDir);
  let current: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) current = parsed;
  } catch {
    /* absent config */
  }
  current.agentTurnMinutes = minutes;
  await writeFile(file, `${JSON.stringify(current, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') await chmod(file, 0o600);
}
