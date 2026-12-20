import { join } from 'node:path';
import { Readable } from 'node:stream';
import { type Asset, AssetSchema, newId } from '@motion-studio/core';
import { z } from 'zod';
import { storeMedia } from '../assets/upload';
import type { RouteModule } from '../context';
import { unwrap } from '../http/errors';
import { failure } from '../proposals';
import { readElevenLabsKey, writeElevenLabsKey } from './settings';

const MAX_TEXT = 5000;
const MAX_DURATION = 300;
const Body = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('speech'),
    text: z.string().trim().min(1).max(MAX_TEXT),
    voiceId: z.string().trim().min(1).max(200),
    modelId: z.string().trim().max(200).optional(),
    stability: z.number().min(0).max(1).optional(),
    similarityBoost: z.number().min(0).max(1).optional(),
  }),
  z.object({
    kind: z.literal('sound'),
    prompt: z.string().trim().min(1).max(MAX_TEXT),
    duration: z.number().positive().max(MAX_DURATION).optional(),
  }),
  z.object({
    kind: z.literal('music'),
    prompt: z.string().trim().min(1).max(MAX_TEXT),
    duration: z.number().positive().max(MAX_DURATION),
  }),
]);
const endpoint = () =>
  (process.env.MOTION_ELEVENLABS_BASE_URL || 'https://api.elevenlabs.io').replace(/\/$/, '');
const headers = (key: string) => ({
  accept: 'audio/mpeg',
  'content-type': 'application/json',
  'xi-api-key': key,
});
function upstreamError(status: number) {
  if (status === 401 || status === 403) return { status: 401, message: 'ElevenLabs API key is invalid.' };
  if (status === 429) return { status: 429, message: 'ElevenLabs quota exceeded.' };
  if (status >= 400 && status < 500)
    return { status: 422, message: 'ElevenLabs rejected the audio request.' };
  return { status: 502, message: 'ElevenLabs audio service failed.' };
}
async function generate(body: z.infer<typeof Body>, key: string) {
  let path: string;
  let payload: Record<string, unknown>;
  if (body.kind === 'speech') {
    path = `/v1/text-to-speech/${encodeURIComponent(body.voiceId)}`;
    payload = {
      text: body.text,
      ...(body.modelId ? { model_id: body.modelId } : {}),
      ...(body.stability === undefined && body.similarityBoost === undefined
        ? {}
        : {
            voice_settings: {
              ...(body.stability === undefined ? {} : { stability: body.stability }),
              ...(body.similarityBoost === undefined ? {} : { similarity_boost: body.similarityBoost }),
            },
          }),
    };
  } else if (body.kind === 'sound') {
    path = '/v1/sound-generation';
    payload = {
      text: body.prompt,
      ...(body.duration === undefined ? {} : { duration_seconds: body.duration }),
    };
  } else {
    path = '/v1/music';
    payload = { prompt: body.prompt, duration_seconds: body.duration };
  }
  let response: Response;
  try {
    response = await fetch(`${endpoint()}${path}`, {
      method: 'POST',
      headers: headers(key),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw Object.assign(new Error('ElevenLabs audio service unavailable.'), { statusCode: 502 });
  }
  if (!response.ok) {
    const mapped = upstreamError(response.status);
    throw Object.assign(new Error(mapped.message), { statusCode: mapped.status });
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw Object.assign(new Error('ElevenLabs returned empty audio.'), { statusCode: 502 });
  return { bytes, mime: response.headers.get('content-type')?.split(';')[0] || 'audio/mpeg' };
}

export const registerAudioGen: RouteModule = async (app, ctx) => {
  app.get('/api/settings/elevenlabs', async () => ({
    configured: Boolean(await readElevenLabsKey(ctx.dataDir)),
  }));
  app.put('/api/settings/elevenlabs', async (request, reply) => {
    const parsed = z.object({ apiKey: z.string().max(500).optional() }).safeParse(request.body);
    if (!parsed.success) return failure(reply, 422, 'INVALID_INPUT', 'Invalid ElevenLabs settings.');
    await writeElevenLabsKey(ctx.dataDir, parsed.data.apiKey?.trim() || undefined);
    return { configured: Boolean(await readElevenLabsKey(ctx.dataDir)) };
  });
  app.get('/api/elevenlabs/voices', async (_request, reply) => {
    const key = await readElevenLabsKey(ctx.dataDir);
    if (!key) return failure(reply, 401, 'INVALID_INPUT', 'Configure an ElevenLabs API key first.');
    let response: Response;
    try {
      response = await fetch(`${endpoint()}/v1/voices`, {
        headers: { accept: 'application/json', 'xi-api-key': key },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      return failure(reply, 502, 'INTERNAL', 'ElevenLabs audio service unavailable.');
    }
    if (!response.ok) {
      const mapped = upstreamError(response.status);
      return failure(reply, mapped.status, 'INVALID_INPUT', mapped.message);
    }
    const data = (await response.json()) as { voices?: unknown[] };
    return {
      voices: Array.isArray(data.voices)
        ? data.voices
            .map((voice) => {
              const item = voice as { voice_id?: unknown; name?: unknown };
              return {
                voiceId: typeof item.voice_id === 'string' ? item.voice_id : '',
                name: typeof item.name === 'string' ? item.name : '',
              };
            })
            .filter((v) => v.voiceId)
        : [],
    };
  });
  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/audio/generate',
    async (request, reply) => {
      const parsed = Body.safeParse(request.body);
      if (!parsed.success)
        return failure(reply, 422, 'INVALID_INPUT', 'Enter valid audio generation details.');
      const key = await readElevenLabsKey(ctx.dataDir);
      if (!key) return failure(reply, 401, 'INVALID_INPUT', 'Configure an ElevenLabs API key first.');
      await ctx.store.get(request.params.projectId).then((project) => {
        if (!project) throw Object.assign(new Error('Unknown project.'), { statusCode: 404 });
      });
      let generated: Awaited<ReturnType<typeof generate>>;
      try {
        generated = await generate(parsed.data, key);
      } catch (error) {
        const status =
          error && typeof error === 'object' && 'statusCode' in error ? Number(error.statusCode) : 502;
        const message = error instanceof Error ? error.message : 'ElevenLabs audio service failed.';
        return failure(reply, status, 'INVALID_INPUT', message);
      }
      const dir = join(ctx.dataDir, 'projects', request.params.projectId, 'media');
      const stored = await storeMedia(
        dir,
        Readable.from(generated.bytes),
        'audio',
        String(generated.bytes.length),
      );
      const asset = AssetSchema.parse({
        id: newId('ast'),
        name: `${parsed.data.kind}.mp3`,
        mime: generated.mime,
        kind: 'audio',
        sha256: stored.sha256,
        length: stored.length,
      });
      const store = ctx.store as typeof ctx.store & {
        registerAsset: (
          id: string,
          asset: Asset,
        ) => Promise<{ ok: true; value: { receipt: { revision: number } } } | { ok: false; error: never }>;
      };
      const result = unwrap(await store.registerAsset(request.params.projectId, asset));
      return { asset, revision: result.receipt.revision };
    },
  );
};
