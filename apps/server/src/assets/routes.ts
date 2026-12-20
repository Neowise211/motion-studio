import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { ToolError } from '@motion-studio/agents';
import { type Asset, AssetSchema, newId } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { invalid, missing, unwrap } from '../http/errors';
import { sniffImage } from '../image-gen/verify';
import type { DiskStore } from '../projects/store';
import { analyzeBeats } from './beats';
import { ensurePeaks } from './peaks';
import { MAX_UPLOAD, storeMedia } from './upload';

const media = /^(image|video|audio)\/[a-z0-9.+-]+$/i;
const query = z.object({ name: AssetSchema.shape.name });

const IMPORT_EXTENSIONS: Record<string, { kind: 'video' | 'image' | 'audio'; mime: string }> = {
  '.mp4': { kind: 'video', mime: 'video/mp4' },
  '.mov': { kind: 'video', mime: 'video/quicktime' },
  '.webm': { kind: 'video', mime: 'video/webm' },
  '.png': { kind: 'image', mime: 'image/png' },
  '.jpg': { kind: 'image', mime: 'image/jpeg' },
  '.jpeg': { kind: 'image', mime: 'image/jpeg' },
  '.webp': { kind: 'image', mime: 'image/webp' },
  '.gif': { kind: 'image', mime: 'image/gif' },
  '.mp3': { kind: 'audio', mime: 'audio/mpeg' },
  '.m4a': { kind: 'audio', mime: 'audio/mp4' },
  '.wav': { kind: 'audio', mime: 'audio/wav' },
  '.ogg': { kind: 'audio', mime: 'audio/ogg' },
  '.flac': { kind: 'audio', mime: 'audio/flac' },
};

const MAX_SNIFF_BYTES = 25 * 1024 * 1024;

function sniffGif(bytes: Buffer): { mime: string; width?: number; height?: number } | undefined {
  if (bytes.length < 10) return undefined;
  const header = bytes.toString('latin1', 0, 6);
  if (header !== 'GIF87a' && header !== 'GIF89a') return undefined;
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  return { mime: 'image/gif', ...(width > 0 && height > 0 ? { width, height } : {}) };
}

function isStrictlyInside(root: string, candidate: string) {
  const rel = relative(root, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Import a local image, video or audio file from inside `importRoots`, store it by sha256 in the project's
 * media directory, and register it via the single writer (`commit`). Deduplicates by sha256 within the project.
 */
export async function importLocalAsset(
  store: DiskStore,
  projectId: string,
  rawPath: string,
  importRoots: readonly string[],
  options: { name?: string } = {},
): Promise<{ asset: Asset; command: { op: 'asset.register'; asset: Asset }; revision: number }> {
  if (!importRoots.length)
    throw new ToolError(
      'No importRoots configured. Add allowed absolute directories to importRoots in config.json or set MOTION_IMPORT_ROOTS.',
    );
  if (!rawPath || rawPath.includes('\0')) throw new ToolError('Invalid file path.');
  if (!isAbsolute(rawPath)) throw new ToolError('Asset path must be an absolute path inside importRoots.');
  if (rawPath.split(/[\\/]/).includes('..'))
    throw new ToolError('Path traversal segments (..) are not allowed in asset_import paths.');
  const ext = extname(rawPath).toLowerCase();
  const format = IMPORT_EXTENSIONS[ext];
  if (!format)
    throw new ToolError(
      `Unsupported file extension "${ext || '(none)'}". Supported: ${Object.keys(IMPORT_EXTENSIONS).join(', ')}.`,
    );

  const realRoots: string[] = [];
  for (const root of importRoots) {
    if (!isAbsolute(root) || root.includes('\0')) continue;
    try {
      realRoots.push(await realpath(root));
    } catch {
      /* ignore missing/unreadable roots */
    }
  }
  if (!realRoots.length) throw new ToolError('None of the configured importRoots exist or are readable.');

  let realFile: string;
  try {
    realFile = await realpath(rawPath);
  } catch {
    throw new ToolError('File not found or unreadable.');
  }
  if (!realRoots.some((root) => isStrictlyInside(root, realFile)))
    throw new ToolError('File path is outside the configured importRoots.');
  const realExt = extname(realFile).toLowerCase();
  const realFormat = IMPORT_EXTENSIONS[realExt];
  if (!realFormat) throw new ToolError(`Resolved file extension "${realExt || '(none)'}" is not supported.`);

  const state = await store.require(projectId);
  const flags = constants.O_RDONLY | (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
  const handle = await open(realFile, flags).catch(() => {
    throw new ToolError('Could not open file for import.');
  });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new ToolError('Import path must point to a regular file.');
    if (info.size === 0) throw new ToolError('Cannot import an empty file.');
    if (info.size > MAX_UPLOAD) throw new ToolError('Media exceeds the 500 MiB upload limit.');

    let mime = realFormat.mime;
    let width: number | undefined;
    let height: number | undefined;
    let stream: Readable;
    if (realFormat.kind === 'image') {
      if (info.size > MAX_SNIFF_BYTES) throw new ToolError('Image exceeds the 25 MiB verification limit.');
      const bytes = await handle.readFile();
      const sniffed = sniffGif(bytes) ?? sniffImage(bytes);
      if (!sniffed) throw new ToolError('File contents are not a supported PNG, JPEG, WebP or GIF image.');
      mime = sniffed.mime;
      width = sniffed.width;
      height = sniffed.height;
      stream = Readable.from(bytes);
    } else {
      stream = handle.createReadStream({ start: 0, autoClose: false });
    }

    const mediaDir = join(store.directory(projectId), 'media');
    const { sha256, length } = await storeMedia(mediaDir, stream, realFormat.kind, String(info.size));
    const existing = Object.values(state.project.assets).find((a) => a.sha256 === sha256);
    if (existing) {
      return {
        asset: existing,
        command: { op: 'asset.register', asset: existing },
        revision: state.project.revision,
      };
    }
    const name = (options.name?.trim() || basename(realFile)).slice(0, 200);
    const asset = AssetSchema.parse({
      id: newId('ast'),
      name,
      mime,
      kind: realFormat.kind,
      sha256,
      length,
      ...(width && height ? { width, height } : {}),
    });
    const {
      receipt: { revision },
    } = unwrap(await store.registerAsset(projectId, asset));
    if (realFormat.kind === 'audio') void ensurePeaks(mediaDir, sha256).catch(() => undefined);
    return { asset, command: { op: 'asset.register', asset }, revision };
  } catch (error) {
    if (error instanceof ToolError) throw error;
    if (error instanceof Error) throw new ToolError(error.message);
    throw new ToolError('Asset import failed.');
  } finally {
    await handle.close();
  }
}

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start <= end) return { start, end };
}

export function registerAssets(app: FastifyInstance, store: DiskStore) {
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
