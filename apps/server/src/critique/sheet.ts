// Frame sampling, traversal-safe reference extraction, pure-TS PNG codec/resizer
// (with ffmpeg fallback only for non-PNG images and videos),
// and dependency-free labeled contact sheet composition (side-by-side when paired with a reference).

import { spawn } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import type { Project } from '@motion-studio/core';
import { invalid, missing } from '../http/errors';
import type { RgbImage } from './metrics';
import type { IssueSeverity } from './rubric';

export const MAX_SHEET_BYTES = 4 * 1024 * 1024;
export const DEFAULT_SAMPLE_COUNT = 12;
export const MIN_SAMPLE_COUNT = 2;
export const MAX_SAMPLE_COUNT = 24;

const MEDIA_FORMAT_WHITELIST =
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,asf,flv,image2,png_pipe,jpeg_pipe,webp_pipe';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PNG_DIMENSION = 16384;
const MAX_PNG_PIXELS = 32 * 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function hasPngSignature(buf: Uint8Array): boolean {
  if (buf.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function compositeAlpha(channel: number, alpha: number): number {
  return alpha === 255 ? channel : Math.round((channel * alpha) / 255);
}

function decodePngRaw(png: Buffer): RgbImage {
  if (!hasPngSignature(png)) {
    throw invalid('Invalid PNG signature.', 422);
  }
  let offset = PNG_SIGNATURE.length;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let ihdrSeen = false;
  let palette: Buffer | undefined;
  let trns: Buffer | undefined;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) {
      throw invalid('Truncated PNG chunk.', 422);
    }
    const data = png.subarray(dataStart, dataEnd);
    offset = dataEnd + 4;

    if (!ihdrSeen) {
      if (type !== 'IHDR' || data.length !== 13) {
        throw invalid('PNG is missing a valid IHDR chunk.', 422);
      }
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8] ?? 0;
      colorType = data[9] ?? 0;
      const compression = data[10] ?? 0;
      const filter = data[11] ?? 0;
      const interlace = data[12] ?? 0;
      if (
        width <= 0 ||
        height <= 0 ||
        width > MAX_PNG_DIMENSION ||
        height > MAX_PNG_DIMENSION ||
        width * height > MAX_PNG_PIXELS
      ) {
        throw invalid('PNG dimensions are invalid or exceed supported limits.', 422);
      }
      if (compression !== 0 || filter !== 0) {
        throw invalid('Unsupported PNG compression or filter method.', 422);
      }
      if (interlace !== 0) {
        throw invalid('Interlaced PNGs are not supported.', 422);
      }
      if (bitDepth !== 8) {
        throw invalid(`Unsupported PNG bit depth: ${bitDepth}.`, 422);
      }
      ihdrSeen = true;
      continue;
    }

    if (type === 'PLTE') {
      if (data.length === 0 || data.length % 3 !== 0 || data.length > 256 * 3) {
        throw invalid('Invalid PNG PLTE chunk.', 422);
      }
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!ihdrSeen) {
    throw invalid('PNG is missing an IHDR chunk.', 422);
  }
  if (idatChunks.length === 0) {
    throw invalid('PNG is missing IDAT image data.', 422);
  }

  let channels: number;
  if (colorType === 0 || colorType === 3) {
    channels = 1;
  } else if (colorType === 4) {
    channels = 2;
  } else if (colorType === 2) {
    channels = 3;
  } else if (colorType === 6) {
    channels = 4;
  } else {
    throw invalid(`Unsupported PNG color type: ${colorType}.`, 422);
  }

  if (colorType === 3 && !palette) {
    throw invalid('Indexed PNG is missing a PLTE chunk.', 422);
  }

  const rowBytes = width * channels;
  const expectedRawBytes = height * (1 + rowBytes);
  let inflated: Buffer;
  try {
    inflated = inflateSync(Buffer.concat(idatChunks), { maxOutputLength: expectedRawBytes });
  } catch {
    throw invalid('Failed to decompress PNG image data.', 422);
  }
  if (inflated.length < expectedRawBytes) {
    throw invalid('Decompressed PNG image data is truncated.', 422);
  }

  const bpp = channels;
  const prevRow = new Uint8Array(rowBytes);
  const currRow = new Uint8Array(rowBytes);
  const rgb = new Uint8Array(width * height * 3);

  for (let y = 0; y < height; y++) {
    const inStart = y * (1 + rowBytes);
    const filterType = inflated[inStart] ?? 0;
    const scanlineOffset = inStart + 1;

    if (filterType === 0) {
      currRow.set(inflated.subarray(scanlineOffset, scanlineOffset + rowBytes));
    } else if (filterType === 1) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? (currRow[x - bpp] ?? 0) : 0;
        currRow[x] = ((inflated[scanlineOffset + x] ?? 0) + left) & 0xff;
      }
    } else if (filterType === 2) {
      for (let x = 0; x < rowBytes; x++) {
        const up = y > 0 ? (prevRow[x] ?? 0) : 0;
        currRow[x] = ((inflated[scanlineOffset + x] ?? 0) + up) & 0xff;
      }
    } else if (filterType === 3) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? (currRow[x - bpp] ?? 0) : 0;
        const up = y > 0 ? (prevRow[x] ?? 0) : 0;
        currRow[x] = ((inflated[scanlineOffset + x] ?? 0) + ((left + up) >>> 1)) & 0xff;
      }
    } else if (filterType === 4) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? (currRow[x - bpp] ?? 0) : 0;
        const up = y > 0 ? (prevRow[x] ?? 0) : 0;
        const upLeft = y > 0 && x >= bpp ? (prevRow[x - bpp] ?? 0) : 0;
        currRow[x] = ((inflated[scanlineOffset + x] ?? 0) + paethPredictor(left, up, upLeft)) & 0xff;
      }
    } else {
      throw invalid(`Unsupported PNG scanline filter type: ${filterType}.`, 422);
    }

    const dstRow = y * width * 3;
    if (colorType === 0) {
      for (let x = 0; x < width; x++) {
        const g = currRow[x] ?? 0;
        const o = dstRow + x * 3;
        rgb[o] = g;
        rgb[o + 1] = g;
        rgb[o + 2] = g;
      }
    } else if (colorType === 2) {
      rgb.set(currRow, dstRow);
    } else if (colorType === 3 && palette) {
      for (let x = 0; x < width; x++) {
        const idx = currRow[x] ?? 0;
        const pOff = idx * 3;
        if (pOff + 2 >= palette.length) {
          throw invalid('PNG palette index is out of range.', 422);
        }
        const alpha = trns && idx < trns.length ? (trns[idx] ?? 255) : 255;
        const o = dstRow + x * 3;
        rgb[o] = compositeAlpha(palette[pOff] ?? 0, alpha);
        rgb[o + 1] = compositeAlpha(palette[pOff + 1] ?? 0, alpha);
        rgb[o + 2] = compositeAlpha(palette[pOff + 2] ?? 0, alpha);
      }
    } else if (colorType === 4) {
      for (let x = 0; x < width; x++) {
        const g = currRow[x * 2] ?? 0;
        const a = currRow[x * 2 + 1] ?? 255;
        const v = compositeAlpha(g, a);
        const o = dstRow + x * 3;
        rgb[o] = v;
        rgb[o + 1] = v;
        rgb[o + 2] = v;
      }
    } else {
      for (let x = 0; x < width; x++) {
        const s = x * 4;
        const a = currRow[s + 3] ?? 255;
        const o = dstRow + x * 3;
        rgb[o] = compositeAlpha(currRow[s] ?? 0, a);
        rgb[o + 1] = compositeAlpha(currRow[s + 1] ?? 0, a);
        rgb[o + 2] = compositeAlpha(currRow[s + 2] ?? 0, a);
      }
    }

    prevRow.set(currRow);
  }

  return { width, height, data: rgb };
}

function resampleAxis(
  src: Uint8Array,
  srcLen: number,
  dstLen: number,
  otherLen: number,
  horizontal: boolean,
): Uint8Array {
  const out = new Uint8Array(dstLen * otherLen * 3);
  if (srcLen === dstLen) {
    out.set(src);
    return out;
  }
  const isDownscale = srcLen > dstLen;
  const scale = srcLen / dstLen;

  for (let i = 0; i < dstLen; i++) {
    if (isDownscale) {
      const start = i * scale;
      const end = (i + 1) * scale;
      const i0 = Math.max(0, Math.floor(start));
      const last = Math.max(i0, Math.min(srcLen - 1, Math.ceil(end) - 1));
      for (let o = 0; o < otherLen; o++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let wSum = 0;
        for (let j = i0; j <= last; j++) {
          const overlap = Math.min(end, j + 1) - Math.max(start, j);
          if (overlap <= 0) continue;
          const sOff = horizontal ? (o * srcLen + j) * 3 : (j * otherLen + o) * 3;
          r += (src[sOff] ?? 0) * overlap;
          g += (src[sOff + 1] ?? 0) * overlap;
          b += (src[sOff + 2] ?? 0) * overlap;
          wSum += overlap;
        }
        const inv = wSum > 0 ? 1 / wSum : 1;
        const dOff = horizontal ? (o * dstLen + i) * 3 : (i * otherLen + o) * 3;
        out[dOff] = Math.min(255, Math.max(0, Math.round(r * inv)));
        out[dOff + 1] = Math.min(255, Math.max(0, Math.round(g * inv)));
        out[dOff + 2] = Math.min(255, Math.max(0, Math.round(b * inv)));
      }
    } else {
      const pos = Math.min(srcLen - 1, Math.max(0, (i + 0.5) * scale - 0.5));
      const j0 = Math.floor(pos);
      const j1 = Math.min(srcLen - 1, j0 + 1);
      const t = pos - j0;
      const w0 = 1 - t;
      for (let o = 0; o < otherLen; o++) {
        const sOff0 = horizontal ? (o * srcLen + j0) * 3 : (j0 * otherLen + o) * 3;
        const sOff1 = horizontal ? (o * srcLen + j1) * 3 : (j1 * otherLen + o) * 3;
        const dOff = horizontal ? (o * dstLen + i) * 3 : (i * otherLen + o) * 3;
        out[dOff] = Math.min(255, Math.max(0, Math.round((src[sOff0] ?? 0) * w0 + (src[sOff1] ?? 0) * t)));
        out[dOff + 1] = Math.min(
          255,
          Math.max(0, Math.round((src[sOff0 + 1] ?? 0) * w0 + (src[sOff1 + 1] ?? 0) * t)),
        );
        out[dOff + 2] = Math.min(
          255,
          Math.max(0, Math.round((src[sOff0 + 2] ?? 0) * w0 + (src[sOff1 + 2] ?? 0) * t)),
        );
      }
    }
  }
  return out;
}

function resizeRgb(src: RgbImage, width: number, height: number): RgbImage {
  if (width <= 0 || height <= 0) {
    throw invalid('Target frame dimensions must be positive.', 422);
  }
  if (src.width === width && src.height === height) return src;
  const horiz = src.width === width ? src.data : resampleAxis(src.data, src.width, width, src.height, true);
  const final = src.height === height ? horiz : resampleAxis(horiz, src.height, height, width, false);
  return { width, height, data: final };
}

export type ReferenceSource = {
  path: string;
  kind: 'video' | 'image';
  label: string;
};

export type SheetEntry = {
  frame: number;
  timeSec: number;
  remake: RgbImage;
  reference?: RgbImage;
  severity?: IssueSeverity | 'ok';
};

export type SampleOptions = {
  duration: number;
  frames?: readonly number[];
  count?: number;
  fromFrame?: number;
  toFrame?: number;
};

/** Select timeline frame indices to critique, evenly spaced across [fromFrame, toFrame]. */
export function sampleFrames(opts: SampleOptions): number[] {
  const { duration } = opts;
  if (!Number.isInteger(duration) || duration <= 0) {
    throw invalid('Project has no frames to critique.', 422);
  }
  if (opts.frames && opts.frames.length > 0) {
    const unique = [...new Set(opts.frames)].sort((a, b) => a - b);
    for (const f of unique) {
      if (!Number.isInteger(f) || f < 0 || f >= duration) {
        throw invalid(`Frame ${f} is outside timeline range 0..${duration - 1}.`, 422);
      }
    }
    return unique;
  }

  const start = opts.fromFrame ?? 0;
  const end = opts.toFrame ?? duration - 1;
  if (!Number.isInteger(start) || start < 0 || start >= duration) {
    throw invalid(`fromFrame ${start} is outside timeline range 0..${duration - 1}.`, 422);
  }
  if (!Number.isInteger(end) || end < 0 || end >= duration) {
    throw invalid(`toFrame ${end} is outside timeline range 0..${duration - 1}.`, 422);
  }
  if (start > end) {
    throw invalid('fromFrame must be less than or equal to toFrame.', 400);
  }

  const count = Math.max(MIN_SAMPLE_COUNT, Math.min(MAX_SAMPLE_COUNT, opts.count ?? DEFAULT_SAMPLE_COUNT));
  const span = end - start + 1;
  if (span <= count) {
    return Array.from({ length: span }, (_, i) => start + i);
  }

  const picked: number[] = [];
  for (let i = 0; i < count; i++) {
    const frame = Math.round(start + (i * (end - start)) / (count - 1));
    if (picked.at(-1) !== frame) picked.push(frame);
  }
  return picked;
}

/** Read allowed local reference roots from MOTION_IMPORT_ROOTS (delimiter-separated). */
export function envCritiqueRoots(): string[] {
  const raw = process.env.MOTION_IMPORT_ROOTS ?? '';
  return raw
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function isInsideRoot(rootReal: string, targetReal: string): boolean {
  const rel = relative(rootReal, targetReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function inferKindFromPath(filePath: string): 'video' | 'image' {
  const lower = filePath.toLowerCase();
  if (/\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)) return 'image';
  return 'video';
}

/** Validate and resolve either a project referenceAssetId or an opt-in local referencePath. */
export async function resolveReferenceSource(args: {
  project: Project;
  dataDir: string;
  referenceAssetId?: string;
  referencePath?: string;
  critiqueRoots?: readonly string[];
}): Promise<ReferenceSource | undefined> {
  const { project, dataDir, referenceAssetId, referencePath, critiqueRoots } = args;
  if (referenceAssetId && referencePath) {
    throw invalid('Specify either referenceAssetId or referencePath, not both.', 400);
  }
  if (referenceAssetId) {
    if (!Object.hasOwn(project.assets, referenceAssetId)) {
      throw missing('Reference asset not found in project.');
    }
    const asset = project.assets[referenceAssetId];
    if (!asset || (asset.kind !== 'video' && asset.kind !== 'image')) {
      throw invalid('Reference asset must be a video or image.', 422);
    }
    const mediaDir = join(dataDir, 'projects', project.id, 'media');
    const mediaRootReal = await realpath(mediaDir).catch(() => {
      throw missing('Asset media store not found.');
    });
    const candidate = join(mediaDir, asset.sha256);
    const targetReal = await realpath(candidate).catch(() => {
      throw missing('Reference asset media file not found.');
    });
    if (!isInsideRoot(mediaRootReal, targetReal)) {
      throw invalid('Reference asset path escapes media store.', 403);
    }
    return { path: targetReal, kind: asset.kind, label: asset.name };
  }

  if (referencePath) {
    if (referencePath.includes('\0')) {
      throw invalid('Invalid referencePath.', 400);
    }
    const roots = critiqueRoots ?? envCritiqueRoots();
    if (roots.length === 0) {
      throw invalid(
        'Local referencePath is disabled; configure MOTION_IMPORT_ROOTS or pass referenceAssetId.',
        403,
      );
    }
    const resolvedRoots: string[] = [];
    for (const root of roots) {
      if (root.includes('\0')) continue;
      const real = await realpath(root).catch(() => undefined);
      if (real) resolvedRoots.push(real);
    }
    if (resolvedRoots.length === 0) {
      throw invalid('Configured critique roots do not exist.', 403);
    }
    const targetReal = await realpath(referencePath).catch(() => {
      throw invalid('Reference path is not accessible or outside allowed roots.', 403);
    });
    if (!resolvedRoots.some((rootReal) => isInsideRoot(rootReal, targetReal))) {
      throw invalid('Reference path is outside allowed critique roots.', 403);
    }
    const info = await stat(targetReal).catch(() => undefined);
    if (!info?.isFile()) {
      throw invalid('Reference path must point to a regular file.', 400);
    }
    return { path: targetReal, kind: inferKindFromPath(targetReal), label: 'reference' };
  }

  return undefined;
}

/** Parse width/height from a PNG buffer's IHDR chunk without spawning ffmpeg. */
export function readPngDimensions(png: Buffer): { width: number; height: number } | undefined {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width <= 0 || height <= 0) return undefined;
  return { width, height };
}

/** Choose fast, aspect-preserving even pixel dimensions capped at maxWidth. */
export function analysisDimensions(
  sourceW: number,
  sourceH: number,
  maxWidth = 320,
): { width: number; height: number } {
  const safeW = Math.max(2, sourceW);
  const safeH = Math.max(2, sourceH);
  const scale = safeW > maxWidth ? maxWidth / safeW : 1;
  const width = Math.max(2, Math.round((safeW * scale) / 2) * 2);
  const height = Math.max(2, Math.round((safeH * scale) / 2) * 2);
  return { width, height };
}

function runFfmpeg(args: string[], input?: Buffer, timeoutMs = 20000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, {
      windowsHide: true,
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout?.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
    child.once('error', () => reject(invalid('Install ffmpeg on PATH to run visual critique.', 422)));
    child.once('close', (code) => {
      if (code !== 0) {
        const msg = Buffer.concat(err).toString('utf8').trim();
        reject(invalid(msg ? `ffmpeg failed: ${msg.slice(0, 180)}` : 'ffmpeg failed to process frame.', 422));
      } else {
        resolve(Buffer.concat(out));
      }
    });
    if (input && child.stdin) {
      child.stdin.on('error', () => undefined);
      child.stdin.end(input);
    }
  });
}

/** Decode a PNG buffer into tightly packed RGB24 bytes at the requested resolution (pure TypeScript). */
export async function decodePngToRgb(png: Buffer, width: number, height: number): Promise<RgbImage> {
  const decoded = decodePngRaw(png);
  return resizeRgb(decoded, width, height);
}

/** Extract a single reference frame as RGB24 at timeSec, letterboxed to match target aspect ratio. */
export async function extractReferenceFrameRgb(
  ref: ReferenceSource,
  timeSec: number,
  width: number,
  height: number,
): Promise<RgbImage> {
  if (ref.kind === 'image') {
    const bytes = await readFile(ref.path);
    if (hasPngSignature(bytes)) {
      const src = decodePngRaw(bytes);
      const scale = Math.min(width / src.width, height / src.height);
      const fitW = Math.max(1, Math.min(width, Math.round(src.width * scale)));
      const fitH = Math.max(1, Math.min(height, Math.round(src.height * scale)));
      const fitted = resizeRgb(src, fitW, fitH);
      if (fitW === width && fitH === height) return fitted;
      const out = new Uint8Array(width * height * 3);
      const offsetX = Math.floor((width - fitW) / 2);
      const offsetY = Math.floor((height - fitH) / 2);
      for (let y = 0; y < fitH; y++) {
        const sStart = y * fitW * 3;
        const dStart = ((offsetY + y) * width + offsetX) * 3;
        out.set(fitted.data.subarray(sStart, sStart + fitW * 3), dStart);
      }
      return { width, height, data: out };
    }
  }

  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`;
  const args = [
    '-nostdin',
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-format_whitelist',
    MEDIA_FORMAT_WHITELIST,
  ];
  if (ref.kind === 'video') {
    args.push('-ss', Math.max(0, timeSec).toFixed(3));
  }
  args.push('-i', ref.path, '-frames:v', '1', '-vf', vf, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1');
  const raw = await runFfmpeg(args);
  const expected = width * height * 3;
  if (raw.length < expected) {
    throw invalid(`Could not extract reference frame at ${timeSec.toFixed(2)}s.`, 422);
  }
  return { width, height, data: raw.subarray(0, expected) };
}

/** Encode a raw RGB24 buffer as PNG bytes in pure TypeScript (zero ffmpeg dependency). */
export async function encodeRgbToPng(image: RgbImage): Promise<Buffer> {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0 || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw invalid('PNG dimensions must be positive integers.', 422);
  }
  const rowBytes = width * 3;
  if (data.length < rowBytes * height) {
    throw invalid('RGB image buffer is smaller than expected.', 422);
  }
  const stride = 1 + rowBytes;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const dst = y * stride;
    raw[dst] = 0;
    const srcStart = y * rowBytes;
    raw.set(data.subarray(srcStart, srcStart + rowBytes), dst + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Compact 5x7 uppercase/digit bitmap font for dependency-free contact sheet labels.
const GLYPHS: Record<string, readonly string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

type Rgb = readonly [number, number, number];

const SEVERITY_COLORS: Record<IssueSeverity | 'ok', Rgb> = {
  critical: [239, 68, 68],
  major: [245, 158, 11],
  minor: [59, 130, 246],
  ok: [34, 197, 94],
};

function fillRect(canvas: RgbImage, x0: number, y0: number, w: number, h: number, color: Rgb): void {
  const xEnd = Math.min(canvas.width, x0 + w);
  const yEnd = Math.min(canvas.height, y0 + h);
  for (let y = Math.max(0, y0); y < yEnd; y++) {
    for (let x = Math.max(0, x0); x < xEnd; x++) {
      const o = (y * canvas.width + x) * 3;
      canvas.data[o] = color[0];
      canvas.data[o + 1] = color[1];
      canvas.data[o + 2] = color[2];
    }
  }
}

function drawText(canvas: RgbImage, text: string, x0: number, y0: number, color: Rgb, scale = 1): void {
  const upper = text.toUpperCase();
  let cursorX = x0;
  for (const ch of upper) {
    const glyph = GLYPHS[ch] ?? GLYPHS[' '];
    if (glyph) {
      for (let row = 0; row < glyph.length; row++) {
        const line = glyph[row] ?? '';
        for (let col = 0; col < line.length; col++) {
          if (line[col] === '1') {
            fillRect(canvas, cursorX + col * scale, y0 + row * scale, scale, scale, color);
          }
        }
      }
    }
    cursorX += 6 * scale;
  }
}

function blitScaled(dst: RgbImage, src: RgbImage, x0: number, y0: number, w: number, h: number): void {
  for (let y = 0; y < h; y++) {
    const dy = y0 + y;
    if (dy < 0 || dy >= dst.height) continue;
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h));
    for (let x = 0; x < w; x++) {
      const dx = x0 + x;
      if (dx < 0 || dx >= dst.width) continue;
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w));
      const sOff = (sy * src.width + sx) * 3;
      const dOff = (dy * dst.width + dx) * 3;
      dst.data[dOff] = src.data[sOff] ?? 0;
      dst.data[dOff + 1] = src.data[sOff + 1] ?? 0;
      dst.data[dOff + 2] = src.data[sOff + 2] ?? 0;
    }
  }
}

/** Compose a single labeled side-by-side comparison frame (ref left | remake right) in pure RGB24. */
export function composePairRgb(entry: SheetEntry, tileWidth = 320): RgbImage {
  const srcW = entry.remake.width;
  const srcH = entry.remake.height;
  const panelW = Math.max(64, tileWidth);
  const panelH = Math.max(36, Math.round((srcH * panelW) / srcW));
  const labelH = 22;
  const divider = 2;
  const width = entry.reference ? panelW * 2 + divider : panelW;
  const height = panelH + labelH;
  const canvas: RgbImage = { width, height, data: new Uint8Array(width * height * 3) };

  fillRect(canvas, 0, 0, width, height, [17, 24, 39]);
  const badgeColor = SEVERITY_COLORS[entry.severity ?? 'ok'];
  fillRect(canvas, 0, 0, 6, labelH, badgeColor);

  const label = entry.reference
    ? `REF | F${String(entry.frame).padStart(4, '0')} ${entry.timeSec.toFixed(2)}S`
    : `F${String(entry.frame).padStart(4, '0')} ${entry.timeSec.toFixed(2)}S`;
  drawText(canvas, label, 12, 7, [241, 245, 249], 1);

  if (entry.reference) {
    blitScaled(canvas, entry.reference, 0, labelH, panelW, panelH);
    fillRect(canvas, panelW, labelH, divider, panelH, [71, 85, 105]);
    blitScaled(canvas, entry.remake, panelW + divider, labelH, panelW, panelH);
  } else {
    blitScaled(canvas, entry.remake, 0, labelH, panelW, panelH);
  }
  return canvas;
}

/** Compose a labeled contact sheet grid of frames (or side-by-side ref|remake pairs) in pure RGB24. */
export function composeContactSheetRgb(
  entries: readonly SheetEntry[],
  opts: { maxWidth?: number; padding?: number } = {},
): RgbImage {
  if (entries.length === 0) {
    return { width: 2, height: 2, data: new Uint8Array(12) };
  }
  const hasRef = entries.some((e) => e.reference !== undefined);
  const padding = opts.padding ?? 8;
  const maxWidth = opts.maxWidth ?? 1600;
  const cols = hasRef
    ? Math.min(2, entries.length)
    : Math.min(4, Math.max(2, Math.ceil(Math.sqrt(entries.length))));
  const rows = Math.ceil(entries.length / cols);
  const availPerCell = Math.max(120, Math.floor((maxWidth - padding * (cols + 1)) / cols));
  const panelW = hasRef ? Math.max(64, Math.floor((availPerCell - 2) / 2)) : availPerCell;

  const tiles = entries.map((entry) => composePairRgb(entry, panelW));
  const cellW = tiles.reduce((m, t) => Math.max(m, t.width), 0);
  const cellH = tiles.reduce((m, t) => Math.max(m, t.height), 0);
  const width = cols * cellW + (cols + 1) * padding;
  const height = rows * cellH + (rows + 1) * padding;
  const canvas: RgbImage = { width, height, data: new Uint8Array(width * height * 3) };
  fillRect(canvas, 0, 0, width, height, [10, 14, 22]);

  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (!tile) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = padding + col * (cellW + padding);
    const y = padding + row * (cellH + padding);
    blitScaled(canvas, tile, x, y, tile.width, tile.height);
  }
  return canvas;
}

/** Compose and encode a contact sheet PNG, downscaling automatically to stay under MAX_SHEET_BYTES. */
export async function composeContactSheetPng(entries: readonly SheetEntry[]): Promise<Buffer> {
  let maxWidth = 1440;
  for (let attempt = 0; attempt < 4; attempt++) {
    const sheet = composeContactSheetRgb(entries, { maxWidth });
    const png = await encodeRgbToPng(sheet);
    if (png.length <= MAX_SHEET_BYTES) return png;
    maxWidth = Math.max(480, Math.floor(maxWidth * 0.72));
  }
  throw invalid('Contact sheet PNG exceeds size limit. Sample fewer frames.', 422);
}

/** Compose and encode a single side-by-side pair PNG. */
export async function composePairPng(entry: SheetEntry, tileWidth = 360): Promise<Buffer> {
  return encodeRgbToPng(composePairRgb(entry, tileWidth));
}
