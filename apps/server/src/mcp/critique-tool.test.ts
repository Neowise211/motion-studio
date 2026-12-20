import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { newId, type Project } from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from '../render/engine';

type Rgb = readonly [number, number, number];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function makePng(
  width: number,
  height: number,
  bg: Rgb,
  rect?: { x: number; y: number; w: number; h: number; color: Rgb },
): Buffer {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const inRect =
        rect !== undefined && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      const color = inRect ? rect.color : bg;
      const o = row + 1 + x * 3;
      raw[o] = color[0];
      raw[o + 1] = color[1];
      raw[o + 2] = color[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

let app: Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let project: Project;
const token = newId('req');

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ms-mcp-critique-'));
  app = await createApp({
    dataDir,
    mcpToken: token,
    agents: { openai: { baseURL: 'http://127.0.0.1:9/v1', model: 'test' } },
  });
  project = (
    await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Critique Demo', preset: '16:9' },
    })
  ).json().project;
  const overlay = project.tracks.find((t) => t.kind === 'overlay');
  if (!overlay) throw new Error('Missing overlay track');
  await app.inject({
    method: 'POST',
    url: `/api/projects/${project.id}/edits`,
    payload: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            trackId: overlay.id,
            start: 0,
            length: 90,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Hello Critique' },
            designDurationInFrames: 90,
          },
        },
      ],
    },
  });
  project = (await app.inject({ method: 'GET', url: `/api/projects/${project.id}` })).json().project;
});

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

async function mcpRequest(method: string, params?: object) {
  const response = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) },
  });
  expect(response.statusCode).toBe(200);
  return response.json().result;
}

function callTool(name: string, args: object) {
  return mcpRequest('tools/call', { name, arguments: args });
}

describe('MCP visual_critique tool', () => {
  it('registers visual_critique in tools/list with the expected input schema', async () => {
    const result = await mcpRequest('tools/list');
    const tool = result.tools.find((t: { name: string }) => t.name === 'visual_critique');
    expect(tool).toBeDefined();
    expect(tool.inputSchema.properties).toMatchObject({
      projectId: expect.any(Object),
      proposalId: expect.any(Object),
      frames: expect.any(Object),
      count: expect.any(Object),
      fromFrame: expect.any(Object),
      toFrame: expect.any(Object),
      scale: expect.any(Object),
      referenceAssetId: expect.any(Object),
      includeSheet: expect.any(Object),
    });
    expect(tool.inputSchema.properties.count.default).toBe(6);
    expect(tool.inputSchema.properties.count.maximum).toBe(12);
    expect(tool.inputSchema.properties.scale.default).toBe(0.5);
    expect(tool.inputSchema.properties.includeSheet.default).toBe(true);
  });

  it('calls /critique and returns structured JSON plus contact sheet image block', async () => {
    vi.spyOn(RenderEngine.prototype, 'still').mockImplementation(async (_project, _urls, frame) =>
      makePng(160, 90, [16, 20, 36], {
        x: 20 + (frame % 30),
        y: 16,
        w: 96,
        h: 58,
        color: [220, 232, 255],
      }),
    );

    const result = await callTool('visual_critique', {
      projectId: project.id,
      count: 4,
      scale: 0.5,
      includeSheet: true,
    });

    expect(result.isError).toBeUndefined();
    expect(result.content).toHaveLength(2);
    expect(result.content[0].type).toBe('text');
    expect(result.content[1].type).toBe('image');
    expect(result.content[1].mimeType).toBe('image/png');

    const sheet = Buffer.from(result.content[1].data, 'base64');
    expect(sheet.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

    const summary = JSON.parse(result.content[0].text);
    expect(summary).toMatchObject({
      scores: {
        scale: expect.any(Number),
        layout: expect.any(Number),
        typography: expect.any(Number),
        colour: expect.any(Number),
        motion: expect.any(Number),
        timing: expect.any(Number),
        contrast: expect.any(Number),
        overall: expect.any(Number),
      },
      readyToShip: expect.any(Boolean),
      polishChecklist: expect.any(Object),
      issues: expect.any(Array),
      worstFrames: expect.any(Array),
      hasReference: false,
      revision: project.revision,
    });
    expect(summary.sampledFrames).toHaveLength(4);
    expect(summary.contactSheetPngBase64).toBeUndefined();
    expect(result.structuredContent).toEqual(summary);
  });

  it('omits the image content block when includeSheet is false', async () => {
    vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(
      makePng(160, 90, [16, 20, 36], { x: 20, y: 16, w: 96, h: 58, color: [220, 232, 255] }),
    );

    const result = await callTool('visual_critique', {
      projectId: project.id,
      frames: [0, 45],
      includeSheet: false,
    });

    expect(result.isError).toBeUndefined();
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe('text');
    const summary = JSON.parse(result.content[0].text);
    expect(summary.sampledFrames).toEqual([0, 45]);
    expect(summary.contactSheetPngBase64).toBeUndefined();
  });

  it('critiques a pending proposal cleanly and returns errors for invalid inputs', async () => {
    const spy = vi
      .spyOn(RenderEngine.prototype, 'still')
      .mockResolvedValue(
        makePng(160, 90, [12, 16, 28], { x: 16, y: 16, w: 120, h: 60, color: [245, 248, 255] }),
      );
    const overlay = project.tracks.find((t) => t.kind === 'overlay');
    if (!overlay) throw new Error('Missing overlay track');

    const proposed = await callTool('edit_propose', {
      projectId: project.id,
      requestId: newId('req'),
      expectedRevision: project.revision,
      rationale: 'Add second title',
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            trackId: overlay.id,
            start: 90,
            length: 60,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Second Scene' },
            designDurationInFrames: 60,
          },
        },
      ],
    });
    const proposalId = JSON.parse(proposed.content[0].text).proposal.id;

    const okResult = await callTool('visual_critique', {
      projectId: project.id,
      proposalId,
      frames: [10, 120],
      includeSheet: false,
    });
    expect(okResult.isError).toBeUndefined();
    expect(spy).toHaveBeenCalled();
    expect(JSON.parse(okResult.content[0].text).sampledFrames).toEqual([10, 120]);

    const badRange = await callTool('visual_critique', {
      projectId: project.id,
      fromFrame: 60,
      toFrame: 10,
    });
    expect(badRange.isError).toBe(true);
    expect(badRange.content[0].text).toMatch(/fromFrame/i);

    const badProposal = await callTool('visual_critique', {
      projectId: project.id,
      proposalId: newId('prop'),
    });
    expect(badProposal.isError).toBe(true);
    expect(badProposal.content[0].text).toMatch(/Unknown proposal/i);

    const missingProject = await callTool('visual_critique', {
      projectId: newId('prj'),
    });
    expect(missingProject.isError).toBe(true);
  });

  it('forwards contact sheet PNG as an image part in the OpenAI-compatible adapter', async () => {
    const { endpoint } = await import('@motion-studio/agents');
    const { createServer } = await import('node:http');
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      requests.push(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (requests.length === 1) {
        res.end(
          `data: ${JSON.stringify({
            id: '1',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'test',
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_1',
                      type: 'function',
                      function: {
                        name: 'visual_critique',
                        arguments: JSON.stringify({ projectId: project.id, count: 2, includeSheet: true }),
                      },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
          })}\n\ndata: [DONE]\n\n`,
        );
      } else {
        res.end(
          `data: ${JSON.stringify({
            id: '2',
            object: 'chat.completion.chunk',
            created: 0,
            model: 'test',
            choices: [{ index: 0, delta: { content: 'Critique complete.' }, finish_reason: 'stop' }],
          })}\n\ndata: [DONE]\n\n`,
        );
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    try {
      const fakePng = makePng(80, 45, [16, 20, 36], { x: 10, y: 10, w: 40, h: 25, color: [200, 220, 255] });
      const fakeSheetB64 = fakePng.toString('base64');
      const adapter = endpoint({ baseURL: `http://127.0.0.1:${addr.port}/v1`, model: 'test' });
      const tools = {
        call: vi.fn(async () => ({
          scores: {
            scale: 70,
            layout: 80,
            typography: 75,
            colour: 85,
            motion: 70,
            timing: 90,
            contrast: 80,
            overall: 78,
          },
          readyToShip: true,
          polishChecklist: {
            noBlankFrames: true,
            subjectScaleHealthy: true,
            titleSafeClear: true,
            contrastReadable: true,
            motionPresent: true,
            paletteMatched: true,
            timingBalanced: true,
          },
          issues: [],
          worstFrames: [],
          sampledFrames: [0, 45],
          hasReference: false,
          revision: 1,
          contactSheetPngBase64: fakeSheetB64,
        })),
      };
      const controller = new AbortController();
      const events = [];
      for await (const ev of adapter.run(
        { projectId: project.id, revision: 1, history: [], prompt: 'Critique it', runId: newId('run') },
        { tools: tools as never, mcp: { url: '', token: '', tokenEnvVar: '' } },
        controller.signal,
      )) {
        events.push(ev);
      }
      expect(events).toContainEqual({ kind: 'tool', name: 'visual_critique', ok: true });
      expect(requests[0]).toContain('"name":"visual_critique"');
      // Second request should contain the PNG as an image_url part, NOT inside the tool result string.
      const second = JSON.parse(requests[1] ?? '{}');
      const toolMsg = second.messages.find((m: { role: string }) => m.role === 'tool');
      expect(toolMsg.content).not.toContain('contactSheetPngBase64');
      expect(toolMsg.content).not.toContain(fakeSheetB64);
      const imageUserMsg = second.messages.find(
        (m: { role: string; content: unknown }) =>
          m.role === 'user' &&
          Array.isArray(m.content) &&
          m.content.some((part: { type?: string }) => part.type === 'image_url'),
      );
      expect(imageUserMsg).toBeDefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
