import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ErrorResponseSchema, newId, ProjectResponseSchema } from '@motion-studio/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../app';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let projectId: string;
let overlayTrackId: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'analytics-route-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Analytics Test', preset: '16:9' },
  });
  const parsed = ProjectResponseSchema.parse(created.json());
  projectId = parsed.project.id;
  overlayTrackId = parsed.project.tracks.find((t) => t.kind === 'overlay')?.id ?? '';
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

it('returns empty analytics for a blank project without mutating revision', async () => {
  const res = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}/analytics`,
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({
    durationFrames: 0,
    durationSec: 0,
    trackCount: 4,
    clipCount: 0,
    transitionCount: 0,
    markerCount: 0,
    assetCount: 0,
    generatedComponentCount: 0,
    shotCount: 0,
    avgShotSec: 0,
    minShotSec: 0,
    maxShotSec: 0,
    buckets: {
      fastUnder1_5s: 0,
      energetic1_5to3_5s: 0,
      steady3_5to6s: 0,
      slowOver6s: 0,
    },
    pacingLabel: 'empty',
    keyedClipCount: 0,
    totalKeyframeCount: 0,
    motionCoverageRatio: 0,
    audioCoverageRatio: 0,
    templates: [],
  });
  const projectRes = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
  expect(ProjectResponseSchema.parse(projectRes.json()).project.revision).toBe(0);
});

it('reflects committed edits in analytics output', async () => {
  const edit = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/edits`,
    headers: { origin: 'http://localhost:5173' },
    payload: {
      projectId,
      expectedRevision: 0,
      requestId: newId('req'),
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: 'clip_intro',
            kind: 'motion',
            trackId: overlayTrackId,
            start: 0,
            length: 90,
            in: 0,
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Hello' },
            designDurationInFrames: 90,
            values: {},
            keys: {
              opacity: [
                { at: 0, value: 0, ease: 'linear' },
                { at: 15, value: 1, ease: 'easeOut' },
              ],
            },
          },
        },
        {
          op: 'marker.set',
          id: 'mrk_start',
          at: 0,
          label: 'Opening',
        },
      ],
    },
  });
  expect(edit.statusCode).toBe(200);

  const res = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}/analytics`,
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({
    durationFrames: 90,
    durationSec: 3,
    clipCount: 1,
    markerCount: 1,
    shotCount: 1,
    avgShotSec: 3,
    pacingLabel: 'energetic',
    keyedClipCount: 1,
    totalKeyframeCount: 2,
    motionCoverageRatio: 1,
    audioCoverageRatio: 0,
    templates: [{ componentId: 'title', count: 1 }],
  });
});

it('returns 404 NOT_FOUND for missing or malformed project ids', async () => {
  for (const url of ['/api/projects/prj_missing/analytics', '/api/projects/bad-id/analytics']) {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(404);
    expect(ErrorResponseSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
  }
});
