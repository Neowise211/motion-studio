import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from './engine';

let app: Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let url: string;
let revision: number;
const headers = { host: '127.0.0.1' };
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'render-'));
  app = await createApp({ dataDir });
  const { project } = (
    await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers,
      payload: { preset: '9:16', name: 'Render' },
    })
  ).json();
  url = `/api/projects/${project.id}`;
  revision = project.revision;
});
afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});
function post(path: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', headers, url: url + path, payload });
}

it('rejects stale revisions, invalid scales and frames beyond the end before launching Chrome', async () => {
  expect(
    (await post('/exports', { expectedRevision: revision + 1, requestId: 'req_old', format: 'mp4' })).json()
      .error.code,
  ).toBe('STALE_REVISION');
  expect((await post('/frame', { frame: 0, scale: 100 })).statusCode).toBe(400);
  expect((await post('/frame', { frame: 1 })).statusCode).toBe(422);
});

it('serializes jobs, deduplicates retries and removes a failed partial output', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let dir = '';
  vi.spyOn(RenderEngine.prototype, 'video').mockImplementation(async (_project, _assets, file, progress) => {
    dir = dirname(file);
    await writeFile(file, 'partial');
    progress(0.5, false);
    await gate;
    throw Error('private renderer details');
  });
  const payload = { expectedRevision: revision, requestId: 'req_export', format: 'mp4' };
  const { jobId } = (await post('/exports', payload)).json();
  const status = async () => (await app.inject({ headers, url: `${url}/exports/${jobId}` })).json();
  try {
    await vi.waitFor(async () => expect((await status()).progress).toBe(0.5), { timeout: 5000 });
    expect((await post('/exports', payload)).json()).toEqual({ jobId });
    expect((await post('/exports', { ...payload, requestId: 'req_other' })).statusCode).toBe(409);
    expect((await app.inject({ headers, url: `/api/projects/prj_other/exports/${jobId}` })).statusCode).toBe(
      404,
    );
  } finally {
    release();
  }
  await vi.waitFor(async () => expect((await status()).phase).toBe('error'), { timeout: 5000 });
  expect((await status()).error).not.toContain('private');
  expect(await readdir(dir)).toEqual([]);
});

it('streams only the requested asset bytes and expires the URL after rendering', async () => {
  await app.listen({ host: '127.0.0.1', port: 0 });
  const uploaded = await app.inject({
    method: 'POST',
    headers: { ...headers, 'content-type': 'image/png' },
    url: `${url}/assets?name=test.png`,
    payload: Buffer.from('abcdef'),
  });
  let assetUrl = '';
  vi.spyOn(RenderEngine.prototype, 'still').mockImplementation(async (_project, assets) => {
    assetUrl = assets[uploaded.json().asset.id] ?? '';
    const res = await fetch(assetUrl, { headers: { range: 'bytes=2-4' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-4/6');
    return Buffer.from(await res.arrayBuffer());
  });
  expect((await post('/frame', { frame: 0 })).body).toBe('cde');
  expect((await fetch(assetUrl)).status).toBe(404);
});

it('returns the sandbox scene diagnostic for a failed frame render', async () => {
  vi.spyOn(RenderEngine.prototype, 'still').mockRejectedValue(
    new Error('Generated clip clip_1 at frame 0 failed. Scene failed in the sandbox.'),
  );
  const response = await post('/frame', { frame: 0 });
  expect(response.statusCode).toBe(422);
  expect(response.json()).toEqual({
    error: { code: 'INVALID_INPUT', message: 'Scene failed in the sandbox.' },
  });
});

it('keeps a failed export failed when the renderer reports progress after rejecting', async () => {
  let late!: (value: number, encoding: boolean) => void;
  vi.spyOn(RenderEngine.prototype, 'video').mockImplementation(async (_project, _assets, _file, progress) => {
    late = progress;
    progress(0.5, false);
    throw new Error('Generated clip clip_A-1 at frame 33 failed. boom at 33');
  });
  const { jobId } = (
    await post('/exports', { expectedRevision: revision, requestId: 'req_late', format: 'mp4' })
  ).json();
  const status = async () => (await app.inject({ headers, url: `${url}/exports/${jobId}` })).json();
  await vi.waitFor(async () => expect((await status()).phase).toBe('error'), { timeout: 5000 });
  // Remotion's parallel workers can still call onProgress after renderMedia rejected.
  late(0.56, false);
  late(0.9, true);
  expect(await status()).toMatchObject({ phase: 'error', progress: 0.5, error: 'boom at 33' });
});

it('preserves the full multiline scene diagnostic in frame and export errors', async () => {
  const message = 'Asset lookup failed. Missing data\nChoose an asset';
  const failure = new Error(`Generated clip clip_A-1 at frame 0 failed. ${message}`);
  vi.spyOn(RenderEngine.prototype, 'still').mockRejectedValue(failure);
  vi.spyOn(RenderEngine.prototype, 'video').mockRejectedValue(failure);

  const response = await post('/frame', { frame: 0 });
  expect(response.statusCode).toBe(422);
  expect(response.json()).toEqual({ error: { code: 'INVALID_INPUT', message } });

  const { jobId } = (
    await post('/exports', { expectedRevision: revision, requestId: 'req_export', format: 'mp4' })
  ).json();
  await vi.waitFor(
    async () => {
      const status = await app.inject({ headers, url: `${url}/exports/${jobId}` });
      expect(status.json()).toMatchObject({ phase: 'error', error: message });
    },
    { timeout: 5000 },
  );
});

it.each(['invalid at frame 0', 'clip_1 at frame unknown'])(
  'keeps unrelated renderer errors generic for %s',
  async (context) => {
    vi.spyOn(RenderEngine.prototype, 'still').mockRejectedValue(
      new Error(`Generated clip ${context} failed. Private renderer details`),
    );
    const response = await post('/frame', { frame: 0 });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: 'INTERNAL', message: 'Server operation failed.' } });
  },
);

it('renders a pending candidate without applying it and rejects a discarded proposal', async () => {
  const result = await post('/proposals', {
    projectId: url.split('/').at(-1),
    expectedRevision: revision,
    requestId: 'req_propose',
    commands: [{ op: 'project.rename', name: 'Candidate' }],
    rationale: 'Preview a new name',
  });
  const proposalId = result.json().proposal.id;
  const still = vi
    .spyOn(RenderEngine.prototype, 'still')
    .mockImplementation(async (project) => Buffer.from(project.name));
  expect((await post('/frame', { frame: 0, proposalId })).body).toBe('Candidate');
  expect((await post('/frame', { frame: 0 })).body).toBe('Render');
  await post(`/proposals/${proposalId}/reject`, {});
  expect((await post('/frame', { frame: 0, proposalId })).statusCode).toBe(409);
  expect(still).toHaveBeenCalledTimes(2);
});
