import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectResponseSchema } from '@motion-studio/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { MAX_PEAKS, PeakReducer } from './peaks';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let url: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'peaks-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Peaks', preset: '16:9' },
  });
  url = `/api/projects/${ProjectResponseSchema.parse(created.json()).project.id}`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

function samples(values: number[]) {
  const buffer = Buffer.alloc(values.length * 2);
  values.forEach((value, i) => {
    buffer.writeInt16LE(value, i * 2);
  });
  return buffer;
}

it('reduces 80 samples to one peak, across odd chunk boundaries', () => {
  const reducer = new PeakReducer();
  const bytes = samples([...Array(80).fill(0), ...Array(79).fill(100), -32768]);
  reducer.push(bytes.subarray(0, 7));
  reducer.push(bytes.subarray(7));
  expect([...reducer.finish().values]).toEqual([0, 255]);
});

it('preserves early peaks and a partial tail across repeated window doubling', () => {
  const reducer = new PeakReducer();
  const block = samples(Array(80 * 1000).fill(1));
  block.writeInt16LE(-32768, 160);
  for (let i = 0; i < 200; i++) reducer.push(block);
  reducer.push(samples([16384]));
  const { values, perSecond } = reducer.finish();
  expect(perSecond).toBe(25);
  expect(values.length).toBe(MAX_PEAKS / 2 + 1);
  expect(values[0]).toBe(255);
  expect(values.at(-1)).toBe(128);
});

async function stubFfmpeg(script: string) {
  const bin = await mkdtemp(join(tmpdir(), 'bin-'));
  const ffmpeg = join(bin, 'ffmpeg');
  await writeFile(ffmpeg, `#!/bin/sh\n${script}\n`);
  await chmod(ffmpeg, 0o755);
  vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
  return bin;
}

async function addAudio(tail = 'tone') {
  const mime = 'audio/wav';
  const probe = await stubFfprobe();
  const response = await app.inject({
    method: 'POST',
    url: `${url}/assets?name=${tail}.wav`,
    headers: { 'content-type': mime },
    payload: Buffer.from(`fake-audio-${tail}`),
  });
  expect(response.statusCode).toBe(200);
  return { asset: response.json().asset as { id: string; sha256: string }, probe };
}
async function stubFfprobe() {
  const bin = await mkdtemp(join(tmpdir(), 'bin-'));
  const ffprobe = join(bin, 'ffprobe');
  await writeFile(ffprobe, '#!/bin/sh\necho 2.0\n');
  await chmod(ffprobe, 0o755);
  vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
  return bin;
}

it.skipIf(process.platform === 'win32')(
  'serves peaks from stubbed ffmpeg and caches the sidecar',
  async () => {
    // 1 s of audio: 8000 samples, loud first half.
    const bin = await stubFfmpeg(
      `node -e 'const b=Buffer.alloc(16000);for(let i=0;i<8000;i++)b.writeInt16LE(i<4000?16384:0,i*2);process.stdout.write(b)'`,
    );
    const { asset, probe } = await addAudio();
    const response = await app.inject({ url: `${url}/assets/${asset.id}/peaks` });
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-peaks-per-second']).toBe('100');
    const bytes = response.rawPayload;
    expect(bytes.length).toBe(100);
    expect(bytes[0]).toBe(128);
    expect(bytes[99]).toBe(0);
    expect(await readdir(join(dir, 'projects', url.split('/').pop() as string, 'media'))).toContain(
      `${asset.sha256}.v2.peaks`,
    );
    // The sidecar answers without ffmpeg.
    await rm(bin, { recursive: true, force: true });
    const again = await app.inject({ url: `${url}/assets/${asset.id}/peaks` });
    expect(again.rawPayload.equals(bytes)).toBe(true);
    await rm(probe, { recursive: true, force: true });
  },
);

it.skipIf(process.platform === 'win32')(
  'serves the reduced rate on first decode and cache hits',
  async () => {
    const bin = await stubFfmpeg(
      `node -e 'const b=Buffer.alloc(8000*1002*2);b.writeInt16LE(-32768,b.length-2);process.stdout.write(b)'`,
    );
    const { asset, probe } = await addAudio('long');
    for (let i = 0; i < 2; i++) {
      const response = await app.inject({ url: `${url}/assets/${asset.id}/peaks?v=2` });
      expect(response.headers['x-peaks-per-second']).toBe('50');
      expect(response.rawPayload.length).toBe(50100);
      expect(response.rawPayload.at(-1)).toBe(255);
      await rm(bin, { recursive: true, force: true });
    }
    await rm(probe, { recursive: true, force: true });
  },
);

it.skipIf(process.platform === 'win32')('reports unknown assets and failed decodes', async () => {
  expect((await app.inject({ url: `${url}/assets/ast_missing/peaks` })).statusCode).toBe(404);
  await stubFfmpeg('exit 1');
  const { asset } = await addAudio('bad');
  const response = await app.inject({ url: `${url}/assets/${asset.id}/peaks` });
  expect(response.statusCode).toBe(422);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
it.skipIf(!hasFfmpeg)('decodes a real tone through the tail beyond 1000 seconds', async () => {
  const { computePeaks } = await import('./peaks');
  const file = join(dir, 'tone.wav');
  const made = spawnSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=8000:duration=1002',
    file,
  ]);
  expect(made.status).toBe(0);
  const { values, perSecond } = await computePeaks(file);
  expect(values.length).toBe(1002 * perSecond);
  expect(values.length).toBeLessThanOrEqual(MAX_PEAKS);
  expect(Math.min(...values.slice(1000 * perSecond))).toBeGreaterThan(20);
});
