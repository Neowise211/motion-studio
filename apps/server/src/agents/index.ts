import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  type AgentAdapter,
  AgentFailure,
  classifyFailure,
  cli,
  type EndpointConfig,
  endpoint,
  mock,
  ToolError,
} from '@motion-studio/agents';
import { ChatBodySchema, newId, type ServerEvent } from '@motion-studio/core';
import { z } from 'zod';
import type { RouteModule, ServerContext } from '../context';
import { grant } from '../mcp';
import { failure, proposalStatuses, toolPort } from '../proposals';
import { readAgentFinishSettings, writeAgentFinishSettings } from '../settings/config';
import { ATTACHMENT_MIME, attachmentsFor, MAX_ATTACHMENT_BYTES } from './attachments';
import { ChatHistory, historyFor } from './history';
import { retainFinished } from './retention';
import { MAX_TURN_MINUTES, MIN_TURN_MINUTES, turnMinutes, writeTurnMinutes } from './settings';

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
  /** Epoch milliseconds when the turn started, and how long it may run. */
  startedAt: number;
  deadlineMs: number;
};
type Params = { projectId: string; runId: string };
export const registerAgents: RouteModule = async (app, ctx) => {
  const options = ctx.options.agents;
  const adapters: AgentAdapter[] = [
    ...(process.env.MOTION_STUDIO_DEV === '1' || process.env.NODE_ENV === 'test' ? [mock] : []),
    cli('codex', options?.codexBin ?? process.env.MOTION_CODEX_BIN),
    cli('claude', options?.claudeBin ?? process.env.MOTION_CLAUDE_BIN),
    endpoint(await settings(ctx)),
  ];
  const runs = new Map<string, { projectId: string; run: Run; cancel: () => void }>();
  const finished = retainFinished(runs);
  const attachments = attachmentsFor(ctx.dataDir);
  const conversations = new ChatHistory(join(ctx.dataDir, 'projects'));
  app.addHook('onClose', async () => {
    for (const entry of runs.values()) entry.cancel();
    await conversations.flush();
  });
  app.get('/api/settings/agent', async () => turnMinutes(ctx));
  app.put('/api/settings/agent', async (req, reply) => {
    const parsed = z
      .strictObject({ agentTurnMinutes: z.number().int().min(MIN_TURN_MINUTES).max(MAX_TURN_MINUTES) })
      .safeParse(req.body);
    if (!parsed.success)
      return failure(
        reply,
        422,
        'INVALID_INPUT',
        `Enter a whole number of minutes from ${MIN_TURN_MINUTES} to ${MAX_TURN_MINUTES}.`,
      );
    await writeTurnMinutes(ctx.dataDir, parsed.data.agentTurnMinutes);
    return turnMinutes(ctx);
  });
  app.get('/api/settings/agent-finish', async () => readAgentFinishSettings(ctx.dataDir));
  app.put('/api/settings/agent-finish', async (req, reply) => {
    const parsed = z
      .strictObject({
        autoApplyProposals: z.boolean().optional(),
        allowAgentExport: z.boolean().optional(),
        allowAssetImport: z.boolean().optional(),
        importRoots: z
          .array(
            z
              .string()
              .max(4096)
              .refine((p) => p.length > 0 && !p.includes('\0') && isAbsolute(p), 'Paths must be absolute.'),
          )
          .max(64)
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return failure(reply, 422, 'INVALID_INPUT', 'Invalid agent finish settings.');
    await writeAgentFinishSettings(ctx.dataDir, parsed.data);
    return readAgentFinishSettings(ctx.dataDir);
  });
  // Reference images for the chat: raw image bytes, stored in the project data dir (not as assets).
  await app.register(async (uploads) => {
    uploads.removeAllContentTypeParsers();
    uploads.addContentTypeParser(
      ATTACHMENT_MIME,
      { parseAs: 'buffer', bodyLimit: MAX_ATTACHMENT_BYTES },
      (_r, body, done) => done(null, body),
    );
    uploads.post<{ Params: { projectId: string }; Querystring: { name?: string }; Body: Buffer }>(
      '/api/projects/:projectId/attachments',
      { bodyLimit: MAX_ATTACHMENT_BYTES },
      async (req, reply) => {
        if (!(await ctx.store.get(req.params.projectId)))
          return failure(reply, 404, 'NOT_FOUND', 'Unknown project.');
        if (!Buffer.isBuffer(req.body))
          return failure(reply, 422, 'INVALID_INPUT', 'Send a PNG, JPEG, WebP or GIF image.');
        try {
          return await attachments.save(req.params.projectId, String(req.query.name ?? 'image'), req.body);
        } catch (error) {
          if (error instanceof ToolError) return failure(reply, 422, 'INVALID_INPUT', error.message);
          throw error;
        }
      },
    );
  });
  // The user removed a draft image before sending: delete it so no agent can read it.
  app.delete<{ Params: { projectId: string; name: string } }>(
    '/api/projects/:projectId/attachments/:name',
    async (req, reply) => {
      if (!(await ctx.store.get(req.params.projectId)))
        return failure(reply, 404, 'NOT_FOUND', 'Unknown project.');
      const removed = await attachments.remove(req.params.projectId, req.params.name);
      return removed
        ? { removed: true }
        : failure(reply, 404, 'NOT_FOUND', 'No unsent attachment with this name.');
    },
  );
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
    const attached = await attachments.info(projectId, parsed.data.attachments ?? []);
    const adapter = adapters.find((a) => a.id === provider);
    if (!adapter) return failure(reply, 422, 'INVALID_INPUT', 'Unknown agent.');
    await attachments.markSent(
      projectId,
      attached.map((a) => a.name),
    );
    await attachments.sweep(projectId);
    const runId = newId('run');
    const deadlineMs = (await turnMinutes(ctx)).minutes * 60_000;
    const finishSettings = await readAgentFinishSettings(ctx.dataDir);
    const earlier = historyFor(await conversations.load(projectId), proposalStatuses(ctx, projectId));
    const run: Run = {
      runId,
      status: 'running',
      text: '',
      proposalIds: [],
      startedAt: Date.now(),
      deadlineMs,
    };
    const controller = new AbortController();
    const { signal } = controller;
    const publish = (event: ServerEvent) => ctx.publish(projectId, event);
    const finish = (status: Exclude<Run['status'], 'running'>, failure?: AgentFailure) => {
      if (run.status !== 'running') return;
      run.status = status;
      finished(runId);
      controller.abort();
      if (failure) {
        const { code, message, reason, httpStatus } = failure;
        app.log.warn({ provider, runId, code, reason, httpStatus }, 'Agent turn failed');
        run.error = message;
        publish({ type: 'chat.error', runId, code, message });
      }
      void conversations
        .append(projectId, {
          runId,
          at: new Date().toISOString(),
          provider,
          prompt,
          text: run.text,
          status,
          proposalIds: run.proposalIds,
          ...(run.error ? { error: run.error } : {}),
        })
        .catch((error) => app.log.warn({ runId, error: String(error) }, 'Could not save chat history'));
      publish({ type: 'chat.done', runId });
    };
    runs.set(runId, { projectId, run, cancel: () => finish('cancelled') });
    const tools = toolPort(app, ctx, {
      projectId,
      provider,
      runId,
      signal,
      attachments: attached.map((a) => a.name),
      finishSettings,
      created(proposalId) {
        run.proposalIds.push(proposalId);
        publish({ type: 'chat.proposal', runId, proposalId });
      },
    });
    async function start(agent: AgentAdapter, revision: number) {
      const timeout = setTimeout(() => finish('error', new AgentFailure('TIMEOUT', 'deadline')), deadlineMs);
      try {
        signal.throwIfAborted();
        const mcp = grant(ctx, tools, signal);
        const turn = {
          runId,
          projectId,
          revision,
          prompt,
          history: earlier,
          deadlineMs,
          attachments: attached,
        };
        const failedTools = new Set<string>();
        for await (const event of agent.run(turn, { tools, mcp }, signal)) {
          signal.throwIfAborted();
          if (event.kind === 'text') {
            run.text += event.delta;
            publish({ type: 'chat.text', runId, delta: event.delta });
          } else if (event.kind === 'tool') {
            if (event.ok === false) failedTools.add(event.name);
            if (event.ok === true) failedTools.delete(event.name);
            publish({ type: 'chat.tool', runId, name: event.name, ok: event.ok });
          } else if (event.kind === 'error') {
            finish('error', new AgentFailure('TOOL_FAILURE', 'tool result'));
            return;
          }
        }
        if (failedTools.size && !run.proposalIds.length)
          finish('error', new AgentFailure('TOOL_FAILURE', 'tool result'));
        else finish('done');
      } catch (error) {
        finish(
          'error',
          provider === 'mock'
            ? new AgentFailure('TOOL_FAILURE', 'tool result')
            : classifyFailure(error, provider === 'openai-compatible'),
        );
      } finally {
        clearTimeout(timeout);
      }
    }
    setImmediate(() => void start(adapter, state.project.revision));
    return { runId };
  });
  app.get<{ Params: { projectId: string } }>(`${path}/history`, async (req, reply) => {
    if (!(await ctx.store.get(req.params.projectId)))
      return failure(reply, 404, 'NOT_FOUND', 'Unknown project.');
    return { turns: await conversations.load(req.params.projectId) };
  });
  // "New conversation": the next turn starts without history.
  app.delete<{ Params: { projectId: string } }>(path, async (req, reply) => {
    if (!(await ctx.store.get(req.params.projectId)))
      return failure(reply, 404, 'NOT_FOUND', 'Unknown project.');
    await conversations.clear(req.params.projectId);
    return { turns: [] };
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
