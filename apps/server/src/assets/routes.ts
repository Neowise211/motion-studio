import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { AssetSchema, newId } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { invalid, missing, unwrap } from '../http/errors';
import type { DiskStore } from '../projects/store';
import { registerBeatSync } from './beatSyncRoute';
import { analyzeBeats } from './beats';
import { ensurePeaks } from './peaks';
import { MAX_UPLOAD, storeMedia } from './upload';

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
  registerBeatSync(app, store);
  app.register(async (uploads) => {
    // This scope owns only the binary route. Never buffer JSON/text here at the media limit.
    uploads.removeAllContentTypeParsers();
    uploads.addContentTypeParser(media, (_request, stream, done) => done(null, stream));
    uploads.post<{ Params: { projectId: string }; Body: Readable }>(
      '/api/projects/:projectId/assets',
      { bodyLimit: MAX_UPLOAD },
      async (request, reply) => {
        const { projectId } = request.params;
        const { name } = query.parse(request.query);
        const mime = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
        const kind = media.exec(mime)?.[1];
        if (!kind || mime.length > 100 || !request.body)
          throw invalid('Send nonempty image, video or audio bytes.');
        await store.require(projectId);
        const dir = join(store.directory(projectId), 'media');
        const { sha256, length } = await storeMedia(
          dir,
          request.body,
          kind,
          request.headers['content-length'],
        ).catch((error) => {
          reply.header('connection', 'close');
          throw error;
        });
        const asset = AssetSchema.parse({ id: newId('ast'), name, mime, kind, sha256, length });
        const {
          receipt: { revision },
        } = unwrap(await store.registerAsset(projectId, asset));
        // Derived data, computed in the background; the peaks route computes it lazily if this fails.
        if (kind === 'audio') void ensurePeaks(dir, sha256).catch(() => undefined);
        return { asset, revision };
      },
    );
  });

  app.get<{ Params: { projectId: string; assetId: string } }>(
    '/api/projects/:projectId/assets/:assetId/peaks',
    async (request, reply) => {
      const { projectId, assetId } = request.params;
      const { project } = await store.require(projectId);
      const asset = project.assets[assetId];
      if (!asset || !Object.hasOwn(project.assets, assetId)) throw missing('Asset not found.');
      if (asset.kind === 'image') throw invalid('Images have no audio peaks.');
      const dir = join(store.directory(projectId), 'media');
      const peaks = await ensurePeaks(dir, asset.sha256).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') throw missing('Asset media file not found.');
        throw error;
      });
      return reply
        .type('application/octet-stream')
        .header('X-Peaks-Per-Second', peaks.perSecond)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, max-age=31536000, immutable')
        .send(Buffer.from(peaks.values));
    },
  );

  app.get<{ Params: { projectId: string; assetId: string } }>(
    '/api/projects/:projectId/assets/:assetId/beats',
    async ({ params: { projectId, assetId } }) => {
      const { project } = await store.require(projectId);
      const asset = project.assets[assetId];
      if (!asset || !Object.hasOwn(project.assets, assetId)) throw missing('Asset not found.');
      if (asset.kind !== 'audio' || !asset.length) throw invalid('Beat analysis requires audio.', 422);
      return analyzeBeats(join(store.directory(projectId), 'media', asset.sha256), asset.length);
    },
  );

  app.get<{ Params: { projectId: string; assetId: string } }>(
    '/api/projects/:projectId/assets/:assetId',
    async (request, reply) => {
      const { projectId, assetId } = request.params;
      const { project } = await store.require(projectId);
      const asset = project.assets[assetId];
      if (!asset || !Object.hasOwn(project.assets, assetId)) throw missing('Asset not found.');
      const path = join(store.directory(projectId), 'media', asset.sha256);
      // Stat and stream the same open file even if the path disappears during the request.
      const file = await open(path, 'r').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') throw missing('Asset media file not found.');
        throw error;
      });
      try {
        const { size } = await file.stat();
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
          .send(file.createReadStream(range));
      } catch (error) {
        await file.close();
        throw error;
      }
    },
  );
}
