import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, it } from 'vitest';
import { createApp } from '../app';
import {
  attachmentsFor,
  isAttachmentName,
  MAX_ATTACHMENTS_PER_PROJECT,
  MAX_SENT_ENTRIES,
} from './attachments';

/** A solid-colour PNG of the given size, built without image libraries. */
function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function upload(
  app: Awaited<ReturnType<typeof createApp>>,
  projectId: string,
  bytes: Buffer,
  type = 'image/png',
) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/attachments?name=${encodeURIComponent('../ref frame.png')}`,
    headers: { 'content-type': type },
    payload: bytes,
  });
}

it('stores chat images outside the project assets and lets agents read them scaled over MCP', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-attach-'));
  const app = await createApp({ dataDir, mcpToken: 'operator-token-for-tests-0123456789abcdef' });
  try {
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Ref', preset: '16:9' } })
    ).json();
    const saved = await upload(app, project.id, png(2400, 1200));
    expect(saved.statusCode).toBe(200);
    // Path parts are stripped and the name is made safe.
    expect(saved.json().name).toBe('ref-frame.png');
    expect((await upload(app, project.id, Buffer.from('not an image'))).statusCode).toBe(422);
    expect((await upload(app, project.id, Buffer.from('x'), 'text/plain')).statusCode).toBeGreaterThanOrEqual(
      400,
    );
    expect(await readdir(join(dataDir, 'projects', project.id, 'attachments'))).toEqual(['ref-frame.png']);
    const state = (await app.inject(`/api/projects/${project.id}`)).json();
    expect(JSON.stringify(state)).not.toContain('ref-frame');

    const client = new Client({ name: 'attach-test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: 'Bearer operator-token-for-tests-0123456789abcdef' } },
      }),
    );
    const result = await client.callTool({
      name: 'attachment_read',
      arguments: { projectId: project.id, name: 'ref-frame.png' },
    });
    const content = result.content as { type: string; mimeType?: string; data?: string; text?: string }[];
    const image = content.find((c) => c.type === 'image');
    expect(image?.mimeType).toBe('image/png');
    const bytes = Buffer.from(image?.data ?? '', 'base64');
    // Scaling needs ffmpeg; without it small images pass through unchanged.
    const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
    if (hasFfmpeg) {
      expect(bytes.readUInt32BE(16)).toBeLessThanOrEqual(1280); // width of the scaled PNG
      expect(bytes.readUInt32BE(16)).toBeGreaterThan(1000);
    } else expect(bytes.readUInt32BE(16)).toBe(2400);
    const missing = await client.callTool({
      name: 'attachment_read',
      arguments: { projectId: project.id, name: '../../token' },
    });
    expect(missing.isError).toBe(true);
    const search = await client.callTool({
      name: 'catalog_search',
      arguments: { projectId: project.id, query: 'pointer' },
    });
    expect(JSON.stringify(search.content)).toContain('pointer');
    const guide = await client.callTool({ name: 'guide_read', arguments: { topic: 'recipes' } });
    expect(JSON.stringify(guide.content)).toContain('Recipes');
    const badTopic = await client.callTool({ name: 'guide_read', arguments: { topic: 'zzz' } });
    expect(JSON.stringify(badTopic.content)).toContain('Topics:');
    await client.close();
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('lists attachments in the OpenAI-compatible prompt and sends the image back as an image part', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-attach-oa-'));
  const requests: { messages: { role: string; content: unknown }[] }[] = [];
  let projectId = '';
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      requests.push(JSON.parse(body));
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const call = {
        index: 0,
        id: 'call_1',
        type: 'function',
        function: {
          name: 'attachment_read',
          arguments: JSON.stringify({ projectId, name: 'ref-frame.png' }),
        },
      };
      const events =
        requests.length === 1
          ? chunk({ role: 'assistant', tool_calls: [call] }, null) + chunk({}, 'tool_calls')
          : chunk({ role: 'assistant', content: 'I see it.' }, null) + chunk({}, 'stop');
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`${events}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const app = await createApp({ dataDir, agents: { openai: { baseURL, model: 'test' } } });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    projectId = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Ref', preset: '9:16' } })
    ).json().project.id;
    await upload(app, projectId, png(64, 64));
    const { runId } = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/chat`,
        payload: { provider: 'openai-compatible', prompt: 'Match this look', attachments: ['ref-frame.png'] },
      })
    ).json();
    let run = { status: 'running', text: '' };
    for (let i = 0; i < 100 && run.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      run = (await app.inject(`/api/projects/${projectId}/chat/${runId}`)).json();
    }
    expect(run.status).toBe('done');
    expect(JSON.stringify(requests[0])).toContain('ref-frame.png (');
    expect(JSON.stringify(requests[0])).toContain('guide_read once');
    const second = JSON.stringify(requests[1]);
    expect(second).toContain('image_url');
    expect(second).toContain('data:image/png;base64,');
  } finally {
    await app.close();
    server.closeAllConnections();
    server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it.each([
  ['_ref.png', '_ref.png'],
  ['__init__.png', '__init__.png'],
  ['.hidden.png', 'hidden.png'],
  ['my reference frame.png', 'my-reference-frame.png'],
  ['shot.v2.final.png', 'shot.v2.final.png'],
  ['日本語のスクリーンショット.png', 'image.png'],
  ['café_éclair.png', 'caf-_-clair.png'],
  ['---.png', 'image.png'],
  ['C:\\Users\\me\\Desktop\\a b.png', 'a-b.png'],
])('saves %j as a name attachment_read accepts', async (raw, expected) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-names-'));
  try {
    const store = attachmentsFor(dataDir);
    const saved = await store.save('prj_names', raw, png(8, 8));
    expect(saved.name).toBe(expected);
    expect(isAttachmentName(saved.name)).toBe(true);
    // The name the saver returns (and the prompt lists) is the name the reader accepts.
    expect((await store.info('prj_names', [saved.name])).map((i) => i.name)).toEqual([saved.name]);
    expect((await store.read('prj_names', saved.name)).name).toBe(saved.name);
    // A second upload with the same name gets a distinct name that also reads back.
    const again = await store.save('prj_names', raw, png(8, 8));
    expect(again.name).not.toBe(saved.name);
    expect((await store.read('prj_names', again.name)).name).toBe(again.name);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('rejects traversal and non-canonical names in the reader', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-names-'));
  try {
    const store = attachmentsFor(dataDir);
    for (const name of ['../x.png', '.png', '.hidden.png', 'a/b.png', 'a b.png', 'x.txt', '日本.png'])
      await expect(store.read('prj_names', name)).rejects.toThrow(/Unknown attachment/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

/** Runs a chat against a fake endpoint whose model immediately asks to read `readName`. Returns what it got back. */
async function chatReading(sent: string[], readName: string, upload_: string[]) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-scope-'));
  const requests: string[] = [];
  let projectId = '';
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      requests.push(body);
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const call = {
        index: 0,
        id: 'call_1',
        type: 'function',
        function: { name: 'attachment_read', arguments: JSON.stringify({ projectId, name: readName }) },
      };
      const events =
        requests.length === 1
          ? chunk({ role: 'assistant', tool_calls: [call] }, null) + chunk({}, 'tool_calls')
          : chunk({ role: 'assistant', content: 'ok' }, null) + chunk({}, 'stop');
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`${events}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const app = await createApp({ dataDir, agents: { openai: { baseURL, model: 'test' } } });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    projectId = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Scope', preset: '9:16' } })
    ).json().project.id;
    for (const name of upload_) {
      const r = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/attachments?name=${name}`,
        headers: { 'content-type': 'image/png' },
        payload: png(32, 32),
      });
      expect(r.statusCode).toBe(200);
    }
    const { runId } = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/chat`,
        payload: { provider: 'openai-compatible', prompt: 'Look', attachments: sent },
      })
    ).json();
    let run = { status: 'running' };
    for (let i = 0; i < 100 && run.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      run = (await app.inject(`/api/projects/${projectId}/chat/${runId}`)).json();
    }
    return { requests, projectId, app, dataDir, server };
  } catch (error) {
    await app.close();
    server.close();
    throw error;
  }
}
async function done(r: Awaited<ReturnType<typeof chatReading>>) {
  await r.app.close();
  r.server.closeAllConnections();
  r.server.close();
  await rm(r.dataDir, { recursive: true, force: true });
}

it('does not let an agent read a draft image that was uploaded but not sent', async () => {
  const r = await chatReading([], '_ref.png', ['_ref.png']);
  try {
    expect(r.requests[0]).not.toContain('_ref.png (');
    expect(r.requests[1]).not.toContain('image_url');
    expect(r.requests[1]).toContain('Unknown attachment name');
  } finally {
    await done(r);
  }
});

it('lets an agent read only the image selected for this message, not another upload', async () => {
  const other = await chatReading(['a.png'], 'b.png', ['a.png', 'b.png']);
  try {
    expect(other.requests[1]).not.toContain('image_url');
  } finally {
    await done(other);
  }
  const same = await chatReading(['a.png'], 'a.png', ['a.png', 'b.png']);
  try {
    expect(same.requests[1]).toContain('image_url');
  } finally {
    await done(same);
  }
});

it('deletes a removed draft, keeps sent images, and sweeps stale unsent uploads', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-sweep-'));
  try {
    const store = attachmentsFor(dataDir);
    const [a, b, c] = await Promise.all(['a', 'b', 'c'].map((n) => store.save('prj_sweep', n, png(8, 8))));
    await store.markSent('prj_sweep', [a?.name ?? '']);
    expect(await store.remove('prj_sweep', a?.name ?? '')).toBe(false); // sent: kept
    expect(await store.remove('prj_sweep', b?.name ?? '')).toBe(true); // removed draft
    expect(await store.remove('prj_sweep', b?.name ?? '')).toBe(false);
    await store.sweep('prj_sweep', 1000, Date.now() + 2000);
    const left = await readdir(join(dataDir, 'projects', 'prj_sweep', 'attachments'));
    expect(left.filter((n) => n.endsWith('.png'))).toEqual([a?.name]); // c was unsent and stale
    expect(c?.name).toBe('c.png');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('exposes DELETE for drafts over HTTP', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-del-'));
  const app = await createApp({ dataDir });
  try {
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Del', preset: '16:9' } })
    ).json();
    const up = await upload(app, project.id, png(8, 8));
    const url = `/api/projects/${project.id}/attachments/${up.json().name}`;
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url })).statusCode).toBe(404);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('serializes concurrent markSent calls atomically with mode 600 and no temp files', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-sent-race-'));
  try {
    const a = attachmentsFor(dataDir);
    const b = attachmentsFor(dataDir);
    const names = Array.from({ length: 30 }, (_, i) => `shot-${i}.png`);
    await Promise.all(
      names.map((name, i) => (i % 2 === 0 ? a : b).markSent('prj_race', [name, '../bad.png'])),
    );
    const dir = join(dataDir, 'projects', 'prj_race', 'attachments');
    const files = await readdir(dir);
    expect(files).toEqual(['.sent.json']);
    const sent = JSON.parse(await readFile(join(dir, '.sent.json'), 'utf8')) as string[];
    expect(new Set(sent)).toEqual(new Set(names));
    expect(sent).toHaveLength(names.length);
    if (process.platform !== 'win32') {
      expect((await stat(join(dir, '.sent.json'))).mode & 0o777).toBe(0o600);
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('bounds .sent.json length while keeping existing sent files', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-sent-cap-'));
  try {
    const store = attachmentsFor(dataDir);
    const saved = await store.save('prj_cap', 'keep-me.png', png(8, 8));
    await store.markSent('prj_cap', [saved.name]);
    const extra = Array.from({ length: MAX_SENT_ENTRIES + 50 }, (_, i) => `old-${i}.png`);
    await store.markSent('prj_cap', extra);
    const sentPath = join(dataDir, 'projects', 'prj_cap', 'attachments', '.sent.json');
    const sent = JSON.parse(await readFile(sentPath, 'utf8')) as string[];
    expect(sent.length).toBeLessThanOrEqual(MAX_SENT_ENTRIES);
    expect(sent).toContain(saved.name);
    // Sent file is still protected from removal.
    expect(await store.remove('prj_cap', saved.name)).toBe(false);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

it('allows the full MAX_ATTACHMENTS_PER_PROJECT uploads even when .sent.json exists', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-full-cap-'));
  try {
    const store = attachmentsFor(dataDir);
    const first = await store.save('prj_full', 'first.png', png(8, 8));
    await store.markSent('prj_full', [first.name]);
    const rest = await Promise.all(
      Array.from({ length: MAX_ATTACHMENTS_PER_PROJECT - 1 }, (_, i) =>
        store.save('prj_full', `item-${i}.png`, png(8, 8)),
      ),
    );
    expect(rest).toHaveLength(MAX_ATTACHMENTS_PER_PROJECT - 1);
    await expect(store.save('prj_full', 'overflow.png', png(8, 8))).rejects.toThrow(/Too many attachments/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
