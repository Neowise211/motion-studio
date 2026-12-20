import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { newId } from '@motion-studio/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentTurn, ToolPort } from '../contract';
import { AgentFailure, turnTimeoutFailure } from '../failures';
import { endpoint } from './openai';

type ChatMessage = { role: string; content?: unknown; tool_call_id?: string };
type ChatRequest = { messages: ChatMessage[] };

const chunk = (delta: object, finish: string | null) =>
  `data: ${JSON.stringify({
    id: 'c',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'test',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  while (servers.length) {
    const server = servers.pop();
    if (!server) continue;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function startServer(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

function makeTurn(deadlineMs?: number): AgentTurn {
  return {
    runId: newId('run'),
    projectId: newId('prj'),
    revision: 0,
    prompt: 'Edit the timeline.',
    history: [],
    deadlineMs,
  };
}

function makeTools() {
  const call = vi.fn();
  const tools: ToolPort = { call };
  return {
    call,
    ctx: {
      tools,
      mcp: { url: 'http://127.0.0.1:1/mcp', tokenEnvVar: 'TOKEN', token: 'unused' },
    },
  };
}

async function collect(stream: AsyncIterable<AgentEvent>) {
  const events: AgentEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('turnTimeoutFailure', () => {
  it('formats singular, plural, sub-minute, and missing deadlines safely', () => {
    expect(turnTimeoutFailure(60_000)).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      limitMinutes: 1,
      message: 'The agent reached the turn time limit of 1 minute.',
    });
    expect(turnTimeoutFailure(3 * 60_000)).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      limitMinutes: 3,
      message: 'The agent reached the turn time limit of 3 minutes.',
    });
    expect(turnTimeoutFailure(15 * 60_000)).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      limitMinutes: 15,
      message: 'The agent reached the turn time limit of 15 minutes.',
    });
    expect(turnTimeoutFailure(150)).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      limitMinutes: 1,
      message: 'The agent reached the turn time limit of 1 minute.',
    });
    for (const bad of [undefined, 0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(turnTimeoutFailure(bad)).toMatchObject({
        code: 'TIMEOUT',
        reason: 'deadline',
        message: 'The agent timed out. Retry with a shorter request.',
      });
    }
  });
});

describe('openai-compatible adapter timeouts', () => {
  it('classifies an internal deadline abort as TIMEOUT when the endpoint stalls before headers', async () => {
    const baseURL = await startServer((req) => {
      req.resume();
      // Intentionally stall without responding.
    });
    const controller = new AbortController();
    const { ctx } = makeTools();
    const adapter = endpoint({ baseURL, model: 'test' });
    let caught: unknown;
    try {
      await collect(adapter.run(makeTurn(120), ctx, controller.signal));
    } catch (error) {
      caught = error;
    }
    expect(controller.signal.aborted).toBe(false);
    expect(caught).toBeInstanceOf(AgentFailure);
    expect(caught).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      message: 'The agent reached the turn time limit of 1 minute.',
    });
  });

  it('classifies an internal deadline abort as TIMEOUT when the endpoint stalls mid-stream', async () => {
    const baseURL = await startServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(chunk({ role: 'assistant', content: 'Thinking...' }, null));
      // Intentionally keep the SSE stream open without finishing.
    });
    const controller = new AbortController();
    const { ctx } = makeTools();
    const adapter = endpoint({ baseURL, model: 'test' });
    let caught: unknown;
    try {
      await collect(adapter.run(makeTurn(150), ctx, controller.signal));
    } catch (error) {
      caught = error;
    }
    expect(controller.signal.aborted).toBe(false);
    expect(caught).toBeInstanceOf(AgentFailure);
    expect(caught).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      message: 'The agent reached the turn time limit of 1 minute.',
    });
  });

  it('keeps user Stop distinct from a turn deadline TIMEOUT', async () => {
    const baseURL = await startServer((req) => {
      req.resume();
      // Intentionally stall until aborted.
    });
    const controller = new AbortController();
    const stopReason = new DOMException('User stopped the run.', 'AbortError');
    const timer = setTimeout(() => controller.abort(stopReason), 50);
    const { ctx } = makeTools();
    const adapter = endpoint({ baseURL, model: 'test' });
    let caught: unknown;
    try {
      await collect(adapter.run(makeTurn(5_000), ctx, controller.signal));
    } catch (error) {
      caught = error;
    } finally {
      clearTimeout(timer);
    }
    expect(controller.signal.aborted).toBe(true);
    expect(caught).toBe(stopReason);
    expect(caught).not.toBeInstanceOf(AgentFailure);
  });
});

describe('openai-compatible adapter edit_propose validation', () => {
  it.each([
    [
      'wrong field types',
      (projectId: string) => ({
        projectId,
        expectedRevision: 'zero',
        requestId: newId('req'),
        rationale: 'Bad revision type',
        commands: [],
      }),
      /expectedRevision/i,
    ],
    [
      'missing expectedRevision',
      (projectId: string) => ({
        projectId,
        requestId: newId('req'),
        rationale: 'Missing revision',
        commands: [{ op: 'project.rename', name: 'Renamed' }],
      }),
      /expectedRevision/i,
    ],
    [
      'unknown op',
      (projectId: string) => ({
        projectId,
        expectedRevision: 0,
        requestId: newId('req'),
        rationale: 'Unknown op',
        commands: [{ op: 'clip.explode', id: 'clip_a' }],
      }),
      /commands/i,
    ],
    [
      '3-element bezier tuple',
      (projectId: string) => ({
        projectId,
        expectedRevision: 0,
        requestId: newId('req'),
        rationale: 'Bad bezier tuple',
        commands: [
          {
            op: 'key.set',
            id: 'clip_a',
            channel: 'x',
            key: { at: 0, value: 10, ease: { bezier: [0.1, 0.2, 0.3] } },
          },
        ],
      }),
      /bezier/i,
    ],
  ] as const)(
    'rejects invalid edit_propose (%s) before ToolPort and returns the validation message as tool result',
    async (_label, buildArgs, expectedDetail) => {
      const turn = makeTurn(10_000);
      const requests: ChatRequest[] = [];
      const baseURL = await startServer((req, res) => {
        let body = '';
        req.on('data', (c) => {
          body += c;
        });
        req.on('end', () => {
          const request = JSON.parse(body) as ChatRequest;
          requests.push(request);
          const events =
            requests.length === 1
              ? chunk(
                  {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_bad',
                        type: 'function',
                        function: {
                          name: 'edit_propose',
                          arguments: JSON.stringify(buildArgs(turn.projectId)),
                        },
                      },
                    ],
                  },
                  null,
                ) + chunk({}, 'tool_calls')
              : chunk({ role: 'assistant', content: 'I will fix the input.' }, null) + chunk({}, 'stop');
          res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`${events}data: [DONE]\n\n`);
        });
      });
      const { call, ctx } = makeTools();
      const adapter = endpoint({ baseURL, model: 'test' });
      const events = await collect(adapter.run(turn, ctx, new AbortController().signal));
      expect(call).not.toHaveBeenCalled();
      expect(events).toContainEqual({ kind: 'tool', name: 'edit_propose', ok: false });
      expect(events).toContainEqual({ kind: 'done' });
      expect(requests).toHaveLength(2);
      const toolMessage = requests[1]?.messages.find(
        (m) => m.role === 'tool' && m.tool_call_id === 'call_bad',
      );
      expect(toolMessage).toBeDefined();
      const content =
        typeof toolMessage?.content === 'string' ? toolMessage.content : JSON.stringify(toolMessage?.content);
      expect(content).toContain('Invalid input for tool edit_propose');
      expect(content).toMatch(expectedDetail);
    },
  );
});
