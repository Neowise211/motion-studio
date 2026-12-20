import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@motion-studio/core';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';

// A real 1x1 PNG.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const KEY = 'sk-test-secret-key';
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let dir = '';
let fake: Server | undefined;
const token = newId('req');
const currentApp = () => {
  if (!app) throw new Error('app missing');
  return app;
};

type Call = { path: string; auth?: string; body: Record<string, unknown> };
type Hold = { onStart: () => void; release: Promise<void> };
async function setup(extra: { hold?: Hold; jpeg?: Buffer } = {}) {
  const calls: Call[] = [];
  fake = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ path: req.url ?? '', auth: req.headers.authorization, body });
      const json = (status: number, value: unknown) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(value));
      };
      const finish = () => {
        if (req.url === '/v1/models')
          return json(200, {
            data: [
              { id: 'gpt-4o' },
              { id: 'gpt-image-1' },
              { id: 'text-embedding-3-small' },
              { id: 'flux-dev' },
              { id: 'dall-e-3' },
              { id: 'sd-xl' },
              { id: 'grok-imagine' },
              { id: `flux-${KEY}` },
            ],
          });
        if (req.url === '/files/a.png') {
          res.setHeader('content-type', 'image/png');
          return res.end(png);
        }
        if (req.url === '/v1/images/generations') {
          const prompt = String(body.prompt);
          if (prompt.startsWith('status-'))
            return json(Number(prompt.slice(7)), { error: { message: 'nope' } });
          if (prompt === 'url')
            return json(200, {
              data: [
                {
                  url: `http://127.0.0.1:${((fake as Server).address() as { port: number }).port}/files/a.png`,
                },
              ],
            });
          if (prompt === 'huge') {
            const big = Buffer.alloc(26 * 1024 * 1024);
            png.copy(big);
            return json(200, { data: [{ b64_json: big.toString('base64') }] });
          }
          if (prompt === 'jpeg' && extra.jpeg)
            return json(200, { data: [{ b64_json: extra.jpeg.toString('base64') }] });
          if (prompt === 'text')
            return json(200, { data: [{ b64_json: Buffer.from('not an image').toString('base64') }] });
          return json(200, { data: [{ b64_json: png.toString('base64') }] });
        }
        json(404, {});
      };
      if (extra.hold && req.url === '/v1/images/generations') {
        extra.hold.onStart();
        void extra.hold.release.then(finish);
      } else finish();
    });
  });
  await new Promise<void>((resolve) => fake?.listen(0, '127.0.0.1', () => resolve()));
  const port = (fake.address() as { port: number }).port;
  vi.stubEnv('MOTION_OPENAI_BASE_URL', `http://127.0.0.1:${port}/v1`);
  vi.stubEnv('MOTION_OPENAI_API_KEY', KEY);
  dir = await mkdtemp(join(tmpdir(), 'image-gen-test-'));
  app = await createApp({ dataDir: dir, mcpToken: token });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    payload: { name: 'Test', preset: '16:9' },
  });
  return { project: created.json().project, calls };
}
afterEach(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  app = undefined;
  fake?.closeAllConnections();
  await new Promise<void>((resolve) => (fake ? fake.close(() => resolve()) : resolve()));
  fake = undefined;
  await rm(dir, { recursive: true, force: true });
});
const generate = (projectId: string, payload: object) =>
  currentApp().inject({ method: 'POST', url: `/api/projects/${projectId}/images/generate`, payload });
async function tool(name: string, input: object) {
  const response = await currentApp().inject({
    method: 'POST',
    url: '/mcp',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } },
  });
  expect(response.statusCode).toBe(200);
  return response.json().result;
}

it('stores a b64_json image and registers it in one undoable edit', async () => {
  const { project, calls } = await setup();
  const response = await generate(project.id, {
    prompt: 'A red cover',
    size: '1024x1536',
    background: 'transparent',
  });
  expect(response.statusCode, response.body).toBe(200);
  const { asset, revision } = response.json();
  expect(asset).toMatchObject({ kind: 'image', mime: 'image/png', length: null, width: 1, height: 1 });
  expect(asset.name).toBe('a-red-cover.png');
  expect(revision).toBe(project.revision + 1);
  expect(calls[0]?.auth).toBe(`Bearer ${KEY}`);
  expect(calls[0]?.body).toMatchObject({
    prompt: 'A red cover',
    size: '1024x1536',
    background: 'transparent',
    n: 1,
  });
  expect(response.body).not.toContain(KEY);
  const bytes = await readFile(join(dir, 'projects', project.id, 'media', asset.sha256));
  expect(bytes.equals(png)).toBe(true);
  const undo = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${project.id}/undo`,
    payload: { expectedRevision: revision, requestId: newId('req') },
  });
  expect(undo.statusCode, undo.body).toBe(200);
  const after = (await currentApp().inject(`/api/projects/${project.id}`)).json().project;
  expect(after.assets[asset.id]).toBeUndefined();
});

it('downloads a url response and rejects non-image bytes', async () => {
  const { project } = await setup();
  const ok = await generate(project.id, { prompt: 'url' });
  expect(ok.statusCode, ok.body).toBe(200);
  expect(ok.json().asset.mime).toBe('image/png');
  const bad = await generate(project.id, { prompt: 'text' });
  expect(bad.statusCode).toBe(502);
});

it('maps endpoint errors and bad input', async () => {
  const { project } = await setup();
  expect((await generate(project.id, { prompt: 'status-401' })).statusCode).toBe(401);
  expect((await generate(project.id, { prompt: 'status-429' })).statusCode).toBe(429);
  expect((await generate(project.id, { prompt: 'status-400' })).statusCode).toBe(422);
  expect((await generate(project.id, { prompt: 'status-500' })).statusCode).toBe(502);
  expect((await generate(project.id, { prompt: 'x', size: '10x10' })).statusCode).toBe(422);
  expect((await generate('prj_missing', { prompt: 'x' })).statusCode).toBe(404);
  const failed = await generate(project.id, { prompt: 'status-401' });
  expect(failed.body).not.toContain(KEY);
});

it('reports a missing endpoint, an unreachable endpoint, and the concurrency limit', async () => {
  let started = 0;
  let markBothStarted!: () => void;
  const bothStarted = new Promise<void>((resolve) => {
    markBothStarted = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { project } = await setup({
    hold: {
      onStart: () => {
        started += 1;
        if (started === 2) markBothStarted();
      },
      release: gate,
    },
  });
  try {
    const first = generate(project.id, { prompt: 'slow 1' });
    const second = generate(project.id, { prompt: 'slow 2' });
    await bothStarted;
    const third = await generate(project.id, { prompt: 'slow 3' });
    release();
    const codes = [(await first).statusCode, (await second).statusCode, third.statusCode].sort();
    expect(codes).toEqual([200, 200, 429]);
  } finally {
    release();
  }
  vi.stubEnv('MOTION_OPENAI_BASE_URL', 'http://127.0.0.1:9/v1');
  expect((await generate(project.id, { prompt: 'x' })).statusCode).toBe(502);
  vi.stubEnv('MOTION_OPENAI_BASE_URL', '');
  vi.stubEnv('MOTION_OPENAI_API_KEY', '');
  const none = await generate(project.id, { prompt: 'x' });
  expect(none.statusCode).toBe(401);
  expect(none.json().error.message).toContain('No image endpoint configured');
});

it('lists only image models and round-trips imageModel with mode 600 keeping other keys', async () => {
  await setup();
  const models = await currentApp().inject('/api/settings/image-models');
  expect(models.json()).toEqual({
    configured: true,
    models: ['dall-e-3', 'flux-dev', 'gpt-image-1', 'grok-imagine', 'sd-xl'],
  });
  expect(models.body).not.toContain(KEY);
  await writeFile(
    join(dir, 'config.json'),
    JSON.stringify({ other: 'kept', openai: { baseURL: 'x', model: 'm' } }),
    {
      mode: 0o600,
    },
  );
  const put = await currentApp().inject({
    method: 'PUT',
    url: '/api/settings',
    payload: { imageModel: 'flux-dev' },
  });
  expect(put.json()).toEqual({ imageModel: 'flux-dev', endpointConfigured: true });
  const file = JSON.parse(await readFile(join(dir, 'config.json'), 'utf8'));
  expect(file).toMatchObject({ other: 'kept', imageModel: 'flux-dev' });
  expect((await stat(join(dir, 'config.json'))).mode & 0o777).toBe(0o600);
  expect((await currentApp().inject('/api/settings')).json().imageModel).toBe('flux-dev');
  const calls = await currentApp().inject({
    method: 'PUT',
    url: '/api/settings',
    payload: { imageModel: null },
  });
  expect(calls.json().imageModel).toBeNull();
});

it('uses the saved imageModel unless the request names one', async () => {
  const { project, calls } = await setup();
  await currentApp().inject({ method: 'PUT', url: '/api/settings', payload: { imageModel: 'flux-dev' } });
  await generate(project.id, { prompt: 'one' });
  await generate(project.id, { prompt: 'two', model: 'dall-e-3' });
  expect(calls.filter((c) => c.path.endsWith('generations')).map((c) => c.body.model)).toEqual([
    'flux-dev',
    'dall-e-3',
  ]);
});

it('image_generate stores the file without changing the project; the proposal registers it and previews', async () => {
  const { project } = await setup();
  const result = await tool('image_generate', { projectId: project.id, prompt: 'Avatar', name: 'me.png' });
  expect(result.isError).toBeUndefined();
  const out = result.structuredContent;
  expect(out.asset).toMatchObject({ kind: 'image', name: 'me.png', mime: 'image/png' });
  expect(out.command).toEqual({ op: 'asset.register', asset: out.asset });
  expect(out.revision).toBe(project.revision);
  const state = (await currentApp().inject(`/api/projects/${project.id}`)).json().project;
  expect(state.revision).toBe(project.revision);
  expect(state.assets[out.asset.id]).toBeUndefined();

  const proposed = await tool('edit_propose', {
    projectId: project.id,
    requestId: newId('req'),
    expectedRevision: out.revision,
    rationale: 'Add avatar',
    commands: [out.command],
  });
  expect(proposed.structuredContent.ok, JSON.stringify(proposed)).toBe(true);
  const id = proposed.structuredContent.proposal.id;
  const candidate = await currentApp().inject(`/api/projects/${project.id}/proposals/${id}/candidate`);
  expect(candidate.json().project.assets[out.asset.id].name).toBe('me.png');
  const apply = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${project.id}/proposals/${id}/apply`,
    payload: { requestId: newId('req'), expectedRevision: out.revision },
  });
  expect(apply.statusCode, apply.body).toBe(200);
  expect(apply.json().project.assets[out.asset.id]).toBeDefined();
});

it('rejects agent asset.register for media that was not stored, and tool errors are explicit', async () => {
  const { project } = await setup();
  const asset = {
    id: newId('ast'),
    name: 'x.png',
    mime: 'image/png',
    kind: 'image',
    sha256: 'a'.repeat(64),
    length: null,
  };
  const proposed = await tool('edit_propose', {
    projectId: project.id,
    requestId: newId('req'),
    expectedRevision: project.revision,
    rationale: 'Bad',
    commands: [{ op: 'asset.register', asset }],
  });
  expect(proposed.structuredContent.ok).toBe(false);
  const failed = await tool('image_generate', { projectId: project.id, prompt: 'status-429' });
  expect(failed.isError).toBe(true);
  expect(failed.content[0].text).toContain('429');
  expect(JSON.stringify(failed)).not.toContain(KEY);
  const edits = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${project.id}/edits`,
    payload: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands: [{ op: 'asset.register', asset }],
    },
  });
  expect(edits.statusCode).toBeGreaterThanOrEqual(400);
});

it('rejects base64 images over 25 MiB before storing them', async () => {
  const { project } = await setup();
  const response = await generate(project.id, { prompt: 'huge' });
  expect(response.statusCode).toBe(502);
  expect(response.json().error.message).toContain('25 MiB');
  const after = (await currentApp().inject(`/api/projects/${project.id}`)).json().project;
  expect(after.revision).toBe(project.revision);
  await expect(readdir(join(dir, 'projects', project.id, 'media'))).rejects.toThrow();
});

it('refuses to overwrite a malformed config.json and keeps it byte for byte', async () => {
  await setup();
  const broken = '{"openai": {"baseURL": "x", ';
  await writeFile(join(dir, 'config.json'), broken, { mode: 0o600 });
  const put = await currentApp().inject({
    method: 'PUT',
    url: '/api/settings',
    payload: { imageModel: 'flux-dev' },
  });
  expect(put.statusCode).toBe(409);
  expect(put.json().error.message).toContain('config.json');
  expect(await readFile(join(dir, 'config.json'), 'utf8')).toBe(broken);
  const eleven = await currentApp().inject({
    method: 'PUT',
    url: '/api/settings/elevenlabs',
    payload: { apiKey: 'k' },
  });
  expect(eleven.statusCode).toBe(409);
  expect(await readFile(join(dir, 'config.json'), 'utf8')).toBe(broken);
  expect((await readdir(dir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
});

it('does not save an image model that contains the API key', async () => {
  await setup();
  const put = await currentApp().inject({
    method: 'PUT',
    url: '/api/settings',
    payload: { imageModel: `x-${KEY}` },
  });
  expect(put.statusCode).toBe(422);
  expect(put.body).not.toContain(KEY);
});

async function pendingImage() {
  const { project } = await setup();
  const out = (await tool('image_generate', { projectId: project.id, prompt: 'Pending' })).structuredContent;
  const propose = (command: object) =>
    tool('edit_propose', {
      projectId: project.id,
      requestId: newId('req'),
      expectedRevision: project.revision,
      rationale: 'Add',
      commands: [command],
    });
  return { project, out, propose };
}
const asset = (id: string, project: string) => `/api/projects/${project}/proposals/${id}/assets`;

it('serves a pending proposal image to the Player until it is applied, rejected or stale', async () => {
  const { project, out, propose } = await pendingImage();
  const first = (await propose(out.command)).structuredContent.proposal.id;
  const url = `${asset(first, project.id)}/${out.asset.id}`;
  const ok = await currentApp().inject(url);
  expect(ok.statusCode).toBe(200);
  expect(ok.headers['content-type']).toBe('image/png');
  expect(ok.rawPayload.equals(png)).toBe(true);
  expect((await currentApp().inject(`${asset(first, project.id)}/ast_unknown`)).statusCode).toBe(404);
  // The committed asset route still 404s before apply, so only the scoped URL can show it.
  expect((await currentApp().inject(`/api/projects/${project.id}/assets/${out.asset.id}`)).statusCode).toBe(
    404,
  );
  await currentApp().inject({ method: 'POST', url: `/api/projects/${project.id}/proposals/${first}/reject` });
  expect((await currentApp().inject(url)).statusCode).toBe(404);

  const second = (await propose(out.command)).structuredContent.proposal.id;
  expect((await currentApp().inject(`${asset(second, project.id)}/${out.asset.id}`)).statusCode).toBe(200);
  await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${project.id}/edits`,
    payload: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands: [{ op: 'project.rename', name: 'Moved on' }],
    },
  });
  expect((await currentApp().inject(`${asset(second, project.id)}/${out.asset.id}`)).statusCode).toBe(404);
});

it('rejects an asset.register whose mime or dimensions differ from the stored file', async () => {
  const { out, propose } = await pendingImage();
  for (const patch of [{ mime: 'audio/mpeg' }, { mime: 'image/jpeg' }, { width: 64 }, { height: 2 }]) {
    const result = await propose({ op: 'asset.register', asset: { ...out.asset, ...patch } });
    expect(result.structuredContent.ok, JSON.stringify(patch)).toBe(false);
    expect(result.structuredContent.error.commandIndex).toBe(0);
  }
  const { width: _w, ...noWidth } = out.asset;
  expect((await propose({ op: 'asset.register', asset: noWidth })).structuredContent.ok).toBe(false);
  expect((await propose(out.command)).structuredContent.ok).toBe(true);
});

// A JPEG header (SOI, COM segments totalling about `pad` bytes, SOF0 for 1x1, EOI). The server only reads markers.
function jpegWithMetadata(pad: number) {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  for (let left = pad; left > 0; left -= 65_537) {
    const segment = Buffer.alloc(2 + 65_535, 0x20);
    segment.writeUInt16BE(0xfffe, 0);
    segment.writeUInt16BE(65_535, 2);
    parts.push(segment);
  }
  parts.push(
    Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]),
  );
  return Buffer.concat(parts);
}

it('round-trips an unchanged image_generate command for a JPEG whose SOF is past 1 MiB', async () => {
  const bytes = jpegWithMetadata(1_100_000);
  expect(bytes.length).toBeGreaterThan(1024 * 1024);
  expect(bytes.indexOf(Buffer.from([0xff, 0xc0]))).toBeGreaterThan(1024 * 1024);
  const { project } = await setup({ jpeg: bytes });
  const out = (await tool('image_generate', { projectId: project.id, prompt: 'jpeg' })).structuredContent;
  expect(out.asset).toMatchObject({ mime: 'image/jpeg', width: 1, height: 1 });
  const propose = (asset: object) =>
    tool('edit_propose', {
      projectId: project.id,
      requestId: newId('req'),
      expectedRevision: project.revision,
      rationale: 'Add',
      commands: [{ op: 'asset.register', asset }],
    });
  expect((await propose(out.command.asset)).structuredContent.ok).toBe(true);
  expect((await propose({ ...out.asset, width: 2 })).structuredContent.ok).toBe(false);
  const { width: _w, height: _h, ...none } = out.asset;
  expect((await propose(none)).structuredContent.ok).toBe(false);
});
