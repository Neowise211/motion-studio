import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_STEPS } from '@motion-studio/agents';
import { expect, it, vi } from 'vitest';
import { createApp } from '../app';

type Request = { tools?: { function: { name: string; parameters: unknown } }[]; messages: unknown[] };

/** Paths of every array-valued `items` (draft-07 tuples), which strict endpoints reject with HTTP 400. */
function tupleItems(node: unknown, path = '$'): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((v, i) => tupleItems(v, `${path}[${i}]`));
  return Object.entries(node).flatMap(([k, v]) => [
    ...(k === 'items' && Array.isArray(v) ? [`${path}.items`] : []),
    ...tupleItems(v, `${path}.${k}`),
  ]);
}

/**
 * A fake OpenAI-compatible endpoint that validates tool schemas the way xAI does (400 on array-valued `items`) and
 * answers `rounds` times with a timeline_summary tool call before it stops.
 */
async function strictEndpoint(rounds: number) {
  const requests: Request[] = [];
  let projectId = '';
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      const request = JSON.parse(body) as Request;
      requests.push(request);
      const bad = (request.tools ?? []).flatMap((t) => tupleItems(t.function.parameters, t.function.name));
      if (bad.length) {
        res
          .writeHead(400, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: `'items' must be a schema, not an array: ${bad[0]}` }));
        return;
      }
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const call = {
        index: 0,
        id: `call_${requests.length}`,
        type: 'function',
        function: { name: 'timeline_summary', arguments: JSON.stringify({ projectId }) },
      };
      const events =
        requests.length <= rounds
          ? chunk({ role: 'assistant', tool_calls: [call] }, null) + chunk({}, 'tool_calls')
          : chunk({ role: 'assistant', content: 'Done.' }, null) + chunk({}, 'stop');
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`${events}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  return {
    requests,
    baseURL,
    setProject: (id: string) => {
      projectId = id;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function runChat(rounds: number) {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-endpoint-schema-'));
  const endpoint = await strictEndpoint(rounds);
  const app = await createApp({ dataDir, agents: { openai: { baseURL: endpoint.baseURL, model: 'test' } } });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    const projectId = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Schema', preset: '16:9' } })
    ).json().project.id;
    endpoint.setProject(projectId);
    const { runId } = (
      await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/chat`,
        payload: { provider: 'openai-compatible', prompt: 'Look at the timeline.' },
      })
    ).json();
    const run = await vi.waitFor(
      async () => {
        const current = (await app.inject(`/api/projects/${projectId}/chat/${runId}`)).json();
        expect(current.status).not.toBe('running');
        return current as { status: string; error: string };
      },
      { timeout: 10_000, interval: 25 },
    );
    return { run, requests: endpoint.requests };
  } finally {
    await app.close();
    endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

it('sends draft 2020-12 tool schemas that a strict endpoint accepts (no array-valued items)', async () => {
  const { run, requests } = await runChat(1);
  expect(run.status).toBe('done');
  const tools = requests[0]?.tools ?? [];
  expect(tools.map((t) => t.function.name)).toContain('edit_propose');
  expect(tools.flatMap((t) => tupleItems(t.function.parameters, t.function.name))).toEqual([]);
  // The bezier easing tuple is still described exactly, as prefixItems.
  expect(JSON.stringify(tools)).toContain('prefixItems');
});

it('lets one turn make more tool calls than the old cap of 8', async () => {
  const { run, requests } = await runChat(12);
  expect(run.status).toBe('done');
  expect(requests.length).toBe(13);
  expect(MAX_STEPS).toBeGreaterThanOrEqual(100);
});
