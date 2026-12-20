import { z } from 'zod';
import type { ServerContext } from '../context';
import { readConfig } from '../settings/config';

export type ImageEndpoint = { baseURL: string; apiKey?: string; model?: string };

const Openai = z.object({ baseURL: z.string().min(1), apiKey: z.string().optional() }).passthrough();
const modelOf = (stored: Record<string, unknown>) =>
  typeof stored.imageModel === 'string' && stored.imageModel ? stored.imageModel : undefined;

/**
 * The same OpenAI-compatible endpoint the chat adapter reads: env first (never mixing credentials from
 * different sources), then the app options, then `config.json` (`openai` object or top-level keys).
 */
export async function readImageEndpoint(ctx: ServerContext): Promise<ImageEndpoint | undefined> {
  const stored = await readConfig(ctx.dataDir);
  const model = modelOf(stored);
  const { MOTION_OPENAI_BASE_URL: baseURL, MOTION_OPENAI_API_KEY: apiKey } = process.env;
  if (baseURL || apiKey) return baseURL ? { baseURL, apiKey, model } : undefined;
  const configured = ctx.options.agents?.openai;
  if (configured?.baseURL) return { baseURL: configured.baseURL, apiKey: configured.apiKey, model };
  const parsed = Openai.safeParse(stored.openai ?? stored);
  return parsed.success ? { baseURL: parsed.data.baseURL, apiKey: parsed.data.apiKey, model } : undefined;
}

export async function readImageModel(ctx: ServerContext): Promise<string | undefined> {
  return modelOf(await readConfig(ctx.dataDir));
}
