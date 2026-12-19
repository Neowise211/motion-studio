import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { createApp } from '../app';

it('keeps runs scoped to their project and cancels a streaming endpoint request', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-chat-'));
  const apiKey = newId('req');
  let ready: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const server = createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.flushHeaders();
    ready();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const app = await createApp({ dataDir, agents: { openai: { baseURL, model: 'test', apiKey } } });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    const project = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Test', preset: '16:9' },
    });
    const path = `/api/projects/${project.json().project.id}/chat`;
    const response = await app.inject({
      method: 'POST',
      url: path,
      payload: { provider: 'openai-compatible', prompt: 'Read the timeline' },
    });
    const { runId } = response.json();
    await started;
    expect((await app.inject(`/api/projects/${newId('prj')}/chat/${runId}`)).statusCode).toBe(404);
    const cancel = await app.inject({ method: 'POST', url: `${path}/${runId}/cancel` });
    expect(cancel.json().status).toBe('cancelled');
    const status = await app.inject(`${path}/${runId}`);
    expect(status.json()).toMatchObject({ status: 'cancelled', proposalIds: [] });
    expect(status.body).not.toContain(apiKey);
  } finally {
    await app.close();
    server.closeAllConnections();
    server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
