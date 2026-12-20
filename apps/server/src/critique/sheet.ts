// Frame sampling, traversal-safe reference extraction, raw RGB decoding via ffmpeg,
// and dependency-free labeled contact sheet composition (side-by-side when paired with a reference).

import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join, relative } from 'node:path';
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

/** Decode a PNG buffer into tightly packed RGB24 bytes at the requested resolution. */
export async function decodePngToRgb(png: Buffer, width: number, height: number): Promise<RgbImage> {
  const raw = await runFfmpeg(
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'image2pipe',
      '-i',
      'pipe:0',
      '-vf',
      `scale=${width}:${height}:flags=area`,
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    png,
  );
  const expected = width * height * 3;
  if (raw.length < expected) {
    throw invalid('Decoded frame buffer is smaller than expected.', 422);
  }
  return { width, height, data: raw.subarray(0, expected) };
}

/** Extract a single reference frame as RGB24 at timeSec, letterboxed to match target aspect ratio. */
export async function extractReferenceFrameRgb(
  ref: ReferenceSource,
  timeSec: number,
  width: number,
  height: number,
): Promise<RgbImage> {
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

/** Encode a raw RGB24 buffer as PNG bytes using ffmpeg. */
export function encodeRgbToPng(image: RgbImage): Promise<Buffer> {
  return runFfmpeg(
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      `${image.width}x${image.height}`,
      '-i',
      'pipe:0',
      '-frames:v',
      '1',
      '-compression_level',
      '6',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      'pipe:1',
    ],
    Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength),
  );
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
