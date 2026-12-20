import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, type Project } from '@motion-studio/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from '../render/engine';
import { decodePng, encodePng } from './pngGuides';

let app: Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let project: Project;
const token = newId('req');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ms-preview-'));
  app = await createApp({
    dataDir,
    mcpToken: token,
    agents: { openai: { baseURL: 'http://127.0.0.1:9/v1', model: 'test' } },
  });
  project = (
    await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Original', preset: '16:9' } })
  ).json().project;
});
afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

async function call(name: string, input: object) {
  const response = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } },
  });
  expect(response.statusCode).toBe(200);
  return response.json().result;
}
function preview(options: object = {}) {
  return call('frame_preview', { projectId: project.id, frame: 0, ...options });
}
async function propose() {
  const result = await call('edit_propose', {
    projectId: project.id,
    requestId: newId('req'),
    expectedRevision: project.revision,
    rationale: 'Title',
    commands: [
      {
        op: 'clip.add',
        clip: {
          id: newId('clip'),
          trackId: project.tracks.find((t) => t.kind === 'overlay')?.id,
          start: 0,
          length: 45,
          kind: 'motion',
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Preview' },
          designDurationInFrames: 45,
        },
      },
    ],
  });
  return result.structuredContent.proposal.id as string;
}
async function rename() {
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/edits`,
    payload: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands: [{ op: 'project.rename', name: 'New name' }],
    },
  });
  expect(response.statusCode).toBe(200);
}
it('returns the pending frame as a PNG and structured data without applying it', async () => {
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const proposalId = await propose();
  const result = await preview({ proposalId, frame: 22 });
  expect(result.structuredContent).toEqual({ pngBase64: png.toString('base64'), frame: 22, revision: 0 });
  expect(result.content).toContainEqual({
    type: 'image',
    data: png.toString('base64'),
    mimeType: 'image/png',
  });
  expect(still).toHaveBeenCalledWith(expect.objectContaining({ id: project.id }), {}, 22, 0.5);
  expect(Object.keys(still.mock.calls[0]?.[0].clips ?? {})).toHaveLength(1);
  await rename();
  expect((await preview({ proposalId })).isError).toBe(true);
  expect((await preview({ scale: 0.25 })).structuredContent.revision).toBe(1);
  expect(still).toHaveBeenLastCalledWith(expect.objectContaining({ clips: {} }), {}, 0, 0.25);
  expect(still).toHaveBeenCalledTimes(2);
});
it('rejects foreign and discarded candidates and invalid frames or scale before rendering', async () => {
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const proposalId = await propose();
  const other = (
    await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Other', preset: '9:16' } })
  ).json().project;
  expect((await preview({ projectId: other.id, proposalId })).isError).toBe(true);
  await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/proposals/${proposalId}/reject`,
    payload: {},
  });
  for (const options of [{ proposalId }, { scale: 2 }, { frame: 1 }]) {
    expect((await preview(options)).isError).toBe(true);
  }
  expect(still).not.toHaveBeenCalled();
});
it('reports busy and refuses to mislabel a still after a concurrent edit', async () => {
  let finish!: (buffer: Buffer) => void;
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = preview();
  try {
    await vi.waitFor(() => expect(still).toHaveBeenCalledOnce());
    expect((await preview()).content[0].text).toMatch(/busy/i);
    await rename();
  } finally {
    finish(png);
  }
  expect((await pending).content[0].text).toMatch(/changed/i);
});
it('bounds PNG output before encoding and hides internal render errors', async () => {
  vi.spyOn(RenderEngine.prototype, 'still')
    .mockResolvedValueOnce(Buffer.alloc(2 * 1024 * 1024 + 1))
    .mockRejectedValueOnce(new Error('private details'));
  expect((await preview({ scale: 1 })).content[0].text).toMatch(/smaller scale/i);
  const failure = await preview();
  expect(failure.isError).toBe(true);
  expect(JSON.stringify(failure)).not.toContain('private details');
});
it.runIf(process.env.MOTION_RENDER_TESTS === '1')(
  'renders a real MCP proposal still',
  { timeout: 300000 },
  async () => {
    const result = await preview({ proposalId: await propose(), frame: 22 });
    const data = Buffer.from(result.structuredContent.pngBase64, 'base64');
    expect(data.subarray(0, 8)).toEqual(png);
    expect([data.readUInt32BE(16), data.readUInt32BE(20)]).toEqual([960, 540]);
  },
);

it('sends only the current run’s preview as an image to a compatible endpoint', async () => {
  const otherProposal = await propose();
  const other = (
    await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Other', preset: '9:16' } })
  ).json().project;
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const projectId = project.id;
  const requests: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const raw = String(init?.body);
    requests.push(raw);
    const n = requests.length;
    const tool = (name: string, args: object) => ({
      role: 'assistant',
      tool_calls: [
        { index: 0, id: `call_${n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ],
    });
    const delta =
      n === 1
        ? tool('frame_preview', { projectId: other.id, frame: 0 })
        : n === 2
          ? tool('frame_preview', { projectId, proposalId: otherProposal, frame: 0 })
          : n === 3
            ? tool('edit_propose', {
                projectId,
                expectedRevision: 0,
                requestId: newId('req'),
                rationale: 'Preview',
                commands: [{ op: 'project.rename', name: 'Run candidate' }],
              })
            : n === 4
              ? tool('frame_preview', {
                  projectId,
                  proposalId: raw.match(/prop_[\w-]+/g)?.at(-1),
                  frame: 0,
                  guides: true,
                })
              : { role: 'assistant', content: 'Checked.' };
    const chunk = (delta: object, finish_reason: string | null) =>
      `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'test', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    return new Response(`${chunk(delta, null) + chunk({}, n < 5 ? 'tool_calls' : 'stop')}data: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const path = `/api/projects/${projectId}/chat`;
  const { runId } = (
    await app.inject({
      method: 'POST',
      url: path,
      payload: { provider: 'openai-compatible', prompt: 'Check the layout' },
    })
  ).json();
  await vi.waitFor(async () => expect((await app.inject(`${path}/${runId}`)).json().status).toBe('done'));
  expect(still).toHaveBeenCalledOnce();
  expect(still.mock.calls[0]?.[0].name).toBe('Run candidate');
  expect(requests[0]).toContain('call frame_preview once');
  expect(requests[0]).toContain('"name":"frame_preview"');
  expect(requests[4]).toContain(`data:image/png;base64,${png.toString('base64')}`);
  expect(requests[4]).toContain('No visible text clips at frame 0 (1920x1080).');
  expect(requests[4]).not.toContain('pngBase64');
});

async function decide(proposalId: string, action: 'apply' | 'reject') {
  const { revision } = (await app.inject(`/api/projects/${project.id}`)).json().project;
  const response = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/proposals/${proposalId}/${action}`,
    payload: action === 'apply' ? { requestId: newId('req'), expectedRevision: revision } : {},
  });
  expect(response.statusCode).toBe(200);
}
it('renders the committed project for an applied proposal and says so', async () => {
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const proposalId = await propose();
  await decide(proposalId, 'apply');
  const result = await preview({ proposalId, frame: 10 });
  expect(result.isError).toBeUndefined();
  expect(result.structuredContent.note).toMatch(/already applied; showing the current timeline/);
  expect(result.structuredContent.revision).toBe(1);
  expect(result.content[0].text).toContain('already applied');
  expect(Object.keys(still.mock.calls[0]?.[0].clips ?? {})).toHaveLength(1);
});
it('names the status of a rejected or stale proposal and what to do', async () => {
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const rejected = await propose();
  await decide(rejected, 'reject');
  const first = await preview({ proposalId: rejected });
  expect(first.isError).toBe(true);
  expect(first.content[0].text).toMatch(/rejected.*Propose again/);
  const stale = await propose();
  await rename();
  const second = await preview({ proposalId: stale });
  expect(second.isError).toBe(true);
  expect(second.content[0].text).toMatch(/stale.*timeline_summary.*propose again/);
  expect(still).not.toHaveBeenCalled();
});
it('returns the real message of a render failure the agent can fix, and logs it', async () => {
  vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const warn = vi.spyOn(app.log, 'warn');
  const range = await preview({ frame: 100000 });
  expect(range.isError).toBe(true);
  expect(range.content[0].text).toBe('Choose a frame inside the timeline.');
  expect(warn).toHaveBeenCalledWith(
    expect.objectContaining({ message: range.content[0].text }),
    'frame_preview failed',
  );
  vi.spyOn(RenderEngine.prototype, 'still').mockRejectedValue(
    new Error('Generated clip clip_a at frame 3 failed. Scene threw: boom'),
  );
  const scene = await preview();
  expect(scene.isError).toBe(true);
  expect(scene.content[0].text).toBe('Scene threw: boom');
});

function solidPng(width: number, height: number): Buffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 16;
    data[i + 1] = 18;
    data[i + 2] = 24;
    data[i + 3] = 255;
  }
  return encodePng({ width, height, data });
}

it('overlays measuring guides and returns a summary only when guides: true', async () => {
  const raw = solidPng(480, 270);
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(raw);
  const proposed = await call('edit_propose', {
    projectId: project.id,
    requestId: newId('req'),
    expectedRevision: project.revision,
    rationale: 'Small headline',
    commands: [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_small',
          trackId: project.tracks.find((t) => t.kind === 'overlay')?.id,
          start: 0,
          length: 60,
          kind: 'motion',
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Too small', fontSize: 64 },
          designDurationInFrames: 60,
        },
      },
    ],
  });
  const proposalId = proposed.structuredContent.proposal.id as string;

  const plain = await preview({ proposalId, frame: 10 });
  expect(plain.structuredContent.pngBase64).toBe(raw.toString('base64'));
  expect(plain.structuredContent.summary).toBeUndefined();
  expect(JSON.parse(plain.content[0].text).summary).toBeUndefined();

  const guided = await preview({ proposalId, frame: 10, guides: true });
  expect(guided.isError).toBeUndefined();
  expect(guided.structuredContent.summary).toBe(
    'typeText clip_small: 64 px = 5.9 % of height; promos use 8-10 % for headlines',
  );
  expect(JSON.parse(guided.content[0].text).summary).toBe(guided.structuredContent.summary);
  const guidedPng = Buffer.from(guided.structuredContent.pngBase64, 'base64');
  expect(guidedPng.equals(raw)).toBe(false);
  expect([decodePng(guidedPng)?.width, decodePng(guidedPng)?.height]).toEqual([480, 270]);
  expect(still).toHaveBeenCalledTimes(2);
});

it('rejects guides on the public frame route so the Player and exports never show guides', async () => {
  const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
  const res = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/frame`,
    payload: { frame: 0, scale: 0.5, guides: true },
  });
  expect(res.statusCode).toBeGreaterThanOrEqual(400);
  expect(still).not.toHaveBeenCalled();

  const video = vi.spyOn(RenderEngine.prototype, 'video').mockResolvedValue();
  const exp = await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/exports`,
    payload: { expectedRevision: project.revision, requestId: newId('req'), format: 'mp4' },
  });
  expect(exp.statusCode).toBe(200);
  await vi.waitFor(() => expect(video).toHaveBeenCalledOnce());
  expect(video.mock.calls[0]?.[0]).not.toHaveProperty('guides');
});
