import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type AgentAdapter, cli, type EndpointConfig, endpoint, mock } from '@motion-studio/agents';
import { ChatBodySchema, newId, type ServerEvent } from '@motion-studio/core';
import { z } from 'zod';
import type { RouteModule, ServerContext } from '../context';
import { grant } from '../mcp';
import { failure, toolPort } from '../proposals';

async function settings(ctx: ServerContext): Promise<EndpointConfig | undefined> {
  const configured = ctx.options.agents?.openai;
  if (configured) return configured;
  const {
    MOTION_OPENAI_BASE_URL: baseURL,
    MOTION_OPENAI_MODEL: model,
    MOTION_OPENAI_API_KEY: apiKey,
  } = process.env;
  // Never forward credentials from one configuration to a different destination.
  if (baseURL || model || apiKey) return baseURL && model ? { baseURL, model, apiKey } : undefined;
  const file = join(ctx.dataDir, 'config.json');
  try {
    if (process.platform !== 'win32' && (await stat(file)).mode & 0o077) return;
    const data = JSON.parse(await readFile(file, 'utf8'));
    return z
      .object({ baseURL: z.string(), model: z.string(), apiKey: z.string().optional() })
      .parse(data.openai ?? data);
  } catch {
    return;
  }
}

type Run = {
  runId: string;
  status: 'running' | 'done' | 'cancelled' | 'error';
  text: string;
  proposalIds: string[];
  error?: string;
};
type Params = { projectId: string; runId: string };
export const registerAgents: RouteModule = async (app, ctx) => {
  const options = ctx.options.agents;
  const adapters: AgentAdapter[] = [
    mock,
    cli('codex', options?.codexBin ?? process.env.MOTION_CODEX_BIN),
    cli('claude', options?.claudeBin ?? process.env.MOTION_CLAUDE_BIN),
    endpoint(await settings(ctx)),
  ];
  const runs = new Map<string, { projectId: string; run: Run; cancel: () => void }>();
  app.addHook('onClose', async () => {
    for (const entry of runs.values()) entry.cancel();
  });
  app.get('/api/agents', async () => ({
    agents: await Promise.all(
      adapters.map(async (a) => ({ id: a.id, label: a.label, ...(await a.probe()) })),
    ),
  }));
  const path = '/api/projects/:projectId/chat';
  app.post<{ Params: Params }>(path, async (req, reply) => {
    const parsed = ChatBodySchema.safeParse(req.body);
    if (!parsed.success) return failure(reply, 422, 'INVALID_INPUT', 'Choose an agent and enter a prompt.');
    const { projectId } = req.params;
    const state = await ctx.store.get(projectId);
    if (!state) return failure(reply, 404, 'NOT_FOUND', 'Unknown project.');
    const { provider, prompt } = parsed.data;
    const adapter = adapters.find((a) => a.id === provider);
    if (!adapter) return failure(reply, 422, 'INVALID_INPUT', 'Unknown agent.');
    const runId = newId('run');
    const run: Run = { runId, status: 'running', text: '', proposalIds: [] };
    const controller = new AbortController();
    const { signal } = controller;
    const publish = (event: ServerEvent) => ctx.publish(projectId, event);
    const finish = (status: Run['status'], message?: string) => {
      if (run.status !== 'running') return;
      run.status = status;
      controller.abort();
      if (message) {
        run.error = message;
        publish({ type: 'chat.error', runId, code: 'AGENT_ERROR', message });
      }
      publish({ type: 'chat.done', runId });
    };
    runs.set(runId, { projectId, run, cancel: () => finish('cancelled') });
    const tools = toolPort(ctx, {
      projectId,
      provider,
      runId,
      signal,
      created(proposalId) {
        run.proposalIds.push(proposalId);
        publish({ type: 'chat.proposal', runId, proposalId });
      },
    });
    async function start(agent: AgentAdapter, revision: number) {
      const timeout = setTimeout(() => finish('error', 'Agent timed out.'), 180000);
      try {
        signal.throwIfAborted();
        const mcp = grant(ctx, tools, signal);
        const turn = { runId, projectId, revision, prompt, history: [] };
        for await (const event of agent.run(turn, { tools, mcp }, signal)) {
          signal.throwIfAborted();
          if (event.kind === 'text') {
            run.text += event.delta;
            publish({ type: 'chat.text', runId, delta: event.delta });
          } else if (event.kind === 'tool')
            publish({ type: 'chat.tool', runId, name: event.name, ok: event.ok });
          else if (event.kind === 'error') finish('error', event.message);
        }
        finish('done');
      } catch {
        finish('error', 'Agent could not complete this turn. Check configuration and sign-in.');
      } finally {
        clearTimeout(timeout);
      }
    }
    setImmediate(() => void start(adapter, state.project.revision));
    return { runId };
  });
  for (const cancel of [false, true]) {
    app.route<{ Params: Params }>({
      method: cancel ? 'POST' : 'GET',
      url: `${path}/:runId${cancel ? '/cancel' : ''}`,
      async handler(req, reply) {
        const entry = runs.get(req.params.runId);
        if (!entry || entry.projectId !== req.params.projectId)
          return failure(reply, 404, 'NOT_FOUND', 'Unknown chat run.');
        if (cancel) entry.cancel();
        return entry.run;
      },
    });
  }
};
