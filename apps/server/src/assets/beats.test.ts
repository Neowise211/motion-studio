import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from '../app';
import { analyzeFlux } from './beats';

it('infers a phased 150 BPM grid through a missing hit', () => {
  const flux = Array(400).fill(0);
  for (let i = 10; i < 400; i += 40) if (i !== 170) flux[i] = 1;
  const result = analyzeFlux(flux, 4);
  expect(result.bpm).toBe(150);
  expect(result.onsets).not.toContain(1.7);
  expect(result.beats).toEqual([0.1, 0.5, 0.9, 1.3, 1.7, 2.1, 2.5, 2.9, 3.3, 3.7]);
  expect(analyzeFlux(Array(300).fill(0), 3)).toEqual({ bpm: 0, beats: [], onsets: [] });
});

const installed = ['ffmpeg', 'ffprobe'].every(
  (bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0,
);
it.skipIf(!installed)(
  'decodes a synthetic 120 BPM click track and serves deterministic seconds',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beat-test-'));
    const app = await createApp({ dataDir: dir });
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'Clicks', preset: '16:9' },
      });
      const base = `/api/projects/${created.json().project.id}/assets`;
      expect((await app.inject({ url: `${base}/ast_missing/beats` })).statusCode).toBe(404);
      const wav = spawnSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'aevalsrc=sin(2*PI*880*t)*lt(mod(t\\,0.5)\\,0.01):s=8000:d=4',
          '-f',
          'wav',
          '-',
        ],
        { windowsHide: true },
      ).stdout;
      const upload = await app.inject({
        method: 'POST',
        url: `${base}?name=clicks.wav`,
        headers: { 'content-type': 'audio/wav' },
        payload: wav,
      });
      expect(upload.statusCode).toBe(200);
      const url = `${base}/${upload.json().asset.id}/beats`;
      const response = await app.inject({ url });
      expect(response.statusCode).toBe(200);
      const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
      expect(response.json()).toEqual({ bpm: 120, beats, onsets: beats });
      expect((await app.inject({ url })).json()).toEqual(response.json());
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
