import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { AssetSchema, newId } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { invalid, missing, unwrap } from '../http/errors';
import { type DiskStore, writeAtomic } from '../projects/store';
import { probe } from './probe';

const media = /^(image|video|audio)\/[a-z0-9.+-]+$/i;
const query = z.object({ name: AssetSchema.shape.name });

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start <= end) return { start, end };
}

export function registerAssets(app: FastifyInstance, store: DiskStore) {
  app.register(async (uploads) => {
    uploads.addContentTypeParser(media, { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    uploads.post<{ Params: { projectId: string } }>(
      '/api/projects/:projectId/assets',
      { bodyLimit: 500 * 1024 * 1024 },
      async (request) => {
        const { projectId } = request.params;
        const { name } = query.parse(request.query);
        const mime = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
        const kind = media.exec(mime)?.[1];
        if (!kind || mime.length > 100 || !Buffer.isBuffer(request.body) || !request.body.length)
          throw invalid('Send nonempty image, video or audio bytes.');
        await store.require(projectId);
        const sha256 = createHash('sha256').update(request.body).digest('hex');
        const dir = join(store.directory(projectId), 'media');
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const path = join(dir, sha256);
        const length = await writeAtomic(path, request.body, async (temp) =>
          kind === 'image' ? null : probe(temp),
        );
        const asset = AssetSchema.parse({ id: newId('ast'), name, mime, kind, sha256, length });
        const {
          receipt: { revision },
        } = unwrap(await store.registerAsset(projectId, asset));
        return { asset, revision };
      },
    );
  });

  app.get<{ Params: { projectId: string; assetId: string } }>(
    '/api/projects/:projectId/assets/:assetId',
    async (request, reply) => {
      const { projectId, assetId } = request.params;
      const { project } = await store.require(projectId);
      const asset = project.assets[assetId];
      if (!asset || !Object.hasOwn(project.assets, assetId)) throw missing('Asset not found.');
      const path = join(store.directory(projectId), 'media', asset.sha256);
      const { size } = await stat(path);
      reply.header('Accept-Ranges', 'bytes');
      const header = request.headers.range;
      const range = header === undefined ? undefined : byteRange(header, size);
      if (header !== undefined && !range) {
        reply.header('Content-Range', `bytes */${size}`);
        throw invalid('Range not satisfiable.', 416);
      }
      if (range) reply.code(206).header('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      return reply
        .type(asset.mime)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Content-Length', range ? range.end - range.start + 1 : size)
        .send(createReadStream(path, range));
    },
  );
}
