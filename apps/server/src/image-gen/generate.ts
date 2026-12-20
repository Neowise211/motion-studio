import { join } from 'node:path';
import { Readable } from 'node:stream';
import { type Asset, AssetSchema, newId } from '@motion-studio/core';
import { z } from 'zod';
import { storeMedia } from '../assets/upload';
import type { ServerContext } from '../context';
import { type ImageEndpoint, readImageEndpoint } from './settings';
import { sniffImage } from './verify';

export const IMAGE_SIZES = ['1024x1024', '1024x1536', '1536x1024', 'auto'];
export const GenerateBody = z.strictObject({
  prompt: z.string().trim().min(1).max(4000),
  size: z.enum(IMAGE_SIZES).default('1024x1024'),
  model: z.string().trim().min(1).max(200).optional(),
  background: z.enum(['transparent', 'opaque', 'auto']).optional(),
  name: z.string().trim().min(1).max(160).optional(),
});
export type GenerateInput = z.input<typeof GenerateBody>;

export const GENERATION_TIMEOUT_MS = 120_000;
export const MAX_CONCURRENT = 2;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_JSON_BYTES = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64 * 1024;
const DEFAULT_MODEL = 'gpt-image-1';

/** An error with an HTTP status and a message that is safe to show (never contains the key). */
export class ImageGenError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let active = 0;

function mapStatus(status: number) {
  if (status === 401 || status === 403)
    return new ImageGenError('The image endpoint rejected the API key (401).', 401);
  if (status === 429)
    return new ImageGenError('The image endpoint rate limit was reached (429). Retry later.', 429);
  if (status >= 400 && status < 500)
    return new ImageGenError(`The image endpoint rejected the request (${status}).`, 422);
  return new ImageGenError(`The image endpoint failed (${status}).`, 502);
}

const headers = (endpoint: ImageEndpoint) => ({
  accept: 'application/json',
  ...(endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {}),
});
/** True when `text` contains the configured API key. */
export const containsKey = (endpoint: ImageEndpoint | undefined, text: string) =>
  !!endpoint?.apiKey && text.includes(endpoint.apiKey);
export const apiUrl = (endpoint: ImageEndpoint, path: string) =>
  `${endpoint.baseURL.replace(/\/+$/, '')}${path}`;

/** Read at most `max` bytes of a response body. Rejects on a larger Content-Length or when the stream crosses it. */
async function readBounded(response: Response, max: number, tooLarge: string): Promise<Buffer> {
  if (Number(response.headers.get('content-length')) > max) throw new ImageGenError(tooLarge, 502);
  if (!response.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > max) throw new ImageGenError(tooLarge, 502);
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) {
    if (error instanceof ImageGenError) throw error;
    throw new ImageGenError('The image endpoint response could not be read.', 502);
  }
  return Buffer.concat(chunks);
}

async function fetchImageUrl(url: string): Promise<Buffer> {
  if (!/^https?:\/\//i.test(url))
    throw new ImageGenError('The image endpoint returned an unsupported URL.', 502);
  let response: Response;
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new ImageGenError('Could not download the generated image.', 502);
  }
  if (!response.ok || !response.body) throw new ImageGenError('Could not download the generated image.', 502);
  return readBounded(response, MAX_IMAGE_BYTES, 'The generated image is larger than 25 MiB.');
}

async function requestImage(
  endpoint: ImageEndpoint,
  body: z.output<typeof GenerateBody>,
  abort?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(apiUrl(endpoint, '/images/generations'), {
      method: 'POST',
      headers: { ...headers(endpoint), 'content-type': 'application/json' },
      body: JSON.stringify({
        model: body.model ?? endpoint.model ?? DEFAULT_MODEL,
        prompt: body.prompt,
        size: body.size,
        n: 1,
        ...(body.background ? { background: body.background } : {}),
      }),
      signal: abort
        ? AbortSignal.any([abort, AbortSignal.timeout(GENERATION_TIMEOUT_MS)])
        : AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
      throw new ImageGenError('Image generation timed out after 120 seconds.', 504);
    throw new ImageGenError('The image endpoint is unreachable.', 502);
  }
  if (!response.ok) throw mapStatus(response.status);
  let data: { data?: { b64_json?: unknown; url?: unknown }[] };
  try {
    // base64 inflates by 4/3; allow the JSON envelope on top.
    const text = await readBounded(response, MAX_JSON_BYTES, 'The generated image is larger than 25 MiB.');
    data = JSON.parse(text.toString('utf8')) as typeof data;
  } catch (error) {
    if (error instanceof ImageGenError) throw error;
    throw new ImageGenError('The image endpoint returned an invalid response.', 502);
  }
  const item = Array.isArray(data.data) ? data.data[0] : undefined;
  if (typeof item?.b64_json === 'string' && item.b64_json) {
    // Check the encoded length first so an oversized string is never decoded.
    if (item.b64_json.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4)
      throw new ImageGenError('The generated image is larger than 25 MiB.', 502);
    const bytes = Buffer.from(item.b64_json, 'base64');
    if (bytes.length > MAX_IMAGE_BYTES)
      throw new ImageGenError('The generated image is larger than 25 MiB.', 502);
    return bytes;
  }
  if (typeof item?.url === 'string' && item.url) return fetchImageUrl(item.url);
  throw new ImageGenError('The image endpoint returned no image.', 502);
}

function assetName(input: z.output<typeof GenerateBody>, ext: string) {
  const base = (input.name ?? input.prompt)
    .toLowerCase()
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'image'}.${ext}`;
}

/**
 * Generate one image on the configured endpoint and store it in the project's media store. Does not touch the
 * project: callers register it with an `asset.register` command (the route commits it, the agent tool proposes it).
 */
export async function generateImage(
  ctx: ServerContext,
  projectId: string,
  raw: GenerateInput,
  signal?: AbortSignal,
): Promise<{ asset: Asset }> {
  const parsed = GenerateBody.safeParse(raw);
  if (!parsed.success) throw new ImageGenError('Enter a prompt and a supported size.', 422);
  const endpoint = await readImageEndpoint(ctx);
  if (!endpoint)
    throw new ImageGenError(
      'No image endpoint configured. Set MOTION_OPENAI_BASE_URL and MOTION_OPENAI_API_KEY or add them to config.json.',
      401,
    );
  if (!(await ctx.store.get(projectId))) throw new ImageGenError('Unknown project.', 404);
  if (active >= MAX_CONCURRENT)
    throw new ImageGenError('Two images are already being generated. Retry in a moment.', 429);
  active++;
  try {
    const bytes = await requestImage(endpoint, parsed.data, signal);
    const format = sniffImage(bytes);
    if (!format) throw new ImageGenError('The endpoint did not return a PNG, JPEG or WebP image.', 502);
    const stored = await storeMedia(
      join(ctx.dataDir, 'projects', projectId, 'media'),
      Readable.from(bytes),
      'image',
      String(bytes.length),
    );
    const asset = AssetSchema.parse({
      id: newId('ast'),
      name: assetName(parsed.data, format.ext),
      mime: format.mime,
      kind: 'image',
      sha256: stored.sha256,
      length: null,
      ...(format.width && format.height ? { width: format.width, height: format.height } : {}),
    });
    return { asset };
  } finally {
    active--;
  }
}

export async function listImageModels(
  ctx: ServerContext,
): Promise<{ models: string[]; configured: boolean }> {
  const endpoint = await readImageEndpoint(ctx);
  if (!endpoint) return { models: [], configured: false };
  let response: Response;
  try {
    response = await fetch(apiUrl(endpoint, '/models'), {
      headers: headers(endpoint),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ImageGenError('The image endpoint is unreachable.', 502);
  }
  if (!response.ok) throw mapStatus(response.status);
  let data: { data?: { id?: unknown }[] } = {};
  try {
    data = JSON.parse(
      (await readBounded(response, 2 * 1024 * 1024, 'The model list is too large.')).toString('utf8'),
    );
  } catch (error) {
    if (error instanceof ImageGenError) throw error;
  }
  const ids = (Array.isArray(data.data) ? data.data : [])
    .map((m) => m?.id)
    .filter(
      (id): id is string =>
        typeof id === 'string' &&
        id.length <= 200 &&
        /image|imagine|dall-e|flux|sd/i.test(id) &&
        // A provider must not be able to echo our credential back to the browser through a model id.
        !containsKey(endpoint, id),
    );
  return { models: [...new Set(ids)].sort(), configured: true };
}
