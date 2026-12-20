import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const ConfigSchema = z.object({ elevenlabsApiKey: z.string().min(1).optional() }).passthrough();

export async function readElevenLabsKey(dataDir: string): Promise<string | undefined> {
  const env = process.env.MOTION_ELEVENLABS_API_KEY;
  if (env) return env;
  const file = join(dataDir, 'config.json');
  try {
    if (process.platform !== 'win32' && (await stat(file)).mode & 0o077) return;
    const parsed = ConfigSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data.elevenlabsApiKey : undefined;
  } catch {
    return undefined;
  }
}

export async function writeElevenLabsKey(dataDir: string, key: string | undefined): Promise<void> {
  const file = join(dataDir, 'config.json');
  let current: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) current = parsed;
  } catch {
    /* absent config */
  }
  if (key) current.elevenlabsApiKey = key;
  else delete current.elevenlabsApiKey;
  await writeFile(file, `${JSON.stringify(current, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') await chmod(file, 0o600);
}
