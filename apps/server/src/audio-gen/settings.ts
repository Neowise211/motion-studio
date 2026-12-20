import { z } from 'zod';
import { readConfig, setConfigValue } from '../settings/config';

const KeySchema = z.string().min(1);

export async function readElevenLabsKey(dataDir: string): Promise<string | undefined> {
  const env = process.env.MOTION_ELEVENLABS_API_KEY;
  if (env) return env;
  const parsed = KeySchema.safeParse((await readConfig(dataDir)).elevenlabsApiKey);
  return parsed.success ? parsed.data : undefined;
}

export const writeElevenLabsKey = (dataDir: string, key: string | undefined) =>
  setConfigValue(dataDir, 'elevenlabsApiKey', key).then(() => undefined);
