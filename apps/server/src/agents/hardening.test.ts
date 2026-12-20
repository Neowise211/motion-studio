import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@motion-studio/core';
import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { retainFinished } from './retention';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it('retains only the 200 latest completions and leaves active entries alone', () => {
  const items = new Map<string, number>();
  const finish = retainFinished(items);
  items.set('pending', 0);
  items.set('slow', 0);
  for (let i = 0; i < 205; i++) {
    items.set(String(i), i);
    finish(String(i));
  }
  finish('slow');
  expect(items.size).toBe(201);
  expect([...items.keys()].slice(0, 3)).toEqual(['pending', 'slow', '6']);
});
it.each([
  ['production', '0', false],
  ['production', '1', true],
  ['test', '0', true],
] as const)('gates mock discovery and runs with NODE_ENV=%s DEV=%s', async (mode, dev, enabled) => {
  vi.stubEnv('NODE_ENV', mode);
  vi.stubEnv('MOTION_STUDIO_DEV', dev);
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-gate-'));
  const bin = join(dataDir, 'missing');
  const app = await createApp({ dataDir, agents: { codexBin: bin, claudeBin: bin } });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { agents } = (await app.inject('/api/agents')).json();
    expect(agents.some((a: { id: string }) => a.id === 'mock')).toBe(enabled);
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Gate', preset: '16:9' } })
    ).json();
    const run = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/chat`,
      payload: { provider: 'mock', prompt: 'Make an intro' },
    });
    expect(run.statusCode).toBe(enabled ? 200 : 422);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
it.each([
  [401, 'NOT_SIGNED_IN', /sign in/i],
  [504, 'TIMEOUT', /timed out/i],
  [500, 'ENDPOINT_ERROR', /endpoint failed/i],
  [200, 'TOOL_FAILURE', /tool failed/i],
] as const)('redacts HTTP %i errors in logs, status and SSE', async (status, code, message) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-redact-'));
  const apiKey = newId('req');
  const server = createServer((req, res) => {
    req.resume();
    if (status === 200) {
      const chunk = (delta: object, finish_reason: string | null) =>
        `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'test', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      const call = {
        index: 0,
        id: 'call_1',
        type: 'function',
        function: { name: 'timeline_read', arguments: JSON.stringify({ projectId: newId('prj') }) },
      };
      res
        .writeHead(200, { 'content-type': 'text/event-stream' })
        .end(
          `${chunk({ role: 'assistant', tool_calls: [call] }, null) + chunk({}, 'tool_calls')}data: [DONE]\n\n`,
        );
      return;
    }
    res
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify({ error: { message: apiKey } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const app = await createApp({ dataDir, agents: { openai: { apiKey, baseURL, model: 'test' } } });
  const log = vi.spyOn(app.log, 'warn');
  try {
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    const { project } = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'Redaction', preset: '9:16' },
      })
    ).json();
    const path = `/api/projects/${project.id}`;
    const stream = await fetch(`${base + path}/events`, { signal: AbortSignal.timeout(12_000) });
    const reader = stream.body?.getReader();
    if (!reader) throw new Error('Missing event stream');
    const { runId } = (
      await app.inject({
        method: 'POST',
        url: `${path}/chat`,
        payload: { provider: 'openai-compatible', prompt: 'Read timeline' },
      })
    ).json();
    let events = '';
    while (!events.includes('chat.done')) {
      const chunk = await reader.read();
      if (chunk.done) break;
      events += new TextDecoder().decode(chunk.value);
    }
    await reader.cancel();
    const run = (await app.inject(`${path}/chat/${runId}`)).json();
    expect(run.error).toMatch(message);
    expect(events).toContain('"type":"chat.error"');
    expect(events).toContain(code);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ code, httpStatus: status === 200 ? undefined : status }),
      expect.any(String),
    );
    expect(JSON.stringify([events, run, log.mock.calls])).not.toContain(apiKey);
  } finally {
    await app.close();
    server.closeAllConnections();
    server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
