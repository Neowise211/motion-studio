import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CommandSchema, newId } from '@motion-studio/core';
import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { createApp } from '../app';
import type { ServerContext } from '../context';
import { toolPort } from '../proposals';
import { grant, registerMcp } from './index';

it('requires authentication before parsing and revokes grants on abort', async () => {
  const app = Fastify();
  const ctx = { options: { mcpToken: newId('req') }, baseUrl: () => '' } as ServerContext;
  await registerMcp(app, ctx);
  const controller = new AbortController();
  const projectId = newId('prj');
  const tools = toolPort(app, ctx, {
    projectId,
    provider: 'codex',
    runId: newId('run'),
    signal: controller.signal,
    created: () => {},
  });
  const { token } = grant(ctx, tools, controller.signal);
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' };
  try {
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    expect((await fetch(`${base}/mcp`, { method: 'POST', body: 'bad' })).status).toBe(401);
    for (const invalid of [newId('req'), 'short']) {
      const response = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${invalid}` },
      });
      expect(response.status).toBe(401);
    }
    const call = () =>
      fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'timeline_read', arguments: { projectId: newId('prj') } },
        }),
      });
    expect(await (await call()).json()).toMatchObject({ result: { isError: true } });
    controller.abort();
    expect((await call()).status).toBe(401);
  } finally {
    await app.close();
  }
});
it('proxies only proposal tools over stdio and keeps the operator token off editor routes', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-stdio-'));
  const app = await createApp({ dataDir });
  const client = new Client({ name: 'stdio-test', version: '1' });
  try {
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    const path = join(dataDir, 'token');
    if (process.platform !== 'win32') expect((await stat(path)).mode & 0o777).toBe(0o600);
    const token = await readFile(path, 'utf8');
    expect(
      (await fetch(`${base}/api/health`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(403);
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/mcp/stdio.ts'],
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        env: { MOTION_STUDIO_HOME: dataDir, MOTION_STUDIO_PORT: new URL(base).port },
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'attachment_read',
      'catalog_search',
      'components_list',
      'edit_propose',
      'frame_preview',
      'guide_read',
      'image_generate',
      'motion_read',
      'proposal_read',
      'script_storyboard_plan',
      'timeline_read',
      'timeline_summary',
    ]);
    expect(JSON.stringify(tools.find((t) => t.name === 'edit_propose')?.inputSchema)).toContain(
      'prefixItems',
    );
    // Call script_storyboard_plan end-to-end against a real project and confirm it is read-only.
    const created = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Storyboard MCP', preset: '16:9' },
    });
    const projectId = (created.json() as { project: { id: string; revision: number } }).project.id;
    const planResult = await client.callTool({
      name: 'script_storyboard_plan',
      arguments: {
        projectId,
        script: '1. Launch *faster* [2s]\n2. Ship cleanly | Every frame counts',
        presetPalette: 'midnightNeon',
        transitionKind: 'slide',
      },
    });
    expect(planResult.isError).toBeFalsy();
    const plan = planResult.structuredContent as {
      beats: unknown[];
      commands: unknown[];
      totalFrames: number;
      exceedsBatchLimit: boolean;
      summary: string;
    };
    expect(plan.beats).toHaveLength(2);
    expect(plan.exceedsBatchLimit).toBe(false);
    expect(plan.totalFrames).toBeGreaterThan(0);
    expect(plan.summary).toContain('2 scenes');
    for (const cmd of plan.commands) expect(CommandSchema.safeParse(cmd).success).toBe(true);
    const readAfter = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
    expect((readAfter.json() as { project: { revision: number } }).project.revision).toBe(0);
  } finally {
    await client.close();
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
