import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
