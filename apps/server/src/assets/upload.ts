import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { invalid } from '../http/errors';
import { probe } from './probe';

export const MAX_UPLOAD = 500 * 1024 * 1024;

export async function storeMedia(dir: string, body: Readable, kind: string, declaredSize?: string) {
  // Fastify only enforces bodyLimit for buffered parsers. Count actual bytes even for chunked uploads.
  const tooLarge = () => invalid('Media exceeds the 500 MiB upload limit.', 413);
  if (Number(declaredSize) > MAX_UPLOAD) throw tooLarge();
  const hash = createHash('sha256');
  async function* chunks() {
    let size = 0;
    // Keep the socket alive for the 413 response if the upload crosses the limit.
    for await (const chunk of body.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_UPLOAD) throw tooLarge();
      hash.update(chunk);
      yield chunk;
    }
    if (!size || (declaredSize !== undefined && Number(declaredSize) !== size))
      throw invalid('Empty or incomplete media upload.');
  }

  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `${randomUUID()}.tmp`);
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(chunks());
      await file.sync();
    } finally {
      await file.close();
    }
    const sha256 = hash.digest('hex');
    const length = kind === 'image' ? null : await probe(temp);
    await rename(temp, join(dir, sha256));
    return { sha256, length };
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
