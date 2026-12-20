import { spawn } from 'node:child_process';
import { lstat, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, resolve, sep } from 'node:path';
import { FrameSchema, UndoBodySchema } from '@motion-studio/core';
import { z } from 'zod';
import { HttpError, invalid } from '../http/errors';

export const ExportFormatSchema = z.enum(['mp4', 'webm', 'gif']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const ExportQualitySchema = z.enum(['draft', 'standard', 'high']);
export type ExportQuality = z.infer<typeof ExportQualitySchema>;

const RangeRefineMessage = 'fromFrame must be less than or equal to toFrame.';
function validRange(value: { fromFrame?: number; toFrame?: number }) {
  return value.fromFrame === undefined || value.toFrame === undefined || value.fromFrame <= value.toFrame;
}

export const ExportPresetOptionsSchema = z
  .strictObject({
    format: ExportFormatSchema.default('mp4'),
    quality: ExportQualitySchema.default('standard'),
    fromFrame: FrameSchema.optional(),
    toFrame: FrameSchema.optional(),
  })
  .refine(validRange, { message: RangeRefineMessage, path: ['toFrame'] });
export type ExportPresetOptions = z.infer<typeof ExportPresetOptionsSchema>;

export const ExportStartBodySchema = UndoBodySchema.extend({
  format: ExportFormatSchema.default('mp4'),
  quality: ExportQualitySchema.default('standard'),
  fromFrame: FrameSchema.optional(),
  toFrame: FrameSchema.optional(),
}).refine(validRange, { message: RangeRefineMessage, path: ['toFrame'] });
export type ExportStartBody = z.infer<typeof ExportStartBodySchema>;

export const EXPORT_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*\.(mp4|webm|gif)$/;
export const ExportFilenameSchema = z.string().regex(EXPORT_FILENAME_RE, 'Invalid export filename.');

export type VideoRenderOptions = {
  codec?: 'h264' | 'vp9';
  audioCodec?: 'aac' | 'opus';
  crf?: number;
  scale?: number;
  frameRange?: [number, number];
};

export type GifEncodeOptions = {
  fps: number;
  maxWidth: number;
};

export type ExportRecord = {
  filename: string;
  format: ExportFormat;
  quality?: ExportQuality;
  sizeBytes: number;
  revision: number | null;
  createdAt: string;
  fromFrame?: number;
  toFrame?: number;
};

const ExportMetaSchema = z.object({
  filename: ExportFilenameSchema,
  format: ExportFormatSchema,
  quality: ExportQualitySchema.optional(),
  revision: z.number().int().min(0).nullable(),
  createdAt: z.string(),
  fromFrame: FrameSchema.optional(),
  toFrame: FrameSchema.optional(),
});

const VIDEO_PRESETS: Record<ExportFormat, Record<ExportQuality, Omit<VideoRenderOptions, 'frameRange'>>> = {
  mp4: {
    draft: { codec: 'h264', audioCodec: 'aac', crf: 28, scale: 0.5 },
    standard: { codec: 'h264', audioCodec: 'aac' },
    high: { codec: 'h264', audioCodec: 'aac', crf: 16, scale: 1 },
  },
  webm: {
    draft: { codec: 'vp9', audioCodec: 'opus', crf: 40, scale: 0.5 },
    standard: { codec: 'vp9', audioCodec: 'opus', crf: 30, scale: 1 },
    high: { codec: 'vp9', audioCodec: 'opus', crf: 20, scale: 1 },
  },
  // GIF renders an intermediate MP4 first, then encodes two-pass palettegen/paletteuse via ffmpeg.
  gif: {
    draft: { codec: 'h264', audioCodec: 'aac', crf: 28, scale: 0.5 },
    standard: { codec: 'h264', audioCodec: 'aac', crf: 20, scale: 1 },
    high: { codec: 'h264', audioCodec: 'aac', crf: 16, scale: 1 },
  },
};

const GIF_PRESETS: Record<ExportQuality, GifEncodeOptions> = {
  draft: { fps: 10, maxWidth: 480 },
  standard: { fps: 15, maxWidth: 720 },
  high: { fps: 15, maxWidth: 720 },
};

export function resolveVideoRenderOptions(
  format: ExportFormat,
  quality: ExportQuality,
  range?: [number, number],
): VideoRenderOptions {
  const base = VIDEO_PRESETS[format][quality];
  return range ? { ...base, frameRange: range } : { ...base };
}

export function resolveGifOptions(quality: ExportQuality): GifEncodeOptions {
  return GIF_PRESETS[quality];
}

export function resolveExportRange(
  range: { fromFrame?: number; toFrame?: number },
  duration: number,
): [number, number] | undefined {
  if (range.fromFrame === undefined && range.toFrame === undefined) return undefined;
  if (duration <= 0) {
    throw new HttpError(422, {
      code: 'OUT_OF_RANGE',
      message: 'Cannot export a range from an empty timeline.',
    });
  }
  const lastFrame = duration - 1;
  const from = range.fromFrame ?? 0;
  const to = range.toFrame ?? lastFrame;
  if (from > to) throw invalid(RangeRefineMessage, 400);
  if (from < 0 || to > lastFrame) {
    throw new HttpError(422, {
      code: 'OUT_OF_RANGE',
      message: `Choose frames between 0 and ${lastFrame}.`,
    });
  }
  return [from, to];
}

export function mimeForFormat(format: ExportFormat): string {
  switch (format) {
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'gif':
      return 'image/gif';
  }
}

export function parseFormatFromFilename(filename: string): ExportFormat | undefined {
  const match = EXPORT_FILENAME_RE.exec(filename);
  if (!match) return undefined;
  return match[1] as ExportFormat;
}

export function safeExportDir(dataDir: string, projectId: string): string {
  if (
    !projectId ||
    projectId.includes('/') ||
    projectId.includes('\\') ||
    projectId.includes('..') ||
    projectId.includes('\0')
  ) {
    throw invalid('Invalid project id.');
  }
  const root = resolve(dataDir, 'exports');
  const dir = resolve(root, projectId);
  if (!dir.startsWith(root + sep)) throw invalid('Invalid project id.');
  return dir;
}

export function safeExportPath(dir: string, filename: string): string {
  const parsed = ExportFilenameSchema.safeParse(filename);
  if (!parsed.success || basename(filename) !== filename) {
    throw invalid('Invalid export filename.');
  }
  const root = resolve(dir);
  const target = resolve(root, parsed.data);
  if (!target.startsWith(root + sep)) throw invalid('Invalid export filename.');
  return target;
}

export async function resolveExistingExportFile(dir: string, filename: string): Promise<string | undefined> {
  const target = safeExportPath(dir, filename);
  const info = await lstat(target).catch(() => undefined);
  if (!info?.isFile() || info.isSymbolicLink()) return undefined;
  const [realRoot, realTarget] = await Promise.all([realpath(dir), realpath(target)]).catch(() => [
    undefined,
    undefined,
  ]);
  if (!realRoot || !realTarget?.startsWith(realRoot + sep)) return undefined;
  return realTarget;
}

function metaPathFor(filePath: string) {
  return `${filePath}.meta.json`;
}

export async function writeExportMeta(dir: string, meta: Omit<ExportRecord, 'sizeBytes'>): Promise<void> {
  const filePath = safeExportPath(dir, meta.filename);
  await writeFile(metaPathFor(filePath), JSON.stringify(meta), { mode: 0o600 });
}

export async function listProjectExports(dir: string): Promise<ExportRecord[]> {
  const entries = await readdir(dir).catch(() => [] as string[]);
  const records: ExportRecord[] = [];
  for (const entry of entries) {
    const format = parseFormatFromFilename(entry);
    if (!format) continue;
    const filePath = safeExportPath(dir, entry);
    const info = await lstat(filePath).catch(() => undefined);
    if (!info?.isFile() || info.isSymbolicLink()) continue;
    const rawMeta = await readFile(metaPathFor(filePath), 'utf8').catch(() => undefined);
    let parsedMeta: ReturnType<typeof ExportMetaSchema.safeParse> | undefined;
    if (rawMeta) {
      try {
        parsedMeta = ExportMetaSchema.safeParse(JSON.parse(rawMeta));
      } catch {
        parsedMeta = undefined;
      }
    }
    if (parsedMeta?.success && parsedMeta.data.filename === entry) {
      records.push({
        filename: entry,
        format: parsedMeta.data.format,
        sizeBytes: info.size,
        revision: parsedMeta.data.revision,
        createdAt: parsedMeta.data.createdAt,
        ...(parsedMeta.data.quality ? { quality: parsedMeta.data.quality } : {}),
        ...(parsedMeta.data.fromFrame !== undefined ? { fromFrame: parsedMeta.data.fromFrame } : {}),
        ...(parsedMeta.data.toFrame !== undefined ? { toFrame: parsedMeta.data.toFrame } : {}),
      });
    } else {
      records.push({
        filename: entry,
        format,
        sizeBytes: info.size,
        revision: null,
        createdAt: info.mtime.toISOString(),
      });
    }
  }
  return records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export class GifExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GifExportError';
  }
}

function runFfmpeg(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(new GifExportError('Export cancelled.'));
      return;
    }
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString('utf8');
    });
    const onAbort = () => {
      child.kill('SIGTERM');
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    child.once('error', (error: NodeJS.ErrnoException) => {
      cleanup();
      if (error.code === 'ENOENT') {
        rejectPromise(new GifExportError('Install ffmpeg on PATH to export animated GIFs.'));
      } else {
        rejectPromise(new GifExportError('GIF encoding failed to start.'));
      }
    });
    child.once('close', (code) => {
      cleanup();
      if (signal?.aborted) {
        rejectPromise(new GifExportError('Export cancelled.'));
        return;
      }
      if (code === 0) resolvePromise();
      else rejectPromise(new GifExportError('ffmpeg could not encode the GIF.'));
    });
  });
}

export function gifFilterChain(options: GifEncodeOptions): string {
  return `fps=${options.fps},scale='min(${options.maxWidth},iw)':-1:flags=lanczos`;
}

export async function encodeGifFromMp4(
  inputMp4: string,
  outputGif: string,
  palettePath: string,
  options: GifEncodeOptions,
  signal?: AbortSignal,
  onPass?: (pass: 1 | 2) => void,
): Promise<void> {
  const chain = gifFilterChain(options);
  try {
    onPass?.(1);
    await runFfmpeg(
      ['-y', '-i', inputMp4, '-vf', `${chain},palettegen=stats_mode=diff`, palettePath],
      signal,
    );
    onPass?.(2);
    await runFfmpeg(
      [
        '-y',
        '-i',
        inputMp4,
        '-i',
        palettePath,
        '-lavfi',
        `${chain} [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
        '-loop',
        '0',
        outputGif,
      ],
      signal,
    );
  } finally {
    await rm(palettePath, { force: true }).catch(() => {});
  }
}
