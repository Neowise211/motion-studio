// M7 locked acceptance: export produces an MP4 matching the project, and frame_preview returns a PNG.
// Rendering downloads Chrome Headless Shell and takes minutes, so these run only with MOTION_RENDER_TESTS=1
// (locally, with evidence attached to the PR), not in CI.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '@motion-studio/server';
import { describe, expect, it } from 'vitest';
import { rid } from '../helpers';

const enabled = process.env.MOTION_RENDER_TESTS === '1';
const headers = { host: '127.0.0.1:4317' };

describe.skipIf(!enabled)('M7 export', () => {
  it('renders an MP4 whose frame count matches the timeline, with progress to done', {
    timeout: 300_000,
  }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-m7-'));
    const app = await createApp({ dataDir: dir });
    const p = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers,
        payload: { name: 'Export', preset: '16:9' },
      })
    ).json().project;
    const overlay = p.tracks.find((t: { kind: string }) => t.kind === 'overlay').id;
    await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/edits`,
      headers,
      payload: {
        projectId: p.id,
        expectedRevision: p.revision,
        requestId: rid(),
        commands: [
          {
            op: 'clip.add',
            clip: {
              id: 'clip_t1',
              kind: 'motion',
              trackId: overlay,
              start: 0,
              length: 45,
              component: { type: 'builtin', id: 'title' },
              props: { text: 'Export' },
              designDurationInFrames: 45,
            },
          },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_t2',
              kind: 'motion',
              trackId: overlay,
              start: 45,
              length: 45,
              component: { type: 'builtin', id: 'endCard' },
              props: {},
              designDurationInFrames: 45,
            },
          },
        ],
      },
    });
    const started = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/exports`,
      headers,
      payload: { expectedRevision: p.revision + 1, requestId: rid(), format: 'mp4' },
    });
    expect(started.statusCode).toBe(200);
    const jobId = started.json().jobId;
    let status: { phase: string; progress: number; outputPath?: string } = { phase: 'queued', progress: 0 };
    for (let i = 0; i < 600 && !['done', 'error'].includes(status.phase); i++) {
      await new Promise((r) => setTimeout(r, 500));
      status = (
        await app.inject({ method: 'GET', url: `/api/projects/${p.id}/exports/${jobId}`, headers })
      ).json();
    }
    expect(status.phase).toBe('done');
    expect(status.progress).toBe(1);
    expect(status.outputPath && existsSync(status.outputPath)).toBe(true);
    const frames = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-count_frames',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=nb_read_frames,width,height',
        '-of',
        'csv=p=0',
        status.outputPath as string,
      ],
      { encoding: 'utf8' },
    ).trim();
    expect(frames).toBe('1920,1080,90');
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('frame preview returns a PNG of the requested frame', { timeout: 120_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-m7f-'));
    const app = await createApp({ dataDir: dir });
    const p = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers,
        payload: { name: 'Still', preset: '9:16' },
      })
    ).json().project;
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/frame`,
      headers,
      payload: { frame: 0, scale: 0.25 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.rawPayload.subarray(1, 4).toString()).toBe('PNG');
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
