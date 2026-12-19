// M6 locked acceptance: proposals (preview, apply, reject, stale), MCP tools, and the three BYOA adapters
// (Codex CLI, Claude Code, OpenAI-compatible) plus the mock, all editing the same project. ADR-006, ADR-007.
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Clip, Project } from '@motion-studio/core';
import { createApp } from '@motion-studio/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rid } from '../helpers';

const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const FAKE_CODEX = join(FIX, 'fake-codex.mjs');
const FAKE_CLAUDE = join(FIX, 'fake-claude.mjs');
const MCP_TOKEN = 'fake-mcp-token-for-tests';
const OPENAI_KEY = 'fake-openai-key-for-tests';

type App = Awaited<ReturnType<typeof createApp>>;
let dir: string;
let app: App;
let base: string;
let openai: Server | undefined;
let openaiRequests = 0;

async function start(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  app = await createApp({
    dataDir: dir,
    mcpToken: MCP_TOKEN,
    agents: { codexBin: FAKE_CODEX, claudeBin: FAKE_CLAUDE },
    ...extra,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

// biome-ignore lint/suspicious/noExplicitAny: loosely typed JSON in a test helper
async function api<T = any>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T }> {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as T };
}

async function newProject(): Promise<Project> {
  return (await api('POST', '/api/projects', { name: 'BYOA', preset: '9:16' })).json.project;
}
async function getProject(id: string) {
  return (await api('GET', `/api/projects/${id}`)).json as { project: Project; canUndo: boolean };
}

function titleCommands(project: Project, texts: string[]) {
  const overlay = project.tracks.find((t) => t.kind === 'overlay')?.id as string;
  return texts.map((text, i) => ({
    op: 'clip.add' as const,
    clip: {
      id: `clip_s${i}${Date.now().toString(36)}`,
      kind: 'motion' as const,
      trackId: overlay,
      start: i * 90,
      length: 90,
      component: { type: 'builtin' as const, id: 'title' as const },
      props: { text },
      designDurationInFrames: 90,
    },
  }));
}

async function runChat(projectId: string, provider: string, prompt: string) {
  const started = await api('POST', `/api/projects/${projectId}/chat`, { provider, prompt });
  expect(started.status).toBe(200);
  const runId = started.json.runId as string;
  for (let i = 0; i < 200; i++) {
    const st = await api('GET', `/api/projects/${projectId}/chat/${runId}`);
    if (st.json.status !== 'running')
      return st.json as { status: string; proposalIds: string[]; text: string };
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('chat run did not finish');
}

async function applyProposal(projectId: string, proposalId: string) {
  const { project } = await getProject(projectId);
  return api('POST', `/api/projects/${projectId}/proposals/${proposalId}/apply`, {
    expectedRevision: project.revision,
    requestId: rid(),
  });
}

const motionClips = (p: Project) =>
  Object.values(p.clips)
    .filter((c): c is Extract<Clip, { kind: 'motion' }> => c.kind === 'motion')
    .sort((a, b) => a.start - b.start);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ms-m6-'));
  chmodSync(FAKE_CODEX, 0o755);
  chmodSync(FAKE_CLAUDE, 0o755);
});
afterEach(async () => {
  await app?.close();
  await new Promise<void>((r) => (openai ? openai.close(() => r()) : r()));
  openai = undefined;
  rmSync(dir, { recursive: true, force: true });
});

describe('M6 proposals', () => {
  it('stores a proposal without changing the project, applies it as one undoable edit', async () => {
    await start();
    const p = await newProject();
    const created = await api('POST', `/api/projects/${p.id}/proposals`, {
      projectId: p.id,
      expectedRevision: p.revision,
      requestId: rid(),
      rationale: 'Three-scene intro',
      commands: titleCommands(p, ['One', 'Two', 'Three']),
    });
    expect(created.status).toBe(200);
    expect(created.json.proposal.status).toBe('pending');
    expect((await getProject(p.id)).project.revision).toBe(p.revision);

    // The UI previews the server-simulated candidate; the real project and its history stay unchanged.
    const cand = await api('GET', `/api/projects/${p.id}/proposals/${created.json.proposal.id}/candidate`);
    expect(cand.status).toBe(200);
    expect(motionClips(cand.json.project).map((c) => c.props.text)).toEqual(['One', 'Two', 'Three']);
    const still = await getProject(p.id);
    expect(still.project.revision).toBe(p.revision);
    expect(still.canUndo).toBe(false);
    expect(motionClips(still.project)).toHaveLength(0);

    const applied = await applyProposal(p.id, created.json.proposal.id);
    expect(applied.status).toBe(200);
    const after = (await getProject(p.id)).project;
    expect(after.revision).toBe(p.revision + 1);
    expect(motionClips(after).map((c) => c.props.text)).toEqual(['One', 'Two', 'Three']);

    const undone = await api('POST', `/api/projects/${p.id}/undo`, {
      expectedRevision: after.revision,
      requestId: rid(),
    });
    expect(undone.status).toBe(200);
    expect(motionClips((await getProject(p.id)).project)).toHaveLength(0);
  });

  it('rejects a stale proposal with a clear message and marks it stale', async () => {
    await start();
    const p = await newProject();
    const created = await api('POST', `/api/projects/${p.id}/proposals`, {
      projectId: p.id,
      expectedRevision: p.revision,
      requestId: rid(),
      rationale: 'Title',
      commands: titleCommands(p, ['Late']),
    });
    await api('POST', `/api/projects/${p.id}/edits`, {
      projectId: p.id,
      expectedRevision: p.revision,
      requestId: rid(),
      commands: [{ op: 'project.rename', name: 'User edit in between' }],
    });
    const res = await applyProposal(p.id, created.json.proposal.id);
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('STALE_REVISION');
    expect(res.json.error.message).toMatch(/revision \d+.*revision \d+/);
    const list = await api('GET', `/api/projects/${p.id}/proposals`);
    expect(list.json.proposals.find((x: { id: string }) => x.id === created.json.proposal.id).status).toBe(
      'stale',
    );
  });

  it('rejects an invalid proposal at creation with the failing command index', async () => {
    await start();
    const p = await newProject();
    const res = await api('POST', `/api/projects/${p.id}/proposals`, {
      projectId: p.id,
      expectedRevision: p.revision,
      requestId: rid(),
      rationale: 'Bad',
      commands: [...titleCommands(p, ['Fine']), { op: 'clip.remove', id: 'clip_missing' }],
    });
    expect(res.status).toBe(422);
    expect(res.json.error.commandIndex).toBe(1);
  });

  it('rejects a proposal and leaves the project unchanged', async () => {
    await start();
    const p = await newProject();
    const created = await api('POST', `/api/projects/${p.id}/proposals`, {
      projectId: p.id,
      expectedRevision: p.revision,
      requestId: rid(),
      rationale: 'Nope',
      commands: titleCommands(p, ['Rejected']),
    });
    const res = await api('POST', `/api/projects/${p.id}/proposals/${created.json.proposal.id}/reject`, {});
    expect(res.status).toBe(200);
    expect((await applyProposal(p.id, created.json.proposal.id)).status).toBe(409);
    expect(motionClips((await getProject(p.id)).project)).toHaveLength(0);
  });
});

describe('M6 MCP server', () => {
  it('requires the bearer token and exposes only proposal-level tools', async () => {
    await start();
    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(unauth.status).toBe(401);

    const client = new Client({ name: 'acceptance', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${MCP_TOKEN}` } },
      }),
    );
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['timeline_read', 'components_list', 'motion_read', 'edit_propose', 'proposal_read']) {
      expect(names).toContain(n);
    }
    for (const n of names) expect(n).not.toMatch(/apply|undo|export|delete|shell|import/);

    const p = await newProject();
    const read = await client.callTool({ name: 'timeline_read', arguments: { projectId: p.id } });
    expect(JSON.stringify(read)).toContain(p.id);
    const proposed = await client.callTool({
      name: 'edit_propose',
      arguments: {
        projectId: p.id,
        expectedRevision: p.revision,
        requestId: rid(),
        rationale: 'via MCP',
        commands: titleCommands(p, ['From MCP']),
      },
    });
    expect(JSON.stringify(proposed)).toContain('pending');
    expect((await getProject(p.id)).project.revision).toBe(p.revision);
    await client.close();
  });
});

describe('M6 BYOA adapters edit the same project', () => {
  it('mock: a 3-scene intro request puts three motion clips on the timeline, in order', async () => {
    await start();
    const p = await newProject();
    const run = await runChat(p.id, 'mock', 'Make a 3-scene intro for our product launch');
    expect(run.status).toBe('done');
    expect(run.proposalIds).toHaveLength(1);
    expect((await applyProposal(p.id, run.proposalIds[0] as string)).status).toBe(200);
    const clips = motionClips((await getProject(p.id)).project);
    expect(clips).toHaveLength(3);
    for (let i = 1; i < clips.length; i++) {
      const prev = clips[i - 1] as Clip;
      expect((clips[i] as Clip).start).toBe(prev.start + prev.length);
      expect((clips[i] as Clip).trackId).toBe(prev.trackId);
    }
  });

  it('switching mock -> Codex CLI -> Claude Code edits the same project through MCP', async () => {
    await start();
    const p = await newProject();
    const m = await runChat(p.id, 'mock', 'Make a 1-scene intro');
    expect((await applyProposal(p.id, m.proposalIds[0] as string)).status).toBe(200);

    const c = await runChat(p.id, 'codex', 'Add a title that says From Codex');
    expect(c.status).toBe('done');
    expect(c.proposalIds).toHaveLength(1);
    expect((await applyProposal(p.id, c.proposalIds[0] as string)).status).toBe(200);

    const cl = await runChat(p.id, 'claude', 'Add a title that says From Claude');
    expect(cl.status).toBe('done');
    expect(cl.proposalIds).toHaveLength(1);
    // The Claude proposal was made at the same revision it reads, so it applies cleanly.
    expect((await applyProposal(p.id, cl.proposalIds[0] as string)).status).toBe(200);
    const texts = motionClips((await getProject(p.id)).project).map((x) => x.props.text);
    expect(texts).toEqual(expect.arrayContaining(['From Codex', 'From Claude']));
  });

  it('OpenAI-compatible endpoint: tool calls create a proposal on the same project', async () => {
    openaiRequests = 0;
    openai = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        openaiRequests++;
        if (req.headers.authorization !== `Bearer ${OPENAI_KEY}`) {
          res.writeHead(401).end('{"error":"bad key"}');
          return;
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const chunk = (delta: object, finish: string | null = null) =>
          res.write(
            `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
          );
        const toolCall = (name: string, args: object) => {
          chunk({
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: `call_${openaiRequests}`,
                type: 'function',
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          });
          chunk({}, 'tool_calls');
        };
        const body = JSON.parse(raw) as { messages: { role: string; content: unknown }[] };
        const projectId = /prj_[A-Za-z0-9-]+/.exec(raw)?.[0] as string;
        const toolMessages = body.messages.filter((m) => m.role === 'tool');
        const toolResults = toolMessages.length;
        if (toolResults === 0) toolCall('timeline_read', { projectId });
        else if (toolResults === 1) {
          // Find the snapshot (an object with a numeric revision and a tracks array) anywhere in the tool result.
          const find = (
            v: unknown,
          ): { revision: number; tracks: { id: string; kind: string }[] } | undefined => {
            if (typeof v === 'string') {
              try {
                return find(JSON.parse(v));
              } catch {
                return undefined;
              }
            }
            if (Array.isArray(v)) return v.map(find).find(Boolean);
            if (v && typeof v === 'object') {
              const o = v as Record<string, unknown>;
              if (typeof o.revision === 'number' && Array.isArray(o.tracks)) return o as never;
              return Object.values(o).map(find).find(Boolean);
            }
            return undefined;
          };
          const snap = find(toolMessages[0]?.content);
          const revision = snap?.revision;
          const overlay = snap?.tracks.find((t) => t.kind === 'overlay')?.id;
          toolCall('edit_propose', {
            projectId,
            expectedRevision: revision,
            requestId: 'req_openai1',
            rationale: 'Endpoint title',
            commands: [
              {
                op: 'clip.add',
                clip: {
                  id: 'clip_openai1',
                  kind: 'motion',
                  trackId: overlay,
                  start: 0,
                  length: 60,
                  component: { type: 'builtin', id: 'title' },
                  props: { text: 'From endpoint' },
                  designDurationInFrames: 60,
                },
              },
            ],
          });
        } else {
          chunk({ role: 'assistant', content: 'Proposed a title.' });
          chunk({}, 'stop');
        }
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((r) => openai?.listen(0, '127.0.0.1', () => r()));
    const port = (openai.address() as AddressInfo).port;
    await start({
      agents: {
        codexBin: FAKE_CODEX,
        claudeBin: FAKE_CLAUDE,
        openai: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: OPENAI_KEY, model: 'fake-model' },
      },
    });
    const p = await newProject();
    const run = await runChat(p.id, 'openai-compatible', 'Add a title that says From endpoint');
    expect(run.status).toBe('done');
    expect(run.proposalIds).toHaveLength(1);
    expect((await applyProposal(p.id, run.proposalIds[0] as string)).status).toBe(200);
    expect(motionClips((await getProject(p.id)).project).map((c) => c.props.text)).toContain('From endpoint');
  });

  it('lists the agents with availability and never exposes the endpoint key', async () => {
    await start({
      agents: {
        codexBin: FAKE_CODEX,
        claudeBin: FAKE_CLAUDE,
        openai: { baseURL: 'http://127.0.0.1:9/v1', apiKey: OPENAI_KEY, model: 'm' },
      },
    });
    const res = await api('GET', '/api/agents');
    const ids = res.json.agents.map((a: { id: string }) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['codex', 'claude', 'openai-compatible', 'mock']));
    expect(JSON.stringify(res.json)).not.toContain(OPENAI_KEY);
  });
});
