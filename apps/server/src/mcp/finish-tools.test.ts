import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { OPT_IN_TOOL_NAMES, TOOL_NAMES } from '@motion-studio/agents';
import { newId, type Project } from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from '../render/engine';
import { writeAgentFinishSettings } from '../settings/config';

const MCP_TOKEN = 'finish-tools-test-token';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const GIF_1X1 = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

let dataDir = '';
let app: Awaited<ReturnType<typeof createApp>>;
let base = '';

const ENV_KEYS = [
  'MOTION_AUTO_APPLY',
  'MOTION_ALLOW_AGENT_EXPORT',
  'MOTION_ALLOW_ASSET_IMPORT',
  'MOTION_IMPORT_ROOTS',
] as const;
let savedEnv: Record<string, string | undefined> = {};

async function connectMcp() {
  const client = new Client({ name: 'finish-test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${MCP_TOKEN}` } },
    }),
  );
  return client;
}

async function callStructured<T>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const res = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: T;
  };
  expect(res.isError).not.toBe(true);
  return res.structuredContent as T;
}

async function rawMcpCall(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${MCP_TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return {
    status: res.status,
    json: (await res.json()) as { result: { isError?: boolean; content: { type: string; text?: string }[] } },
  };
}

async function createProject(): Promise<Project> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/projects',
    headers: { host: '127.0.0.1' },
    payload: { name: 'Finish Test', preset: '9:16' },
  });
  expect(res.statusCode).toBe(200);
  return res.json<{ project: Project }>().project;
}

async function getProject(projectId: string): Promise<Project> {
  const res = await app.inject({
    method: 'GET',
    url: `/api/projects/${projectId}`,
    headers: { host: '127.0.0.1' },
  });
  return res.json<{ project: Project }>().project;
}

function titleCommand(project: Project, text: string, start: number) {
  const overlay = project.tracks.find((t) => t.kind === 'overlay')?.id as string;
  return {
    op: 'clip.add' as const,
    clip: {
      id: newId('clip'),
      kind: 'motion' as const,
      trackId: overlay,
      start,
      length: 60,
      component: { type: 'builtin' as const, id: 'title' as const },
      props: { text },
      designDurationInFrames: 60,
    },
  };
}

function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  dataDir = await mkdtemp(join(tmpdir(), 'ms-finish-'));
  app = await createApp({ dataDir, mcpToken: MCP_TOKEN });
  await app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await app?.close();
  await rm(dataDir, { recursive: true, force: true });
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe('MCP opt-in finish tools gating', () => {
  it('exposes only TOOL_NAMES by default and rejects calls to disabled finish tools clearly', async () => {
    const client = await connectMcp();
    try {
      const names = (await client.listTools()).tools.map((t) => t.name).sort();
      expect(names).toEqual([...TOOL_NAMES].sort());
      for (const n of names) expect(n).not.toMatch(/apply|undo|export|delete|shell|import/);
      for (const optIn of OPT_IN_TOOL_NAMES) expect(names).not.toContain(optIn);
    } finally {
      await client.close();
    }

    const p = await createProject();
    const cases: [string, Record<string, unknown>, RegExp][] = [
      [
        'proposal_apply',
        { projectId: p.id, proposalId: newId('prop') },
        /autoApplyProposals.*MOTION_AUTO_APPLY/,
      ],
      [
        'asset_import',
        { projectId: p.id, path: '/tmp/example.png' },
        /allowAssetImport.*MOTION_ALLOW_ASSET_IMPORT/,
      ],
      ['project_export', { projectId: p.id }, /allowAgentExport.*MOTION_ALLOW_AGENT_EXPORT/],
      [
        'export_status',
        { projectId: p.id, jobId: 'job_missing' },
        /allowAgentExport.*MOTION_ALLOW_AGENT_EXPORT/,
      ],
    ];
    for (const [name, args, pattern] of cases) {
      const { status, json } = await rawMcpCall(name, args);
      expect(status).toBe(200);
      expect(json.result.isError).toBe(true);
      expect(json.result.content[0]?.text).toMatch(pattern);
    }
  });

  it('validates and persists settings via /api/settings/agent-finish', async () => {
    const initial = await app.inject({
      method: 'GET',
      url: '/api/settings/agent-finish',
      headers: { host: '127.0.0.1' },
    });
    expect(initial.json()).toEqual({
      autoApplyProposals: false,
      allowAgentExport: false,
      allowAssetImport: false,
      importRoots: [],
    });
    const bad = await app.inject({
      method: 'PUT',
      url: '/api/settings/agent-finish',
      headers: { host: '127.0.0.1' },
      payload: { importRoots: ['relative/path'] },
    });
    expect(bad.statusCode).toBe(422);
    const updated = await app.inject({
      method: 'PUT',
      url: '/api/settings/agent-finish',
      headers: { host: '127.0.0.1' },
      payload: { autoApplyProposals: true, importRoots: [dataDir] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toEqual({
      autoApplyProposals: true,
      allowAgentExport: false,
      allowAssetImport: false,
      importRoots: [dataDir],
    });
  });
});

describe('proposal_apply and apply-chain', () => {
  it('applies single and chained proposals via MCP when autoApplyProposals is enabled', async () => {
    await writeAgentFinishSettings(dataDir, { autoApplyProposals: true });
    const p = await createProject();
    const client = await connectMcp();
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names).toContain('proposal_apply');
      expect(names).not.toContain('asset_import');
      expect(names).not.toContain('project_export');
      expect(names).not.toContain('export_status');

      const single = await callStructured<{ ok: true; proposal: { id: string } }>(client, 'edit_propose', {
        projectId: p.id,
        expectedRevision: p.revision,
        requestId: newId('req'),
        rationale: 'Single clip',
        commands: [titleCommand(p, 'One', 0)],
      });
      const singleId = single.proposal.id;

      const appliedSingle = await callStructured<{
        ok: true;
        revision: number;
        appliedProposalIds: string[];
      }>(client, 'proposal_apply', { projectId: p.id, proposalId: singleId });
      expect(appliedSingle.ok).toBe(true);
      expect(appliedSingle.appliedProposalIds).toEqual([singleId]);
      expect(appliedSingle.revision).toBe(p.revision + 1);

      const baseRev = appliedSingle.revision;
      const p1 = await callStructured<{ ok: true; proposal: { id: string } }>(client, 'edit_propose', {
        projectId: p.id,
        expectedRevision: baseRev,
        requestId: newId('req'),
        rationale: 'Chain 1',
        commands: [titleCommand(p, 'Two', 60)],
      });
      const p2 = await callStructured<{ ok: true; proposal: { id: string } }>(client, 'edit_propose', {
        projectId: p.id,
        expectedRevision: baseRev,
        baseProposalId: p1.proposal.id,
        requestId: newId('req'),
        rationale: 'Chain 2',
        commands: [titleCommand(p, 'Three', 120)],
      });
      const p3 = await callStructured<{ ok: true; proposal: { id: string } }>(client, 'edit_propose', {
        projectId: p.id,
        expectedRevision: baseRev,
        baseProposalId: p2.proposal.id,
        requestId: newId('req'),
        rationale: 'Chain 3',
        commands: [titleCommand(p, 'Four', 180)],
      });

      const refused = await callStructured<{ ok: false; error: { code: string } }>(client, 'proposal_apply', {
        projectId: p.id,
        proposalId: p3.proposal.id,
        applyChain: false,
      });
      expect(refused.ok).toBe(false);
      expect(refused.error.code).toBe('PROPOSAL_NOT_PENDING');

      const appliedChain = await callStructured<{ ok: true; revision: number; appliedProposalIds: string[] }>(
        client,
        'proposal_apply',
        { projectId: p.id, proposalId: p3.proposal.id, applyChain: true },
      );
      expect(appliedChain.ok).toBe(true);
      expect(appliedChain.appliedProposalIds).toEqual([p1.proposal.id, p2.proposal.id, p3.proposal.id]);
      expect(appliedChain.revision).toBe(baseRev + 3);
      expect(Object.keys((await getProject(p.id)).clips)).toHaveLength(4);
    } finally {
      await client.close();
    }
  });

  it('applies a chain over HTTP POST /api/projects/:id/proposals/:proposalId/apply-chain', async () => {
    const p = await createProject();
    const createProp = async (text: string, start: number, baseProposalId?: string) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/projects/${p.id}/proposals`,
        headers: { host: '127.0.0.1' },
        payload: {
          projectId: p.id,
          expectedRevision: p.revision,
          requestId: newId('req'),
          rationale: text,
          commands: [titleCommand(p, text, start)],
          ...(baseProposalId ? { baseProposalId } : {}),
        },
      });
      expect(res.statusCode).toBe(200);
      return res.json<{ proposal: { id: string } }>().proposal.id;
    };
    const a = await createProp('First', 0);
    const b = await createProp('Second', 60, a);
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/proposals/${b}/apply-chain`,
      headers: { host: '127.0.0.1' },
      payload: { expectedRevision: p.revision, requestId: newId('req') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().appliedProposalIds).toEqual([a, b]);
    expect(res.json().revision).toBe(p.revision + 2);
  });
});

describe('asset_import', () => {
  it('imports image/video/audio from importRoots, deduplicates by sha256, and rejects traversal and escapes', async () => {
    const root = join(dataDir, 'imports');
    const evilSibling = join(dataDir, 'imports-evil');
    const outside = join(dataDir, 'outside');
    await mkdir(root, { recursive: true });
    await mkdir(evilSibling, { recursive: true });
    await mkdir(outside, { recursive: true });

    const pngPath = join(root, 'pixel.png');
    const gifPath = join(root, 'pixel.gif');
    const fakePng = join(root, 'fake.png');
    const outsideFile = join(outside, 'secret.png');
    const siblingFile = join(evilSibling, 'sibling.png');
    const symlinkEscape = join(root, 'escape.png');
    await writeFile(pngPath, PNG_1X1);
    await writeFile(gifPath, GIF_1X1);
    await writeFile(fakePng, 'not actually a png');
    await writeFile(outsideFile, PNG_1X1);
    await writeFile(siblingFile, PNG_1X1);
    await symlink(outsideFile, symlinkEscape);

    const p = await createProject();
    await writeAgentFinishSettings(dataDir, { allowAssetImport: true, importRoots: [] });
    const client = await connectMcp();
    try {
      const emptyRoots = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: pngPath },
      });
      expect(emptyRoots.isError).toBe(true);
      expect(JSON.stringify(emptyRoots)).toMatch(/No importRoots configured/);

      await writeAgentFinishSettings(dataDir, { allowAssetImport: true, importRoots: [root] });

      const imported = await callStructured<{
        asset: { id: string; kind: string; mime: string; width: number; height: number; name: string };
        command: { op: string; asset: { id: string } };
        revision: number;
      }>(client, 'asset_import', { projectId: p.id, path: pngPath, name: 'hero.png' });
      expect(imported.asset).toMatchObject({
        kind: 'image',
        mime: 'image/png',
        width: 1,
        height: 1,
        name: 'hero.png',
      });
      expect(imported.command).toEqual({
        op: 'asset.register',
        asset: imported.asset,
      });
      expect(imported.revision).toBe(p.revision + 1);

      const deduped = await callStructured<{ asset: { id: string }; revision: number }>(
        client,
        'asset_import',
        { projectId: p.id, path: pngPath },
      );
      expect(deduped.asset.id).toBe(imported.asset.id);
      expect(deduped.revision).toBe(imported.revision);

      const gif = await callStructured<{
        asset: { kind: string; mime: string; width: number; height: number };
      }>(client, 'asset_import', { projectId: p.id, path: gifPath });
      expect(gif.asset).toMatchObject({
        kind: 'image',
        mime: 'image/gif',
        width: 1,
        height: 1,
      });

      const fakeRes = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: fakePng },
      });
      expect(fakeRes.isError).toBe(true);

      const traversalRelative = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: '../outside/secret.png' },
      });
      expect(traversalRelative.isError).toBe(true);

      const traversalEmbedded = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: `${root}/../outside/secret.png` },
      });
      expect(traversalEmbedded.isError).toBe(true);
      expect(JSON.stringify(traversalEmbedded)).toMatch(/traversal/i);

      const outsideRes = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: outsideFile },
      });
      expect(outsideRes.isError).toBe(true);
      expect(JSON.stringify(outsideRes)).toMatch(/outside/i);

      const siblingRes = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: siblingFile },
      });
      expect(siblingRes.isError).toBe(true);
      expect(JSON.stringify(siblingRes)).toMatch(/outside/i);

      const symlinkRes = await client.callTool({
        name: 'asset_import',
        arguments: { projectId: p.id, path: symlinkEscape },
      });
      expect(symlinkRes.isError).toBe(true);
      expect(JSON.stringify(symlinkRes)).toMatch(/outside/i);

      if (hasFfmpeg()) {
        const videoPath = join(root, 'clip.mp4');
        const audioPath = join(root, 'tone.wav');
        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=64x64:d=0.5',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            videoPath,
          ],
          { stdio: 'ignore' },
        );
        execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', audioPath], {
          stdio: 'ignore',
        });

        const vid = await callStructured<{ asset: { kind: string; mime: string; length: number } }>(
          client,
          'asset_import',
          { projectId: p.id, path: videoPath },
        );
        expect(vid.asset.kind).toBe('video');
        expect(vid.asset.mime).toBe('video/mp4');
        expect(vid.asset.length).toBeGreaterThan(0);

        const aud = await callStructured<{ asset: { kind: string; mime: string; length: number } }>(
          client,
          'asset_import',
          { projectId: p.id, path: audioPath },
        );
        expect(aud.asset.kind).toBe('audio');
        expect(aud.asset.mime).toBe('audio/wav');
        expect(aud.asset.length).toBeGreaterThan(0);
      }
    } finally {
      await client.close();
    }
  });
});

describe('project_export and export_status', () => {
  it('exposes export tools when allowAgentExport is enabled and waits for completion', async () => {
    await writeAgentFinishSettings(dataDir, { allowAgentExport: true });
    vi.spyOn(RenderEngine.prototype, 'video').mockImplementation(async (_project, _urls, file, progress) => {
      progress(0.5, false);
      await writeFile(file, Buffer.from('fake-mp4-bytes'));
      progress(0.95, true);
    });
    const p = await createProject();
    const client = await connectMcp();
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names).toContain('project_export');
      expect(names).toContain('export_status');
      expect(names).not.toContain('proposal_apply');
      expect(names).not.toContain('asset_import');

      const exported = await callStructured<{
        jobId: string;
        status: string;
        progress: number;
        outputPath?: string;
      }>(client, 'project_export', { projectId: p.id, wait: true, timeoutSeconds: 10 });
      expect(exported.status).toBe('done');
      expect(exported.progress).toBe(1);
      expect(exported.outputPath).toMatch(/\.mp4$/);

      const status = await callStructured<{ jobId: string; status: string; outputPath?: string }>(
        client,
        'export_status',
        { projectId: p.id, jobId: exported.jobId },
      );
      expect(status.jobId).toBe(exported.jobId);
      expect(status.status).toBe('done');

      const missingJob = await client.callTool({
        name: 'export_status',
        arguments: { projectId: p.id, jobId: 'job_nonexistent' },
      });
      expect(missingJob.isError).toBe(true);
    } finally {
      await client.close();
    }
  });
});
