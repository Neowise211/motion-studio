import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  newId,
  PortableProjectBundleSchema,
  ProjectResponseSchema,
  ProjectSchema,
  serializeProjectBundle,
} from '@motion-studio/core';
import { compileDefinition } from '@motion-studio/sandbox';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../app';
import { MAX_BUNDLE_BYTES, safeBundleFilename } from './projectIoRoutes';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let projectId: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'project-io-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Launch Reel!!', preset: '16:9' },
  });
  projectId = ProjectResponseSchema.parse(created.json()).project.id;
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

it('builds safe attachment filenames', () => {
  expect(safeBundleFilename('Launch Reel!!')).toBe('launch-reel.motion.json');
  expect(safeBundleFilename('///')).toBe('project.motion.json');
});

it('exports a validated portable bundle with attachment headers and 404 for unknown project', async () => {
  const missingRes = await app.inject({ method: 'GET', url: `/api/projects/${newId('prj')}/bundle` });
  expect(missingRes.statusCode).toBe(404);

  const res = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/bundle` });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-disposition']).toBe('attachment; filename="launch-reel.motion.json"');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  const bundle = PortableProjectBundleSchema.parse(res.json());
  expect(bundle.project.id).toBe(projectId);
  expect(bundle.project.name).toBe('Launch Reel!!');
});

it('round-trips a project bundle with generated components, transitions, markers and locked tracks', async () => {
  const initial = ProjectResponseSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/projects/${projectId}` })).json(),
  ).project;
  const videoTrack = initial.tracks[0]!;
  const captionTrack = initial.tracks[3]!;
  const compId = newId('cmp');
  const clipA = newId('clip');
  const clipB = newId('clip');
  const capId = newId('clip');
  const trnId = newId('trn');
  const mrkId = newId('mrk');

  const editRes = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/edits`,
    payload: {
      projectId,
      expectedRevision: 0,
      requestId: newId('req'),
      commands: [
        {
          op: 'motion.define',
          id: compId,
          name: 'Card',
          source: 'export default ({ frame }: { frame: number }) => <div>{frame}</div>;',
          fields: {},
        },
        {
          op: 'clip.add',
          clip: {
            id: clipA,
            trackId: videoTrack.id,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Intro', subtitle: '', color: '#96a5ff', background: '#101114', align: 'center' },
            designDurationInFrames: 60,
            start: 0,
            length: 60,
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: clipB,
            trackId: videoTrack.id,
            kind: 'motion',
            component: { type: 'generated', id: compId },
            props: {},
            designDurationInFrames: 60,
            start: 45,
            length: 60,
          },
        },
        {
          op: 'transition.set',
          transition: { id: trnId, left: clipA, right: clipB, frames: 15, kind: 'fade' },
        },
        {
          op: 'clip.add',
          clip: {
            id: capId,
            trackId: captionTrack.id,
            kind: 'caption',
            text: 'Hello captions',
            start: 0,
            length: 30,
          },
        },
        { op: 'marker.set', id: mrkId, at: 45, label: 'Cut' },
        { op: 'track.update', id: captionTrack.id, locked: true },
      ],
    },
  });
  expect(editRes.statusCode).toBe(200);

  const exportRes = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/bundle` });
  expect(exportRes.statusCode).toBe(200);
  const exported = PortableProjectBundleSchema.parse(exportRes.json());

  const importRes = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle?name=Imported+Reel',
    payload: exported,
  });
  expect(importRes.statusCode).toBe(201);
  const body = importRes.json() as { project: unknown; warnings: string[]; missingAssets: string[] };
  const imported = ProjectSchema.parse(body.project);
  expect(body.warnings).toEqual([]);
  expect(body.missingAssets).toEqual([]);
  expect(imported.id).not.toBe(projectId);
  expect(imported.name).toBe('Imported Reel');
  expect(Object.keys(imported.components)).toHaveLength(1);
  expect(Object.keys(imported.clips)).toHaveLength(3);
  expect(Object.keys(imported.transitions)).toHaveLength(1);
  expect(Object.keys(imported.markers)).toHaveLength(1);
  expect(imported.tracks.find((t) => t.kind === 'caption')?.locked).toBe(true);

  const persisted = ProjectResponseSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/projects/${imported.id}` })).json(),
  ).project;
  expect(persisted).toEqual(imported);
});

it('R3: replaces tampered component.compiled by recompiling source via compileDefinition', async () => {
  const created = ProjectResponseSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/projects/${projectId}` })).json(),
  ).project;
  const compId = newId('cmp');
  const source = 'export default () => <div>Safe</div>;';
  const expectedCompiled = compileDefinition(source);
  expect(expectedCompiled.ok).toBe(true);
  const tamperedMarker = 'TAMPERED_INJECTED_PAYLOAD';
  created.components[compId] = {
    id: compId,
    name: 'SafeComp',
    source,
    compiled: `globalThis.${tamperedMarker} = true; export default () => null;`,
    fields: {},
  };

  const bundle = serializeProjectBundle(created);
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle',
    payload: bundle,
  });
  expect(res.statusCode).toBe(201);
  const { project: importedRaw, warnings } = res.json() as { project: unknown; warnings: string[] };
  const imported = ProjectSchema.parse(importedRaw);
  const [comp] = Object.values(imported.components);
  expect(comp).toBeDefined();
  expect(comp!.compiled).not.toContain(tamperedMarker);
  expect(comp!.compiled).toBe(expectedCompiled.ok ? expectedCompiled.value.compiled : '');
  expect(warnings.some((w) => w.includes('recompiled'))).toBe(true);
});

it('R3: rejects disallowed component.source with 422 and creates no orphan project', async () => {
  const created = ProjectResponseSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/projects/${projectId}` })).json(),
  ).project;
  const beforeList = (
    (await app.inject({ method: 'GET', url: '/api/projects' })).json() as { projects: unknown[] }
  ).projects.length;
  const compId = newId('cmp');
  created.components[compId] = {
    id: compId,
    name: 'EvilComp',
    source: "import fs from 'node:fs'; export default () => <div>{fs.name}</div>;",
    compiled: 'export default () => null;',
    fields: {},
  };

  const res = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle',
    payload: serializeProjectBundle(created),
  });
  expect(res.statusCode).toBe(422);
  expect(res.json().error.code).toBe('COMPILE_ERROR');

  const afterList = (
    (await app.inject({ method: 'GET', url: '/api/projects' })).json() as { projects: unknown[] }
  ).projects.length;
  expect(afterList).toBe(beforeList);
});

it('rejects oversized bundles and invalid schemas', async () => {
  const bad = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle',
    payload: { format: 'nope', version: 1 },
  });
  expect(bad.statusCode).toBe(400);

  const oversized = JSON.stringify({
    format: 'motion-studio-project',
    version: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    padding: 'x'.repeat(MAX_BUNDLE_BYTES + 1024),
  });
  const tooLarge = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle',
    headers: { 'content-type': 'application/json' },
    payload: oversized,
  });
  expect(tooLarge.statusCode).toBe(413);
});

it('drops dangling media references on import and returns missingAssets warnings', async () => {
  const created = ProjectResponseSchema.parse(
    (await app.inject({ method: 'GET', url: `/api/projects/${projectId}` })).json(),
  ).project;
  const missingAssetId = newId('ast');
  const clipId = newId('clip');
  created.clips[clipId] = {
    id: clipId,
    trackId: created.tracks[0]!.id,
    kind: 'video',
    assetId: missingAssetId,
    start: 0,
    length: 30,
    in: 0,
    values: {},
    keys: {},
  };

  const res = await app.inject({
    method: 'POST',
    url: '/api/projects/import-bundle',
    payload: serializeProjectBundle(created),
  });
  expect(res.statusCode).toBe(201);
  const body = res.json() as { project: unknown; warnings: string[]; missingAssets: string[] };
  const imported = ProjectSchema.parse(body.project);
  expect(body.missingAssets).toEqual([missingAssetId]);
  expect(body.warnings.length).toBeGreaterThan(0);
  expect(Object.keys(imported.clips)).toHaveLength(0);
});
