import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommandSchema, newId, type Project } from '@motion-studio/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-audit-'));
  dirs.push(dataDir);
  const mcpToken = newId('req');
  const app = await createApp({ dataDir, mcpToken });
  const created = await app.inject({
    method: 'POST',
    url: '/api/projects',
    payload: { name: 'Audit HTTP Test', preset: '16:9' },
  });
  expect(created.statusCode).toBe(200);
  const project = created.json().project as Project;
  const videoTrack = project.tracks.find((t) => t.kind === 'video');
  const overlayTrack = project.tracks.find((t) => t.kind === 'overlay');
  if (!videoTrack || !overlayTrack) throw new Error('Missing default tracks');

  const edited = await app.inject({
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
            trackId: videoTrack.id,
            kind: 'motion',
            start: 0,
            length: 90,
            in: 0,
            designDurationInFrames: 90,
            component: { type: 'template', id: 'background' },
            props: { mode: 'solid', color: '#101014' },
            values: {},
            keys: {},
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            trackId: overlayTrack.id,
            kind: 'motion',
            start: 0,
            length: 90,
            in: 0,
            designDurationInFrames: 90,
            component: { type: 'template', id: 'typeText' },
            props: { text: 'Too small', fontSize: 28, color: '#ffffff', transparent: true },
            values: {},
            keys: {},
          },
        },
      ],
    },
  });
  expect(edited.statusCode).toBe(200);
  return { app, projectId: project.id, mcpToken };
}

describe('Audit & Reframe HTTP + MCP', () => {
  it('serves GET /api/projects/:id/audit and POST /api/projects/:id/reframe-plan', async () => {
    const { app, projectId } = await setup();
    try {
      const auditRes = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/audit` });
      expect(auditRes.statusCode).toBe(200);
      const audit = auditRes.json();
      expect(typeof audit.score).toBe('number');
      expect(['A', 'B', 'C', 'D', 'F']).toContain(audit.grade);
      expect(audit.issues.some((i: { category: string }) => i.category === 'typography')).toBe(true);

      const reframeRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/reframe-plan`,
        payload: { targetPreset: '9:16' },
      });
      expect(reframeRes.statusCode).toBe(200);
      const plan = reframeRes.json();
      expect(plan.targetPreset).toBe('9:16');
      expect(plan.commands.length).toBeGreaterThan(0);
      for (const cmd of plan.commands) {
        expect(() => CommandSchema.parse(cmd)).not.toThrow();
      }
    } finally {
      await app.close();
    }
  });

  it('exposes project_audit as an MCP tool over /mcp', async () => {
    const { app, projectId, mcpToken } = await setup();
    try {
      const headers = {
        authorization: `Bearer ${mcpToken}`,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      };
      const listRes = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers,
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      });
      expect(listRes.statusCode).toBe(200);
      const listed = listRes.json() as { result: { tools: { name: string }[] } };
      expect(listed.result.tools.some((t) => t.name === 'project_audit')).toBe(true);

      const callRes = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers,
        payload: {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'project_audit', arguments: { projectId } },
        },
      });
      expect(callRes.statusCode).toBe(200);
      const called = callRes.json() as {
        result: {
          isError?: boolean;
          structuredContent: { score: number; grade: string; issues: { category: string }[] };
        };
      };
      expect(called.result.isError).toBeUndefined();
      expect(called.result.structuredContent.issues.some((i) => i.category === 'typography')).toBe(true);
    } finally {
      await app.close();
    }
  });
});
