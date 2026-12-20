import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../assets/probe', () => ({ probe: vi.fn(async () => 30) }));

import { createApp } from '../app';

const wav = (() => {
  const b = Buffer.alloc(44 + 1600);
  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(1600, 40);
  return b;
})();
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let dir = '';
let fake: Server | undefined;
function currentApp() {
  if (!app) throw new Error('app missing');
  return app;
}
async function setup(status = 200) {
  const calls: { path: string; body: string; key?: string }[] = [];
  fake = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      calls.push({
        path: req.url ?? '',
        body: Buffer.concat(chunks).toString(),
        key: req.headers['xi-api-key'] as string,
      });
      res.statusCode = status;
      if (status === 200) {
        res.setHeader('content-type', 'audio/wav');
        res.end(wav);
      } else res.end('failure');
    });
  });
  await new Promise<void>((resolve) => fake?.listen(0, '127.0.0.1', () => resolve()));
  const address = fake.address() as { port: number };
  vi.stubEnv('MOTION_ELEVENLABS_BASE_URL', `http://127.0.0.1:${address.port}`);
  dir = await mkdtemp(join(tmpdir(), 'elevenlabs-test-'));
  app = await createApp({ dataDir: dir });
  const project = await app.inject({
    method: 'POST',
    url: '/api/projects',
    payload: { name: 'Test', preset: '16:9' },
  });
  return { projectId: project.json().project.id, calls };
}
afterEach(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  await new Promise<void>((resolve) => fake?.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
});

it('uses env key over config, writes mode 600, and never returns key', async () => {
  const { projectId } = await setup();
  await currentApp().inject({
    method: 'PUT',
    url: '/api/settings/elevenlabs',
    payload: { apiKey: 'file-key' },
  });
  vi.stubEnv('MOTION_ELEVENLABS_API_KEY', 'env-key');
  const settings = await currentApp().inject('/api/settings/elevenlabs');
  expect(settings.json()).toEqual({ configured: true });
  expect(settings.body).not.toContain('env-key');
  const mode = (await stat(join(dir, 'config.json'))).mode & 0o777;
  expect(mode).toBe(0o600);
  const generated = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${projectId}/audio/generate`,
    payload: { kind: 'sound', prompt: 'beep' },
  });
  expect(generated.statusCode, generated.body).toBe(200);
});

it.each([
  ['speech', { kind: 'speech', text: 'hello', voiceId: 'voice' }, '/v1/text-to-speech/voice'],
  ['sound', { kind: 'sound', prompt: 'rain', duration: 2 }, '/v1/sound-generation'],
  ['music', { kind: 'music', prompt: 'ambient', duration: 3 }, '/v1/music'],
] as const)('generates %s and stores an asset', async (_kind, payload, path) => {
  const { projectId, calls } = await setup();
  vi.stubEnv('MOTION_ELEVENLABS_API_KEY', 'secret-key');
  const response = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${projectId}/audio/generate`,
    payload,
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(calls[0]?.path).toBe(path);
  expect(calls[0]?.key).toBe('secret-key');
  expect(response.json().asset.kind).toBe('audio');
  expect((await currentApp().inject(`/api/projects/${projectId}`)).json().project.assets).toHaveProperty(
    response.json().asset.id,
  );
});

it('maps auth and quota failures', async () => {
  let { projectId } = await setup(401);
  vi.stubEnv('MOTION_ELEVENLABS_API_KEY', 'secret-key');
  const unauthorized = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${projectId}/audio/generate`,
    payload: { kind: 'sound', prompt: 'x' },
  });
  expect(unauthorized.statusCode).toBe(401);
  await currentApp().close();
  fake?.close();
  ({ projectId } = await setup(429));
  vi.stubEnv('MOTION_ELEVENLABS_API_KEY', 'secret-key');
  const quota = await currentApp().inject({
    method: 'POST',
    url: `/api/projects/${projectId}/audio/generate`,
    payload: { kind: 'sound', prompt: 'x' },
  });
  expect(quota.statusCode).toBe(429);
});

const hasFfprobe = (() => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
it.skipIf(!hasFfprobe)('optionally verifies the real media probe when ffprobe is installed', async () => {
  const actual = await vi.importActual<typeof import('../assets/probe')>('../assets/probe');
  const probeDir = await mkdtemp(join(tmpdir(), 'probe-test-'));
  try {
    const path = join(probeDir, 'sample.wav');
    await writeFile(path, wav);
    expect(await actual.probe(path)).toBeGreaterThan(0);
  } finally {
    await rm(probeDir, { recursive: true, force: true });
  }
});
