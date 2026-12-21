// Pure-TS PNG decoder (zero ffmpeg / native dependencies) and read-only palette route.
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { inflateSync } from 'node:zlib';
import { buildStudioPaletteFromSwatches, extractDominantColorsFromRgb } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { invalid, missing } from '../http/errors';
import type { DiskStore } from '../projects/store';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SHA256_RE = /^[0-9a-f]{64}$/;
const MAX_PNG_BYTES = 25 * 1024 * 1024;
const MAX_DIMENSION = 8192;
const MAX_PIXELS = 16_777_216;

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterScanlines(raw: Buffer, width: number, height: number, bytesPerPixel: number): Uint8Array {
  const stride = width * bytesPerPixel;
  const output = new Uint8Array(height * stride);
  const expected = height * (1 + stride);
  if (raw.length < expected) {
    throw invalid('Corrupted PNG: truncated pixel data.', 422);
  }

  for (let y = 0; y < height; y += 1) {
    const rowIn = y * (1 + stride);
    const filter = raw[rowIn] ?? 0;
    const rowOut = y * stride;
    const prevOut = rowOut - stride;

    for (let x = 0; x < stride; x += 1) {
      const value = raw[rowIn + 1 + x] ?? 0;
      const a = x >= bytesPerPixel ? (output[rowOut + x - bytesPerPixel] ?? 0) : 0;
      const b = y > 0 ? (output[prevOut + x] ?? 0) : 0;
      const c = y > 0 && x >= bytesPerPixel ? (output[prevOut + x - bytesPerPixel] ?? 0) : 0;

      let recon: number;
      if (filter === 0) {
        recon = value;
      } else if (filter === 1) {
        recon = (value + a) & 0xff;
      } else if (filter === 2) {
        recon = (value + b) & 0xff;
      } else if (filter === 3) {
        recon = (value + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        recon = (value + paethPredictor(a, b, c)) & 0xff;
      } else {
        throw invalid('Unsupported PNG scanline filter.', 422);
      }
      output[rowOut + x] = recon;
    }
  }
  return output;
}

export interface DecodedPngRgb {
  rgb: Uint8Array;
  width: number;
  height: number;
}

/**
 * Decode an 8-bit non-interlaced PNG buffer (Grayscale, RGB, Indexed, Grayscale+Alpha, RGBA)
 * into a tightly packed RGB `Uint8Array` using `node:zlib`.
 * Transparent pixels (`alpha < 128`) are skipped when opaque pixels are present.
 */
export function decodePngToRgb(data: Buffer): DecodedPngRgb {
  if (data.length < 33 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw invalid('Palette extraction requires a valid 8-bit PNG image.', 422);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = -1;
  let sawIhdr = false;
  let sawIend = false;
  let palette: Uint8Array | null = null;
  let alphaTable: Uint8Array | null = null;
  const idatChunks: Buffer[] = [];

  let offset = 8;
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + length;
    if (chunkEnd + 4 > data.length) {
      throw invalid('Corrupted PNG: truncated chunk.', 422);
    }
    const chunk = data.subarray(chunkStart, chunkEnd);

    if (type === 'IHDR') {
      if (sawIhdr || length !== 13) throw invalid('Corrupted PNG header.', 422);
      sawIhdr = true;
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8] ?? 0;
      colorType = chunk[9] ?? -1;
      const compression = chunk[10] ?? -1;
      const filterMethod = chunk[11] ?? -1;
      interlace = chunk[12] ?? -1;

      if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
        throw invalid('PNG dimensions are outside supported bounds.', 422);
      }
      if (width * height > MAX_PIXELS) {
        throw invalid('PNG exceeds the maximum supported pixel count.', 422);
      }
      if (compression !== 0 || filterMethod !== 0) {
        throw invalid('Unsupported PNG compression or filter method.', 422);
      }
      if (interlace !== 0) {
        throw invalid('Interlaced PNG images are not supported.', 422);
      }
      if (bitDepth !== 8) {
        throw invalid('Only 8-bit PNG images are supported.', 422);
      }
    } else if (type === 'PLTE') {
      if (length === 0 || length % 3 !== 0 || length > 768) {
        throw invalid('Corrupted PNG palette chunk.', 422);
      }
      palette = new Uint8Array(chunk);
    } else if (type === 'tRNS') {
      alphaTable = new Uint8Array(chunk);
    } else if (type === 'IDAT') {
      idatChunks.push(chunk);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }

    offset = chunkEnd + 4;
  }

  if (!sawIhdr || !sawIend || idatChunks.length === 0) {
    throw invalid('Corrupted PNG: missing required chunks.', 422);
  }

  let bytesPerPixel: number;
  if (colorType === 0) {
    bytesPerPixel = 1; // Grayscale
  } else if (colorType === 2) {
    bytesPerPixel = 3; // RGB
  } else if (colorType === 3) {
    bytesPerPixel = 1; // Indexed palette
    if (!palette) throw invalid('Corrupted PNG: indexed image missing palette.', 422);
  } else if (colorType === 4) {
    bytesPerPixel = 2; // Grayscale + Alpha
  } else if (colorType === 6) {
    bytesPerPixel = 4; // RGBA
  } else {
    throw invalid('Unsupported PNG color type.', 422);
  }

  const expectedInflated = height * (1 + width * bytesPerPixel);
  let inflated: Buffer;
  try {
    inflated = inflateSync(Buffer.concat(idatChunks), { maxOutputLength: expectedInflated });
  } catch {
    throw invalid('Corrupted PNG: failed to decompress pixel data.', 422);
  }

  const pixels = unfilterScanlines(inflated, width, height, bytesPerPixel);
  const pixelCount = width * height;

  // Fast path: opaque images with no alpha channel.
  if (colorType === 2) {
    return { rgb: pixels, width, height };
  }
  if (colorType === 0) {
    const rgb = new Uint8Array(pixelCount * 3);
    for (let i = 0; i < pixelCount; i += 1) {
      const gray = pixels[i] ?? 0;
      const o = i * 3;
      rgb[o] = gray;
      rgb[o + 1] = gray;
      rgb[o + 2] = gray;
    }
    return { rgb, width, height };
  }

  // Alpha-aware formats: prefer opaque pixels (`alpha >= 128`); fall back to all pixels if fully transparent.
  const hasAlpha = colorType === 4 || colorType === 6 || (colorType === 3 && alphaTable !== null);
  let opaqueCount = 0;
  if (hasAlpha) {
    for (let i = 0; i < pixelCount; i += 1) {
      const alpha =
        colorType === 4
          ? (pixels[i * 2 + 1] ?? 255)
          : colorType === 6
            ? (pixels[i * 4 + 3] ?? 255)
            : (alphaTable?.[pixels[i] ?? 0] ?? 255);
      if (alpha >= 128) opaqueCount += 1;
    }
  }
  const keepAll = !hasAlpha || opaqueCount === 0;
  const outCount = keepAll ? pixelCount : opaqueCount;
  const rgb = new Uint8Array(outCount * 3);

  let writeIdx = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    let alpha = 255;

    if (colorType === 3 && palette) {
      const idx = pixels[i] ?? 0;
      const pOffset = idx * 3;
      r = palette[pOffset] ?? 0;
      g = palette[pOffset + 1] ?? 0;
      b = palette[pOffset + 2] ?? 0;
      alpha = alphaTable?.[idx] ?? 255;
    } else if (colorType === 4) {
      const gray = pixels[i * 2] ?? 0;
      alpha = pixels[i * 2 + 1] ?? 255;
      r = gray;
      g = gray;
      b = gray;
    } else if (colorType === 6) {
      const s = i * 4;
      r = pixels[s] ?? 0;
      g = pixels[s + 1] ?? 0;
      b = pixels[s + 2] ?? 0;
      alpha = pixels[s + 3] ?? 255;
    }

    if (!keepAll && alpha < 128) continue;
    const o = writeIdx * 3;
    rgb[o] = r;
    rgb[o + 1] = g;
    rgb[o + 2] = b;
    writeIdx += 1;
  }

  return { rgb, width: keepAll ? width : outCount, height: keepAll ? height : 1 };
}

async function readAssetBytesInsideMediaRoot(mediaDir: string, sha256: string): Promise<Buffer> {
  if (!SHA256_RE.test(sha256)) {
    throw invalid('Invalid asset digest.', 403);
  }
  const realRoot = await realpath(mediaDir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw missing('Asset media file not found.');
    throw error;
  });
  const candidate = join(realRoot, sha256);
  const realTarget = await realpath(candidate).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw missing('Asset media file not found.');
    throw error;
  });
  const rel = relative(realRoot, realTarget);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw invalid('Asset path escapes media root.', 403);
  }

  const file = await open(realTarget, 'r').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw missing('Asset media file not found.');
    throw error;
  });
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw invalid('Asset media path is not a regular file.', 403);
    if (stat.size > MAX_PNG_BYTES) {
      throw invalid('Image exceeds the 25 MiB palette extraction limit.', 413);
    }
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export function registerPaletteRoute(app: FastifyInstance, store: DiskStore) {
  app.get<{ Params: { projectId: string; assetId: string } }>(
    '/api/projects/:projectId/assets/:assetId/palette',
    async ({ params: { projectId, assetId } }, reply) => {
      const { project } = await store.require(projectId);
      const asset = project.assets[assetId];
      if (!asset || !Object.hasOwn(project.assets, assetId)) throw missing('Asset not found.');
      if (asset.kind !== 'image') {
        throw invalid('Palette extraction requires an image asset.', 422);
      }

      const mediaDir = join(store.directory(projectId), 'media');
      const bytes = await readAssetBytesInsideMediaRoot(mediaDir, asset.sha256);
      const decoded = decodePngToRgb(bytes);
      const swatches = extractDominantColorsFromRgb(decoded.rgb, decoded.width, decoded.height);
      const studioPalette = buildStudioPaletteFromSwatches(swatches);

      return reply.header('X-Content-Type-Options', 'nosniff').send({ assetId, swatches, studioPalette });
    },
  );
}
