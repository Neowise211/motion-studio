import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ErrorResponseSchema, newId, ProjectResponseSchema } from '@motion-studio/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../app';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let projectId: string;
let baseUrl: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'shotlist-route-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Agency Reel', preset: '16:9' },
  });
  const parsed = ProjectResponseSchema.parse(created.json());
  projectId = parsed.project.id;
  baseUrl = `/api/projects/${projectId}`;
  const videoTrack = parsed.project.tracks.find((track) => track.kind === 'video');
  if (!videoTrack) throw new Error('Expected default video track.');

  const edit = await app.inject({
    method: 'POST',
    url: `${baseUrl}/edits`,
    payload: {
      projectId,
      expectedRevision: 0,
      requestId: newId('req'),
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: 'clip_open',
            trackId: videoTrack.id,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Opening Scene', subtitle: 'Act 1' },
            designDurationInFrames: 90,
            start: 0,
            length: 90,
            in: 0,
            values: {},
            keys: {},
          },
        },
        { op: 'marker.set', id: 'mrk_open', at: 30, label: 'Beat drop' },
      ],
    },
  });
  expect(edit.statusCode).toBe(200);
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

it('serves shotlist as json by default and supports markdown, csv, and edl formats', async () => {
  const jsonDefault = await app.inject({ url: `${baseUrl}/shotlist` });
  expect(jsonDefault.statusCode).toBe(200);
  expect(jsonDefault.headers['content-type']).toContain('application/json');
  expect(jsonDefault.json()).toMatchObject({
    projectId,
    name: 'Agency Reel',
    preset: '16:9',
    clipCount: 1,
    markerCount: 1,
    shots: [
      {
        index: 1,
        clipId: 'clip_open',
        startTimecode: '00:00:00:00',
        endTimecode: '00:00:03:00',
        componentLabel: 'Title',
        textSummary: 'Opening Scene — Act 1',
        markerLabels: ['Beat drop'],
      },
    ],
  });

  const md = await app.inject({ url: `${baseUrl}/shotlist?format=markdown` });
  expect(md.statusCode).toBe(200);
  expect(md.headers['content-type']).toContain('text/markdown');
  expect(md.body).toContain('# Shot List — Agency Reel');
  expect(md.body).toContain('Opening Scene — Act 1');

  const csv = await app.inject({ url: `${baseUrl}/shotlist?format=csv` });
  expect(csv.statusCode).toBe(200);
  expect(csv.headers['content-type']).toContain('text/csv');
  expect(csv.body).toContain('Index,Clip ID,Track,Kind,Start Frame');
  expect(csv.body).toContain('clip_open');

  const edl = await app.inject({ url: `${baseUrl}/shotlist?format=edl` });
  expect(edl.statusCode).toBe(200);
  expect(edl.headers['content-type']).toContain('text/plain');
  expect(edl.body).toContain('TITLE: Agency Reel');
  expect(edl.body).toContain('001  AX       V     C        00:00:00:00 00:00:03:00 00:00:00:00 00:00:03:00');

  // Confirm strictly read-only: revision did not advance.
  const after = ProjectResponseSchema.parse((await app.inject({ url: baseUrl })).json());
  expect(after.project.revision).toBe(1);
});

it('rejects unknown formats and missing projects with standard error responses', async () => {
  const badFormat = await app.inject({ url: `${baseUrl}/shotlist?format=xml` });
  expect(badFormat.statusCode).toBe(400);
  expect(ErrorResponseSchema.parse(badFormat.json()).error.code).toBe('INVALID_INPUT');

  const missing = await app.inject({ url: '/api/projects/prj_missing/shotlist' });
  expect(missing.statusCode).toBe(404);
  expect(ErrorResponseSchema.parse(missing.json()).error.code).toBe('NOT_FOUND');
});
