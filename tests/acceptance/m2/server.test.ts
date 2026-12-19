// M2 locked acceptance: the server is the single writer; projects persist and reopen; edits are revision-checked.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project } from '@motion-studio/core';
import { createApp } from '@motion-studio/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rid } from '../helpers';

// A 1x1 transparent PNG, built at runtime (no binary fixtures in git).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const HOST = { host: '127.0.0.1:4317' };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ms-m2-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function newProject(app: Awaited<ReturnType<typeof createApp>>, preset: '9:16' | '16:9' = '9:16') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: HOST,
    payload: { name: 'Server test', preset },
  });
  expect(res.statusCode).toBe(200);
  return res.json().project as Project;
}

describe('M2 server', () => {
  it('creates, edits and reopens a project from disk', async () => {
    const app = await createApp({ dataDir: dir });
    const p = await newProject(app, '9:16');
    expect([p.width, p.height]).toEqual([1080, 1920]);
    const overlay = p.tracks.find((t) => t.kind === 'overlay')?.id as string;

    const edit = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/edits`,
      headers: HOST,
      payload: {
        projectId: p.id,
        expectedRevision: p.revision,
        requestId: rid(),
        commands: [
          {
            op: 'clip.add',
            clip: {
              id: 'clip_title1',
              kind: 'motion',
              trackId: overlay,
              start: 0,
              length: 90,
              component: { type: 'builtin', id: 'title' },
              props: { text: 'Persisted' },
              designDurationInFrames: 90,
            },
          },
        ],
      },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().revision).toBe(p.revision + 1);
    await app.close();

    const reopened = await createApp({ dataDir: dir });
    const got = await reopened.inject({ method: 'GET', url: `/api/projects/${p.id}`, headers: HOST });
    expect(got.statusCode).toBe(200);
    const body = got.json();
    expect(body.project.revision).toBe(p.revision + 1);
    expect(body.project.clips.clip_title1.props.text).toBe('Persisted');
    expect(body.canUndo).toBe(true);
    const list = await reopened.inject({ method: 'GET', url: '/api/projects', headers: HOST });
    expect(JSON.stringify(list.json())).toContain(p.id);
    await reopened.close();
  });

  it('rejects a stale edit with 409 STALE_REVISION and an invalid one with 422', async () => {
    const app = await createApp({ dataDir: dir });
    const p = await newProject(app);
    const rename = (expectedRevision: number, name: string) =>
      app.inject({
        method: 'POST',
        url: `/api/projects/${p.id}/edits`,
        headers: HOST,
        payload: {
          projectId: p.id,
          expectedRevision,
          requestId: rid(),
          commands: [{ op: 'project.rename', name }],
        },
      });
    expect((await rename(p.revision, 'First')).statusCode).toBe(200);
    const stale = await rename(p.revision, 'Second');
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('STALE_REVISION');
    expect(stale.json().error.message).toMatch(/revision/);

    const bad = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/edits`,
      headers: HOST,
      payload: {
        projectId: p.id,
        expectedRevision: p.revision + 1,
        requestId: rid(),
        commands: [{ op: 'clip.remove', id: 'clip_nope' }],
      },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('NOT_FOUND');
    await app.close();
  });

  it('undoes and redoes through the API', async () => {
    const app = await createApp({ dataDir: dir });
    const p = await newProject(app);
    await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/edits`,
      headers: HOST,
      payload: {
        projectId: p.id,
        expectedRevision: 0,
        requestId: rid(),
        commands: [{ op: 'project.rename', name: 'Changed' }],
      },
    });
    const u = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/undo`,
      headers: HOST,
      payload: { expectedRevision: 1, requestId: rid() },
    });
    expect(u.statusCode).toBe(200);
    const afterUndo = (
      await app.inject({ method: 'GET', url: `/api/projects/${p.id}`, headers: HOST })
    ).json();
    expect(afterUndo.project.name).toBe('Server test');
    expect(afterUndo.project.revision).toBe(2);
    expect(afterUndo.canRedo).toBe(true);
    const r = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/redo`,
      headers: HOST,
      payload: { expectedRevision: 2, requestId: rid() },
    });
    expect(r.statusCode).toBe(200);
    const afterRedo = (
      await app.inject({ method: 'GET', url: `/api/projects/${p.id}`, headers: HOST })
    ).json();
    expect(afterRedo.project.name).toBe('Changed');
    await app.close();
  });

  it('imports an image asset by content and serves its bytes', async () => {
    const app = await createApp({ dataDir: dir });
    const p = await newProject(app);
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/assets?name=dot.png`,
      headers: { ...HOST, 'content-type': 'image/png' },
      payload: PNG,
    });
    expect(res.statusCode).toBe(200);
    const { asset, revision } = res.json();
    expect(asset).toMatchObject({ kind: 'image', mime: 'image/png', length: null });
    expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(revision).toBe(p.revision + 1);
    const bytes = await app.inject({
      method: 'GET',
      url: `/api/projects/${p.id}/assets/${asset.id}`,
      headers: HOST,
    });
    expect(bytes.statusCode).toBe(200);
    expect(bytes.rawPayload.equals(PNG)).toBe(true);
    await app.close();
  });

  it('refuses foreign Host headers and cross-origin writes', async () => {
    const app = await createApp({ dataDir: dir });
    const evilHost = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { host: 'evil.example' },
    });
    expect(evilHost.statusCode).toBe(403);
    const evilOrigin = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...HOST, origin: 'https://evil.example' },
      payload: { name: 'x', preset: '16:9' },
    });
    expect(evilOrigin.statusCode).toBe(403);
    await app.close();
  });
});
