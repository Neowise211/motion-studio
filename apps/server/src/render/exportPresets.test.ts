import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from './engine';
import {
  ExportPresetOptionsSchema,
  ExportStartBodySchema,
  encodeGifFromMp4,
  resolveGifOptions,
  resolveVideoRenderOptions,
  safeExportDir,
} from './exportPresets';

let app: Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let projectId: string;
let url: string;
let revision: number;
const headers = { host: '127.0.0.1' };

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'export-presets-'));
  app = await createApp({ dataDir });
  const { project } = (
    await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers,
      payload: { preset: '16:9', name: 'Presets' },
    })
  ).json();
  projectId = project.id;
  url = `/api/projects/${projectId}`;
  revision = project.revision;
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

async function addClip(length = 90) {
  const project = (await app.inject({ headers, url })).json().project;
  const trackId = project.tracks.find((t: { kind: string }) => t.kind === 'overlay').id;
  const res = await app.inject({
    method: 'POST',
    url: `${url}/edits`,
    headers,
    payload: {
      projectId,
      expectedRevision: project.revision,
      requestId: 'req_clip',
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: 'clip_one',
            kind: 'motion',
            trackId,
            start: 0,
            length,
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Hello' },
            designDurationInFrames: length,
          },
        },
      ],
    },
  });
  revision = res.json().revision;
}

function post(path: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', headers, url: url + path, payload });
}

it('preserves default {} preset options and validates schema bounds', () => {
  expect(ExportPresetOptionsSchema.parse({})).toEqual({
    format: 'mp4',
    quality: 'standard',
  });
  expect(ExportStartBodySchema.parse({ expectedRevision: 0, requestId: 'req_default' })).toEqual({
    expectedRevision: 0,
    requestId: 'req_default',
    format: 'mp4',
    quality: 'standard',
  });
  expect(
    ExportStartBodySchema.safeParse({
      expectedRevision: 0,
      requestId: 'req_bad_range',
      fromFrame: 40,
      toFrame: 10,
    }).success,
  ).toBe(false);
  expect(
    ExportStartBodySchema.safeParse({
      expectedRevision: 0,
      requestId: 'req_bad_fmt',
      format: 'avi',
    }).success,
  ).toBe(false);
  expect(
    ExportStartBodySchema.safeParse({
      expectedRevision: 0,
      requestId: 'req_bad_q',
      quality: 'ultra',
    }).success,
  ).toBe(false);
  expect(
    ExportStartBodySchema.safeParse({
      expectedRevision: 0,
      requestId: 'req_neg',
      fromFrame: -1,
    }).success,
  ).toBe(false);
  expect(
    ExportStartBodySchema.parse({
      expectedRevision: 2,
      requestId: 'req_valid',
      format: 'webm',
      quality: 'high',
      fromFrame: 5,
      toFrame: 25,
    }),
  ).toEqual({
    expectedRevision: 2,
    requestId: 'req_valid',
    format: 'webm',
    quality: 'high',
    fromFrame: 5,
    toFrame: 25,
  });
});

it('maps format and quality presets to expected render options', () => {
  expect(resolveVideoRenderOptions('mp4', 'standard')).toEqual({
    codec: 'h264',
    audioCodec: 'aac',
  });
  expect(resolveVideoRenderOptions('mp4', 'draft', [10, 40])).toEqual({
    codec: 'h264',
    audioCodec: 'aac',
    crf: 28,
    scale: 0.5,
    frameRange: [10, 40],
  });
  expect(resolveVideoRenderOptions('webm', 'high', [0, 29])).toEqual({
    codec: 'vp9',
    audioCodec: 'opus',
    crf: 20,
    scale: 1,
    frameRange: [0, 29],
  });
  expect(resolveGifOptions('standard')).toEqual({ fps: 15, maxWidth: 720 });
});

it('rejects invalid format, quality, inverted range and out-of-range frames via HTTP', async () => {
  expect(
    (await post('/exports', { expectedRevision: revision, requestId: 'req_f', format: 'mov' })).statusCode,
  ).toBe(400);
  expect(
    (await post('/exports', { expectedRevision: revision, requestId: 'req_q', quality: 'extreme' }))
      .statusCode,
  ).toBe(400);
  expect(
    (await post('/exports', { expectedRevision: revision, requestId: 'req_inv', fromFrame: 20, toFrame: 5 }))
      .statusCode,
  ).toBe(400);
  // Empty timeline cannot export a custom range.
  expect(
    (
      await post('/exports', {
        expectedRevision: revision,
        requestId: 'req_empty',
        fromFrame: 0,
        toFrame: 10,
      })
    ).statusCode,
  ).toBe(422);

  await addClip(60);
  expect(
    (await post('/exports', { expectedRevision: revision, requestId: 'req_oob', fromFrame: 0, toFrame: 60 }))
      .statusCode,
  ).toBe(422);
});

it('passes preset and range options to the renderer and lists/serves completed exports safely', async () => {
  await addClip(90);
  let capturedOptions: unknown;
  vi.spyOn(RenderEngine.prototype, 'video').mockImplementation(
    async (_project, _assets, file, progress, options) => {
      capturedOptions = options;
      progress(0.8, true);
      await writeFile(file, 'fake-webm-bytes');
    },
  );

  const started = await post('/exports', {
    expectedRevision: revision,
    requestId: 'req_webm',
    format: 'webm',
    quality: 'high',
    fromFrame: 10,
    toFrame: 39,
  });
  expect(started.statusCode).toBe(200);
  const { jobId } = started.json();

  let status: { phase: string; outputPath?: string } = { phase: 'queued' };
  await vi.waitFor(async () => {
    status = (await app.inject({ headers, url: `${url}/exports/${jobId}` })).json();
    expect(status.phase).toBe('done');
  });

  expect(capturedOptions).toEqual({
    codec: 'vp9',
    audioCodec: 'opus',
    crf: 20,
    scale: 1,
    frameRange: [10, 39],
  });

  const listRes = await app.inject({ headers, url: `${url}/exports` });
  expect(listRes.statusCode).toBe(200);
  const { exports } = listRes.json();
  expect(exports).toHaveLength(1);
  expect(exports[0]).toMatchObject({
    filename: `${jobId}.webm`,
    format: 'webm',
    quality: 'high',
    sizeBytes: 15,
    revision,
    fromFrame: 10,
    toFrame: 39,
  });

  // Safe download works.
  const dl = await app.inject({ headers, url: `${url}/exports/files/${jobId}.webm` });
  expect(dl.statusCode).toBe(200);
  expect(dl.headers['content-type']).toBe('video/webm');
  expect(dl.headers['x-content-type-options']).toBe('nosniff');
  expect(dl.body).toBe('fake-webm-bytes');

  // Path traversal and non-export sidecars are rejected.
  expect((await app.inject({ headers, url: `${url}/exports/files/%2e%2e%2fsecret.webm` })).statusCode).toBe(
    400,
  );
  expect(
    (await app.inject({ headers, url: `${url}/exports/files/${jobId}.webm.meta.json` })).statusCode,
  ).toBe(400);

  // Symlinks inside exports directory are ignored and cannot be downloaded.
  const outsideFile = join(dataDir, 'outside.mp4');
  await writeFile(outsideFile, 'secret');
  const exportDir = safeExportDir(dataDir, projectId);
  await symlink(outsideFile, join(exportDir, 'job_sym.mp4'));
  expect((await app.inject({ headers, url: `${url}/exports/files/job_sym.mp4` })).statusCode).toBe(404);
  const afterList = (await app.inject({ headers, url: `${url}/exports` })).json().exports;
  expect(afterList.map((item: { filename: string }) => item.filename)).toEqual([`${jobId}.webm`]);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;

it.skipIf(!hasFfmpeg)('encodes a valid GIF with two-pass palettegen/paletteuse via ffmpeg', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gif-encode-'));
  try {
    const mp4 = join(dir, 'in.mp4');
    const gif = join(dir, 'out.gif');
    const palette = join(dir, 'palette.png');
    execFileSync('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x180:d=0.4:r=15',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      mp4,
    ]);
    const passes: number[] = [];
    await encodeGifFromMp4(mp4, gif, palette, { fps: 15, maxWidth: 720 }, undefined, (pass) =>
      passes.push(pass),
    );
    expect(passes).toEqual([1, 2]);
    const header = (await readFile(gif)).subarray(0, 6).toString('ascii');
    expect(header === 'GIF89a' || header === 'GIF87a').toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
