import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ErrorResponseSchema, newId, ProjectResponseSchema } from '@motion-studio/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;
let projectId: string;
let url: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'server-test-'));
  app = await createApp({ dataDir: dir });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { origin: 'http://localhost:5173' },
    payload: { name: 'Test', preset: '16:9' },
  });
  projectId = ProjectResponseSchema.parse(created.json()).project.id;
  url = `/api/projects/${projectId}`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

it('rejects internal commands, compiled code, mismatched projects and invalid history requests', async () => {
  const batch = {
    projectId,
    expectedRevision: 0,
    requestId: newId('req'),
    commands: [{ op: 'project.rename', name: 'test' }],
  };
  for (const payload of [
    {
      ...batch,
      commands: [
        {
          op: 'asset.register',
          asset: {
            id: newId('ast'),
            name: 'image',
            kind: 'image',
            mime: 'image/png',
            length: null,
            sha256: '0'.repeat(64),
          },
        },
      ],
    },
    {
      ...batch,
      commands: [
        { op: 'motion.define', id: newId('cmp'), name: 'Scene', source: 'x', fields: {}, compiled: 'x' },
      ],
    },
    { ...batch, projectId: newId('prj') },
  ]) {
    const response = await app.inject({ method: 'POST', url: `${url}/edits`, payload });
    expect(response.statusCode).toBe(400);
    expect(ErrorResponseSchema.parse(response.json()).error.code).toBe('INVALID_INPUT');
  }
  expect((await app.inject({ method: 'POST', url: `${url}/undo`, payload: batch })).statusCode).toBe(400);
  expect((await app.inject({ url })).json().project.revision).toBe(0);
});

it('rejects non-loopback origins, malformed hosts and credentials outside MCP', async () => {
  for (const headers of [
    { origin: 'null' },
    { origin: 'http://localhost.example' },
    { host: 'localhost:123@example.org' },
    { authorization: 'Bearer example' },
  ]) {
    const response = await app.inject({ method: 'POST', url, headers });
    expect(response.statusCode).toBe(403);
    ErrorResponseSchema.parse(response.json());
  }
});

it('reports missing ids and malformed bodies with the error schema', async () => {
  for (const response of [
    await app.inject({ url: '/api/projects/prj_missing' }),
    await app.inject({ url: '/api/projects/%2e%2e%2fprivate' }),
    await app.inject({ url: `${url}/assets/constructor` }),
    await app.inject({ url: '/api/nonexistent' }),
  ]) {
    expect(response.statusCode).toBe(404);
    expect(ErrorResponseSchema.parse(response.json()).error.code).toBe('NOT_FOUND');
  }
  const response = await app.inject({
    method: 'POST',
    url: `${url}/edits`,
    headers: { 'content-type': 'application/json' },
    payload: '{',
  });
  expect(response.statusCode).toBe(400);
  ErrorResponseSchema.parse(response.json());
});

it('cleans staged media and reports missing ffprobe without committing', async () => {
  vi.stubEnv('PATH', dir);
  const response = await app.inject({
    method: 'POST',
    url: `${url}/assets?name=sample.wav`,
    headers: { 'content-type': 'audio/wav' },
    payload: Buffer.from('sample'),
  });
  expect(response.statusCode).toBe(422);
  expect(response.json().error.message).toContain('ffprobe');
  expect(await readdir(join(dir, 'projects', projectId, 'media'))).toEqual([]);
  expect((await app.inject({ url })).json().project.revision).toBe(0);
});

it('serializes racing writes, suppresses replay events and streams undo and redo', async () => {
  const base = await app.listen({ host: '127.0.0.1', port: 0 });
  const stream = await fetch(`${base + url}/events`, { signal: AbortSignal.timeout(12_000) });
  const reader = stream.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new Error('Missing SSE body');
  let pending = '';
  async function nextRevision() {
    for (;;) {
      const end = pending.indexOf('\n\n');
      if (end < 0) {
        const chunk = await reader?.read();
        if (chunk?.done) throw new Error('SSE closed early');
        pending += chunk?.value;
        continue;
      }
      const line = pending.slice(0, end);
      pending = pending.slice(end + 2);
      if (line.startsWith('data: ')) return JSON.parse(line.slice(6));
    }
  }
  try {
    const edit = (requestId: string) =>
      app.inject({
        method: 'POST',
        url: `${url}/edits`,
        payload: {
          projectId,
          requestId,
          expectedRevision: 0,
          label: 'Rename',
          commands: [{ op: 'project.rename', name: 'Updated' }],
        },
      });
    const results = await Promise.all([edit(newId('req')), edit(newId('req'))]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const receipt = results.find((r) => r.statusCode === 200)?.json();
    expect((await edit(receipt.requestId)).json()).toEqual(receipt);
    expect(await nextRevision()).toMatchObject({ type: 'revision', projectId, revision: 1 });
    for (const [index, action] of ['undo', 'redo'].entries()) {
      const result = await app.inject({
        method: 'POST',
        url: `${url}/${action}`,
        payload: { expectedRevision: index + 1, requestId: newId('req') },
      });
      expect(result.statusCode).toBe(200);
      expect(await nextRevision()).toMatchObject({ type: 'revision', projectId, revision: index + 2 });
      const body = (await app.inject({ url })).json();
      expect(action === 'undo' ? body.redoLabel : body.undoLabel).toBe('Rename');
    }
  } finally {
    await reader.cancel();
  }
});

it('rejects an oversized declared asset before staging it', async () => {
  const response = await app.inject({
    method: 'POST',
    url: `${url}/assets?name=huge.png`,
    headers: { 'content-type': 'image/png', 'content-length': String(500 * 1024 * 1024 + 1) },
    payload: Buffer.from('x'),
  });
  expect(response.statusCode).toBe(413);
  expect(ErrorResponseSchema.parse(response.json()).error.code).toBe('INVALID_INPUT');
  expect(await readdir(join(dir, 'projects', projectId))).toEqual(['state.json']);
});

it('isolates upload limits and serves bounded, open and suffix byte ranges', async () => {
  const payload = Buffer.alloc(600000, 42);
  payload.write('abcdef');
  const large = await app.inject({
    method: 'POST',
    url: `${url}/edits`,
    headers: { 'content-type': 'application/json' },
    payload,
  });
  expect(large.statusCode).toBe(413);
  const uploaded = await app.inject({
    method: 'POST',
    url: `${url}/assets?name=pic.png`,
    headers: { 'content-type': 'image/png', 'transfer-encoding': 'chunked' },
    payload: Readable.from([payload.subarray(0, 300000), payload.subarray(300000)]),
  });
  expect(uploaded.statusCode).toBe(200);
  const digest = createHash('sha256').update(payload).digest('hex');
  expect(uploaded.json().asset.sha256).toBe(digest);
  expect(await readdir(join(dir, 'projects', projectId, 'media'))).toEqual([digest]);
  const path = `${url}/assets/${uploaded.json().asset.id}`;
  for (const [range, start, end] of [
    ['1-3', 1, 3],
    ['599998-', 599998, 599999],
    ['-3', 599997, 599999],
  ] as const) {
    const response = await app.inject({ url: path, headers: { range: `bytes=${range}` } });
    expect(response.statusCode).toBe(206);
    expect(response.headers['content-range']).toBe(`bytes ${start}-${end}/600000`);
    expect(response.rawPayload).toEqual(payload.subarray(start, end + 1));
  }
  const bad = await app.inject({ url: path, headers: { range: 'bytes=600000-' } });
  expect(bad.statusCode).toBe(416);
  expect(bad.headers['content-range']).toBe('bytes */600000');
  ErrorResponseSchema.parse(bad.json());
});

it('prepares generated definitions on the server and rejects compilation failures atomically', async () => {
  const id = newId('cmp');
  const define = (source: string) =>
    app.inject({
      method: 'POST',
      url: `${url}/edits`,
      payload: {
        projectId,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: [
          { op: 'project.rename', name: 'Prepared' },
          { op: 'motion.define', id, name: 'Scene', fields: {}, source },
        ],
      },
    });
  const bad = await define('export default function (');
  expect(bad.statusCode).toBe(422);
  expect(ErrorResponseSchema.parse(bad.json()).error).toMatchObject({
    code: 'COMPILE_ERROR',
    commandIndex: 1,
  });
  expect((await app.inject({ url })).json().project).toMatchObject({
    name: 'Test',
    revision: 0,
    components: {},
  });
  const good = await define('export default function Scene() { return <div>Hello</div>; }');
  expect(good.statusCode).toBe(200);
  const saved = ProjectResponseSchema.parse((await app.inject({ url })).json());
  expect(saved.project.components[id]?.compiled.length).toBeGreaterThan(0);
});

it('returns NOT_FOUND when registered media disappears from disk', async () => {
  const uploaded = await app.inject({
    method: 'POST',
    url: `${url}/assets?name=pic.png`,
    headers: { 'content-type': 'image/png' },
    payload: Buffer.from('image bytes'),
  });
  expect(uploaded.statusCode).toBe(200);
  const { asset } = uploaded.json();
  await rm(join(dir, 'projects', projectId, 'media', asset.sha256));
  const response = await app.inject({ url: `${url}/assets/${asset.id}` });
  expect(response.statusCode).toBe(404);
  expect(ErrorResponseSchema.parse(response.json()).error.code).toBe('NOT_FOUND');
});

it('sends a comment every 15 seconds and clears the heartbeat on disconnect', async () => {
  const base = await app.listen({ host: '127.0.0.1', port: 0 });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const response = await fetch(`${base}${url}/events`, { signal: AbortSignal.timeout(12_000) });
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!reader) throw new Error('Missing SSE stream');
    expect((await reader.read()).value).toBe(': connected\n\n');
    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(15_000);
      expect((await reader.read()).value).toBe(': ping\n\n');
    }
    expect(vi.getTimerCount()).toBe(1);
    await reader.cancel();
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(0), { timeout: 5000 });
  } finally {
    vi.useRealTimers();
  }
});
