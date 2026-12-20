import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { newId, type Project } from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from '../render/engine';
import { composeContactSheetRgb, MAX_SHEET_BYTES, readPngDimensions, sampleFrames } from './sheet';

type Rgb = readonly [number, number, number];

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

function makePng(
  width: number,
  height: number,
  bg: Rgb,
  rect?: { x: number; y: number; w: number; h: number; color: Rgb },
): Buffer {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const inRect =
        rect !== undefined && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      const color = inRect ? rect.color : bg;
      const o = row + 1 + x * 3;
      raw[o] = color[0];
      raw[o + 1] = color[1];
      raw[o + 2] = color[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;

let app: Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let refDir: string;
let project: Project;
let savedRoots: string | undefined;

beforeEach(async () => {
  savedRoots = process.env.MOTION_IMPORT_ROOTS;
  delete process.env.MOTION_IMPORT_ROOTS;
  dataDir = await mkdtemp(join(tmpdir(), 'ms-critique-'));
  refDir = await mkdtemp(join(tmpdir(), 'ms-critique-ref-'));
  app = await createApp({ dataDir });
  project = (
    await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Critique Demo', preset: '16:9' },
    })
  ).json().project;
});

afterEach(async () => {
  if (savedRoots === undefined) delete process.env.MOTION_IMPORT_ROOTS;
  else process.env.MOTION_IMPORT_ROOTS = savedRoots;
  await app.close();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
  await rm(refDir, { recursive: true, force: true });
});

async function addTitleClip(length = 90) {
  const trackId = project.tracks.find((t) => t.kind === 'overlay')?.id;
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/edits`,
    payload: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            trackId,
            start: 0,
            length,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Hello' },
            designDurationInFrames: length,
          },
        },
      ],
    },
  });
  expect(response.statusCode).toBe(200);
  project = (await app.inject(`/api/projects/${project.id}`)).json().project;
}

describe('sampleFrames and sheet compositor', () => {
  it('samples evenly spaced frames and respects ranges', () => {
    expect(sampleFrames({ duration: 100, count: 5 })).toEqual([0, 25, 50, 74, 99]);
    expect(sampleFrames({ duration: 100, fromFrame: 20, toFrame: 60, count: 3 })).toEqual([20, 40, 60]);
    expect(sampleFrames({ duration: 5, count: 12 })).toEqual([0, 1, 2, 3, 4]);
    expect(() => sampleFrames({ duration: 10, frames: [12] })).toThrow();
  });

  it('composes labeled side-by-side contact sheet RGB canvases', () => {
    const remake = { width: 160, height: 90, data: new Uint8Array(160 * 90 * 3).fill(20) };
    const reference = { width: 160, height: 90, data: new Uint8Array(160 * 90 * 3).fill(200) };
    const sheet = composeContactSheetRgb([
      { frame: 0, timeSec: 0, remake, reference, severity: 'ok' },
      { frame: 30, timeSec: 1, remake, reference, severity: 'critical' },
    ]);
    expect(sheet.width).toBeGreaterThan(300);
    expect(sheet.height).toBeGreaterThan(80);
    expect(sheet.data.length).toBe(sheet.width * sheet.height * 3);
  });
});

describe('POST /api/projects/:projectId/critique', () => {
  it('returns 404 for unknown project', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/prj_missing/critique',
      payload: { count: 2 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('validates body schema and rejects conflicting or reversed options', async () => {
    const invalidKey = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { unknownField: true },
    });
    expect(invalidKey.statusCode).toBe(400);

    const reversed = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { fromFrame: 50, toFrame: 10 },
    });
    expect(reversed.statusCode).toBe(400);

    const bothRefs = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { referenceAssetId: 'ast_abc', referencePath: '/tmp/foo.png' },
    });
    expect(bothRefs.statusCode).toBe(400);
  });

  it('rejects referencePath when roots are unconfigured or path escapes allowed root', async () => {
    const refFile = join(refDir, 'ref.png');
    await writeFile(refFile, makePng(160, 90, [16, 24, 40]));

    // Disabled when MOTION_IMPORT_ROOTS is unset.
    const disabled = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { referencePath: refFile, count: 2 },
    });
    expect(disabled.statusCode).toBe(403);

    // Enable refDir, then try path outside refDir.
    process.env.MOTION_IMPORT_ROOTS = refDir;
    const outsideFile = join(dataDir, 'outside.png');
    await writeFile(outsideFile, makePng(160, 90, [16, 24, 40]));
    const traversal = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { referencePath: join(refDir, '..', 'outside.png'), count: 2 },
    });
    expect(traversal.statusCode).toBe(403);
  });

  it('renders sampled frames, scores them, and returns a labeled contact sheet PNG', async () => {
    await addTitleClip(90);
    const still = vi.spyOn(RenderEngine.prototype, 'still').mockImplementation(async (_p, _u, frame) => {
      const shift = Math.min(40, Math.floor(frame / 2));
      return makePng(320, 180, [16, 24, 40], {
        x: 36 + shift,
        y: 26,
        w: 210,
        h: 128,
        color: [248, 250, 252],
      });
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { count: 4, scale: 0.5, includeSheet: true, includePairs: true },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(still).toHaveBeenCalledTimes(4);
    expect(body.projectId).toBe(project.id);
    expect(body.sampledFrames).toEqual([0, 30, 59, 89]);
    expect(body.hasReference).toBe(false);
    expect(body.scores.overall).toBeGreaterThanOrEqual(70);
    expect(body.frames).toHaveLength(4);
    expect(typeof body.contactSheetPngBase64).toBe('string');

    const sheetBuf = Buffer.from(body.contactSheetPngBase64, 'base64');
    expect(sheetBuf.length).toBeLessThanOrEqual(MAX_SHEET_BYTES);
    expect(readPngDimensions(sheetBuf)).toBeDefined();
    expect(body.pairs).toHaveLength(4);
  });

  it('compares against a validated referencePath inside MOTION_IMPORT_ROOTS', async () => {
    await addTitleClip(60);
    const refFile = join(refDir, 'target.png');
    await writeFile(
      refFile,
      makePng(320, 180, [245, 245, 245], { x: 40, y: 30, w: 240, h: 120, color: [20, 200, 80] }),
    );
    process.env.MOTION_IMPORT_ROOTS = refDir;

    vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(
      makePng(320, 180, [16, 24, 40], { x: 40, y: 30, w: 240, h: 120, color: [248, 250, 252] }),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { frames: [0, 30], referencePath: refFile, includeSheet: true },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.hasReference).toBe(true);
    expect(body.readyToShip).toBe(false);
    expect(body.polishChecklist.paletteMatched).toBe(false);
    expect(
      body.issues.some(
        (i: { dimension: string; severity: string }) => i.dimension === 'colour' && i.severity === 'major',
      ),
    ).toBe(true);
    expect(body.frames[0].reference.paletteSimilarity).toBeLessThan(0.55);
  });

  it('compares against a project referenceAssetId (uploaded image)', async () => {
    await app.listen({ host: '127.0.0.1', port: 0 });
    await addTitleClip(30);
    const refPng = makePng(320, 180, [16, 24, 40], { x: 40, y: 30, w: 240, h: 120, color: [248, 250, 252] });
    const upload = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/assets?name=ref.png`,
      headers: { 'content-type': 'image/png' },
      payload: refPng,
    });
    expect(upload.statusCode).toBe(200);
    const assetId = upload.json().asset.id as string;

    vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(refPng);
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { frames: [0, 15], referenceAssetId: assetId, includeSheet: false },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.hasReference).toBe(true);
    expect(body.contactSheetPngBase64).toBeUndefined();
    expect(body.frames[0].reference.visualSimilarity).toBeGreaterThan(0.95);
    expect(body.frames[0].reference.paletteSimilarity).toBeGreaterThan(0.95);

    const missingAsset = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/critique`,
      payload: { frames: [0], referenceAssetId: 'ast_missing' },
    });
    expect(missingAsset.statusCode).toBe(404);
  });

  it.skipIf(!hasFfmpeg)(
    'extracts frames from a reference video path inside MOTION_IMPORT_ROOTS',
    async () => {
      await addTitleClip(60);
      const videoPath = join(refDir, 'ref.mp4');
      const gen = spawnSync(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'color=c=0x101828:s=320x180:d=2:r=30',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          'libx264',
          videoPath,
        ],
        { timeout: 15000 },
      );
      expect(gen.status).toBe(0);
      process.env.MOTION_IMPORT_ROOTS = refDir;

      vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(
        makePng(320, 180, [16, 24, 40], { x: 40, y: 30, w: 240, h: 120, color: [248, 250, 252] }),
      );
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/critique`,
        payload: { frames: [0, 30], referencePath: videoPath, includeSheet: true },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.hasReference).toBe(true);
      expect(body.frames).toHaveLength(2);
      expect(readPngDimensions(Buffer.from(body.contactSheetPngBase64, 'base64'))).toBeDefined();
    },
  );

  it('critiques a pending proposal candidate without applying it', async () => {
    const token = newId('req');
    await app.close();
    app = await createApp({
      dataDir,
      mcpToken: token,
    });
    const created = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'Prop Demo', preset: '16:9' },
      })
    ).json().project as Project;
    const proposeRes = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'edit_propose',
          arguments: {
            projectId: created.id,
            requestId: newId('req'),
            expectedRevision: created.revision,
            rationale: 'Add title clip for critique',
            commands: [
              {
                op: 'clip.add',
                clip: {
                  id: newId('clip'),
                  trackId: created.tracks.find((t) => t.kind === 'overlay')?.id,
                  start: 0,
                  length: 60,
                  kind: 'motion',
                  component: { type: 'builtin', id: 'title' },
                  props: { text: 'Candidate' },
                  designDurationInFrames: 60,
                },
              },
            ],
          },
        },
      },
    });
    expect(proposeRes.statusCode).toBe(200);
    const proposalId = proposeRes.json().result.structuredContent.proposal.id as string;

    const still = vi.spyOn(RenderEngine.prototype, 'still').mockImplementation(async (_p, _u, frame) => {
      return makePng(320, 180, [16, 24, 40], {
        x: 36 + Math.floor(frame / 2),
        y: 26,
        w: 210,
        h: 128,
        color: [248, 250, 252],
      });
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${created.id}/critique`,
      payload: { proposalId, count: 3, includeSheet: false },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.proposalId).toBe(proposalId);
    expect(body.durationFrames).toBe(60);
    expect(body.sampledFrames).toEqual([0, 30, 59]);
    expect(still).toHaveBeenCalledTimes(3);
    expect(Object.keys(still.mock.calls[0]?.[0].clips ?? {})).toHaveLength(1);

    // Committed project stays unmodified.
    const latest = (await app.inject(`/api/projects/${created.id}`)).json().project as Project;
    expect(Object.keys(latest.clips)).toHaveLength(0);
  });
});
