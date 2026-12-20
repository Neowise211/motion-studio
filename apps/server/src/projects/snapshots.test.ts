import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, ErrorResponseSchema, newId, ProjectResponseSchema } from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import {
  diffProjectSummary,
  MAX_SNAPSHOTS_PER_PROJECT,
  SnapshotIdSchema,
  SnapshotRecordSchema,
  SnapshotSummarySchema,
} from './snapshots';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let projectId: string;
let overlayTrackId: string;
let url: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'snapshots-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Demo', preset: '16:9' },
  });
  const project = ProjectResponseSchema.parse(created.json()).project;
  projectId = project.id;
  overlayTrackId = project.tracks[1]?.id ?? '';
  url = `/api/projects/${projectId}`;
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

async function addTitleClip(expectedRevision: number, start: number, length: number) {
  const res = await app.inject({
    method: 'POST',
    url: `${url}/edits`,
    payload: {
      projectId,
      expectedRevision,
      requestId: newId('req'),
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            kind: 'motion',
            trackId: overlayTrackId,
            start,
            length,
            designDurationInFrames: length,
            component: { type: 'builtin', id: 'title' },
            props: {},
          },
        },
      ],
    },
  });
  expect(res.statusCode).toBe(200);
  return res.json().revision as number;
}

describe('diffProjectSummary', () => {
  it('counts added and removed clips, tracks, duration delta, and revision delta', () => {
    const base = createProject({ name: 'Base', preset: '16:9' });
    const sharedClipId = newId('clip');
    const removedClipId = newId('clip');
    const addedClipId = newId('clip');
    const extraTrackId = newId('trk');
    const removedTrackId = base.tracks[3]?.id ?? '';

    const sharedClip = {
      id: sharedClipId,
      kind: 'motion' as const,
      trackId: base.tracks[1]?.id ?? '',
      start: 0,
      length: 90,
      designDurationInFrames: 90,
      in: 0,
      values: {},
      keys: {},
      component: { type: 'builtin' as const, id: 'title' as const },
      props: {},
    };

    const snapshot = {
      ...base,
      revision: 2,
      clips: {
        [sharedClipId]: sharedClip,
        [removedClipId]: {
          id: removedClipId,
          kind: 'motion' as const,
          trackId: base.tracks[1]?.id ?? '',
          start: 90,
          length: 60,
          designDurationInFrames: 60,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'builtin' as const, id: 'title' as const },
          props: {},
        },
      },
    };

    const current = {
      ...base,
      revision: 5,
      tracks: [
        ...base.tracks.filter((track) => track.id !== removedTrackId),
        {
          id: extraTrackId,
          kind: 'overlay' as const,
          name: 'FX',
          locked: false,
          muted: false,
          hidden: false,
        },
      ],
      clips: {
        [sharedClipId]: sharedClip,
        [addedClipId]: {
          id: addedClipId,
          kind: 'motion' as const,
          trackId: extraTrackId,
          start: 0,
          length: 210,
          designDurationInFrames: 210,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'builtin' as const, id: 'endCard' as const },
          props: {},
        },
      },
    };

    expect(diffProjectSummary(current, snapshot)).toEqual({
      addedClips: 1,
      removedClips: 1,
      addedTracks: 1,
      removedTracks: 1,
      clipDelta: 0,
      trackDelta: 0,
      durationDeltaFrames: 60,
      currentDurationFrames: 210,
      snapshotDurationFrames: 150,
      revisionDelta: 3,
    });
  });
});

describe('snapshot routes', () => {
  it('lists empty snapshots initially and stays strictly non-mutating', async () => {
    const list = await app.inject({ url: `${url}/snapshots` });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ snapshots: [] });

    const created = await app.inject({
      method: 'POST',
      url: `${url}/snapshots`,
      payload: { name: '  Rough Cut  ' },
    });
    expect(created.statusCode).toBe(201);
    const snap = SnapshotSummarySchema.parse(created.json().snapshot);
    expect(snap.name).toBe('Rough Cut');
    expect(snap.id.startsWith('snp_')).toBe(true);
    expect(snap.revision).toBe(0);
    expect(snap.clipCount).toBe(0);
    expect(snap.trackCount).toBe(4);
    expect(snap.durationFrames).toBe(1);

    const live = ProjectResponseSchema.parse((await app.inject({ url })).json()).project;
    expect(live.revision).toBe(0);
  });

  it('keeps saved snapshots immutable, sorts newest-first, diffs against current, and deletes cleanly', async () => {
    const firstRes = await app.inject({
      method: 'POST',
      url: `${url}/snapshots`,
      payload: { name: 'Initial' },
    });
    const first = SnapshotSummarySchema.parse(firstRes.json().snapshot);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const rev1 = await addTitleClip(0, 0, 120);
    const secondRes = await app.inject({
      method: 'POST',
      url: `${url}/snapshots`,
      payload: { name: 'After Title' },
    });
    const second = SnapshotSummarySchema.parse(secondRes.json().snapshot);
    expect(second.revision).toBe(rev1);
    expect(second.clipCount).toBe(1);
    expect(second.durationFrames).toBe(120);

    await addTitleClip(rev1, 120, 60);

    const listRes = await app.inject({ url: `${url}/snapshots` });
    expect(listRes.statusCode).toBe(200);
    const listed = listRes.json().snapshots.map((item: unknown) => SnapshotSummarySchema.parse(item));
    expect(listed.map((s: { id: string }) => s.id)).toEqual([second.id, first.id]);

    const detailRes = await app.inject({ url: `${url}/snapshots/${first.id}` });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    const record = SnapshotRecordSchema.parse(detail.snapshot);
    expect(record.project.revision).toBe(0);
    expect(Object.keys(record.project.clips)).toHaveLength(0);
    expect(detail.diff).toEqual({
      addedClips: 2,
      removedClips: 0,
      addedTracks: 0,
      removedTracks: 0,
      clipDelta: 2,
      trackDelta: 0,
      durationDeltaFrames: 179,
      currentDurationFrames: 180,
      snapshotDurationFrames: 1,
      revisionDelta: 2,
    });

    const delRes = await app.inject({ method: 'DELETE', url: `${url}/snapshots/${first.id}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ ok: true, id: first.id });

    expect((await app.inject({ url: `${url}/snapshots/${first.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `${url}/snapshots/${first.id}` })).statusCode).toBe(
      404,
    );
    expect((await app.inject({ url: `${url}/snapshots` })).json().snapshots).toHaveLength(1);
    expect(ProjectResponseSchema.parse((await app.inject({ url })).json()).project.revision).toBe(2);
  });

  it('validates snapshot names and rejects unknown projects', async () => {
    for (const payload of [
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(81) },
      { name: 'ok', extra: 1 },
    ]) {
      const res = await app.inject({ method: 'POST', url: `${url}/snapshots`, payload });
      expect(res.statusCode).toBe(400);
      expect(ErrorResponseSchema.parse(res.json()).error.code).toBe('INVALID_INPUT');
    }
    expect((await app.inject({ url: '/api/projects/prj_missing/snapshots' })).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/projects/prj_missing/snapshots',
          payload: { name: 'Missing' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('enforces strict snp_ id validation and blocks path traversal and symlinks', async () => {
    expect(SnapshotIdSchema.safeParse('snp_valid-id-123').success).toBe(true);
    expect(SnapshotIdSchema.safeParse('prj_not-a-snapshot').success).toBe(false);
    expect(SnapshotIdSchema.safeParse('../secret').success).toBe(false);
    expect(SnapshotIdSchema.safeParse('snp_a/b').success).toBe(false);

    for (const badId of ['%2e%2e%2fstate', 'prj_12345', 'snp_missing', 'constructor']) {
      expect((await app.inject({ url: `${url}/snapshots/${badId}` })).statusCode).toBe(404);
      expect((await app.inject({ method: 'DELETE', url: `${url}/snapshots/${badId}` })).statusCode).toBe(404);
    }

    const snapDir = join(dir, 'projects', projectId, 'snapshots');
    await mkdir(snapDir, { recursive: true, mode: 0o700 });
    const outsideFile = join(dir, 'outside.json');
    await writeFile(outsideFile, JSON.stringify({ secret: true }), 'utf8');
    await symlink(outsideFile, join(snapDir, 'snp_symlink-escape.json'));

    // Listing skips symlinks cleanly.
    const listRes = await app.inject({ url: `${url}/snapshots` });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().snapshots).toEqual([]);

    // Direct GET and DELETE refuse symlink escapes.
    expect((await app.inject({ url: `${url}/snapshots/snp_symlink-escape` })).statusCode).toBe(400);
    expect(
      (await app.inject({ method: 'DELETE', url: `${url}/snapshots/snp_symlink-escape` })).statusCode,
    ).toBe(400);

    // Replace snapshots directory itself with a symlink outside project dir.
    const otherProjectId = ProjectResponseSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: '/api/projects',
          payload: { name: 'Other', preset: '9:16' },
        })
      ).json(),
    ).project.id;
    const outsideDir = join(dir, 'outside-dir');
    await mkdir(outsideDir, { recursive: true, mode: 0o700 });
    await symlink(outsideDir, join(dir, 'projects', otherProjectId, 'snapshots'));

    expect((await app.inject({ url: `/api/projects/${otherProjectId}/snapshots` })).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/projects/${otherProjectId}/snapshots`,
          payload: { name: 'Blocked' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('caps snapshots at 50 per project and handles corrupted files gracefully when listing', async () => {
    const snapDir = join(dir, 'projects', projectId, 'snapshots');
    await mkdir(snapDir, { recursive: true, mode: 0o700 });
    for (let i = 0; i < MAX_SNAPSHOTS_PER_PROJECT; i++) {
      await writeFile(join(snapDir, `snp_seed-${i}.json`), '{', 'utf8');
    }

    const overflow = await app.inject({
      method: 'POST',
      url: `${url}/snapshots`,
      payload: { name: 'Too Many' },
    });
    expect(overflow.statusCode).toBe(409);
    expect(ErrorResponseSchema.parse(overflow.json()).error.message).toContain('50');

    // Listing skips malformed JSON instead of crashing.
    const listRes = await app.inject({ url: `${url}/snapshots` });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().snapshots).toEqual([]);

    // Confirm nothing was written to disk for the rejected 51st snapshot.
    const files = await readdir(snapDir);
    expect(files).toHaveLength(MAX_SNAPSHOTS_PER_PROJECT);
  });
});
