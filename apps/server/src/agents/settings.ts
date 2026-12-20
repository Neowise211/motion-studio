import type { ServerContext } from '../context';
import { readConfig, updateConfig } from '../settings/config';

export const DEFAULT_TURN_MINUTES = 3;
export const MIN_TURN_MINUTES = 1;
export const MAX_TURN_MINUTES = 60;
export type TurnMinutes = { minutes: number; source: 'env' | 'config' | 'default' };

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
  const stored = parseMinutes((await readConfig(ctx.dataDir)).agentTurnMinutes);
  return stored
    ? { minutes: stored, source: 'config' }
    : { minutes: DEFAULT_TURN_MINUTES, source: 'default' };
}

/** Sets `agentTurnMinutes` in config.json through the shared serialized, atomic writer (other keys are kept). */
export async function writeTurnMinutes(dataDir: string, minutes: number) {
  await updateConfig(dataDir, (config) => {
    config.agentTurnMinutes = minutes;
  });
}
