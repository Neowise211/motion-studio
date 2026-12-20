import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { type ProviderId, projectTools, ToolError, type ToolOutputs } from '@motion-studio/agents';
import {
  type AnyCommand,
  ApplyProposalBodySchema,
  type EditError,
  newId,
  type Project,
  type Proposal,
  ProposeInputSchema,
  type Receipt,
  simulate,
  staleRevision,
} from '@motion-studio/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { attachmentsFor } from '../agents/attachments';
import type { RouteModule, ServerContext } from '../context';
import { generateImage } from '../image-gen/generate';
import { verifyStoredImage } from '../image-gen/verify';
import { ProposalDisk, prune } from './persist';
import { framePreview } from './preview';

export function failure(reply: FastifyReply, status: number, code: EditError['code'], message: string) {
  return reply.code(status).send({ error: { code, message } });
}
type Scope = {
  projectId: string;
  runId: string;
  provider: ProviderId;
  signal: AbortSignal;
  created: (id: string) => void;
  /** Images the user sent with this message. A run can read only these; absent means none. */
  attachments?: readonly string[];
};
class Proposals {
  readonly items = new Map<string, Proposal>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly dirty = new Set<string>();
  readonly disk?: ProposalDisk;
  constructor(readonly ctx: ServerContext) {
    // Test doubles of the context may have no data directory: then proposals stay in memory.
    if (typeof ctx.dataDir === 'string') this.disk = new ProposalDisk(join(ctx.dataDir, 'projects'));
  }
  /** Reload saved proposals. Pending ones whose project moved on (or vanished) become stale. */
  async load() {
    for (const p of (await this.disk?.loadAll()) ?? []) {
      if (this.items.has(p.id)) continue;
      this.items.set(p.id, p);
    }
    for (const id of new Set([...this.items.values()].map((p) => p.projectId))) {
      const state = await this.ctx.store.get(id);
      if (state) await this.reconcile(id, state.project.revision);
      else for (const p of this.list(id)) this.items.delete(p.id);
    }
  }
  // Serialize the entire read/modify/save operation, including competing apply and reject requests.
  async run<T>(id: string, operation: () => Promise<T>) {
    const task = Promise.resolve(this.pending.get(id)).then(operation);
    const tail = task.then(
      () => {},
      () => {},
    );
    this.pending.set(id, tail);
    try {
      return await task;
    } finally {
      if (this.pending.get(id) === tail) this.pending.delete(id);
    }
  }
  list(id: string) {
    return [...this.items.values()].filter((p) => p.projectId === id);
  }
  read(projectId: string, id: string) {
    const p = this.items.get(id);
    return p?.projectId === projectId ? p : undefined;
  }
  async save(proposal: Proposal) {
    const id = proposal.projectId;
    const current = this.list(id);
    const next = prune(
      this.items.has(proposal.id)
        ? current.map((p) => (p.id === proposal.id ? proposal : p))
        : [...current, proposal],
    );
    await this.disk?.save(id, next);
    this.dirty.delete(id);
    const keep = new Set(next.map((p) => p.id));
    const removedIds = current.filter((p) => !keep.has(p.id)).map((p) => p.id);
    for (const key of removedIds) this.items.delete(key);
    this.items.set(proposal.id, proposal);
    this.ctx.publish(id, { type: 'proposal', proposal, removedIds });
    return proposal;
  }
  // The project is already durable. Invalidate all peers immediately and write one snapshot.
  async reconcile(id: string, revision: number, origin?: Receipt['origin']) {
    const changed = this.list(id).filter(
      (p) => p.status === 'pending' && (origin ? p.baseRevision < revision : p.baseRevision !== revision),
    );
    if (!changed.length) return;
    for (const p of changed) {
      const proposal: Proposal =
        origin?.kind === 'agent' && origin.proposalId === p.id
          ? { ...p, status: 'applied' }
          : { ...p, status: 'stale', error: staleRevision(p.baseRevision, revision) };
      this.items.set(p.id, proposal);
      this.ctx.publish(id, { type: 'proposal', proposal });
    }
    try {
      await this.disk?.save(id, this.list(id));
      this.dirty.delete(id);
    } catch {
      // Retry on the next successful snapshot or close. Restart also checks the durable revision.
      this.dirty.add(id);
    }
  }
  async flush() {
    await Promise.all(this.pending.values());
    for (const id of this.dirty) await this.disk?.save(id, this.list(id));
  }
  async create(
    raw: unknown,
    projectId: string,
    signal: AbortSignal,
    scope?: Scope,
  ): Promise<ToolOutputs['edit_propose']> {
    const parsed = ProposeInputSchema.safeParse(raw);
    if (!parsed.success || parsed.data.projectId !== projectId) {
      const path = parsed.error?.issues[0]?.path;
      return {
        ok: false,
        error: {
          code: 'INVALID_INPUT',
          message: parsed.error?.issues[0]?.message ?? 'Project id mismatch.',
          commandIndex: path?.[0] === 'commands' && typeof path[1] === 'number' ? path[1] : undefined,
        },
      };
    }
    const { commands, rationale, expectedRevision: baseRevision } = parsed.data;
    return this.run<ToolOutputs['edit_propose']>(projectId, async () => {
      const state = await this.ctx.store.get(projectId);
      signal.throwIfAborted();
      if (!state) return { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown project.' } };
      if (state.project.revision !== baseRevision)
        return { ok: false, error: staleRevision(baseRevision, state.project.revision) };
      // `asset.register` is accepted only for media this project already stored (see `image_generate`).
      for (const [commandIndex, command] of commands.entries()) {
        if (command.op !== 'asset.register') continue;
        const problem = await verifyStoredImage(this.ctx.dataDir, projectId, command.asset);
        if (problem) return { ok: false, error: { code: 'INVALID_INPUT', message: problem, commandIndex } };
      }
      const prepared = await this.ctx.prepare(commands);
      if (!prepared.ok) return prepared;
      const sim = simulate(state.project, commands, prepared.value);
      if (!sim.ok) return sim;
      let proposal: Proposal;
      try {
        proposal = await this.save({
          id: newId('prop'),
          projectId,
          provider: scope?.provider ?? 'mcp',
          runId: scope?.runId,
          rationale,
          baseRevision,
          commands,
          status: 'pending',
          changedIds: sim.value.changedIds,
          createdAt: new Date().toISOString(),
        });
      } catch {
        return { ok: false, error: { code: 'INTERNAL', message: 'Could not save proposal.' } };
      }
      scope?.created(proposal.id);
      return { ok: true, proposal };
    });
  }
}
const registries = new WeakMap<ServerContext, Proposals>();
function registry(ctx: ServerContext) {
  let service = registries.get(ctx);
  if (!service) {
    service = new Proposals(ctx);
    registries.set(ctx, service);
  }
  return service;
}

export function toolPort(app: FastifyInstance, ctx: ServerContext, scope?: Scope) {
  const service = registry(ctx);
  function visibleProposal(projectId: string, id: string) {
    const proposal = service.read(projectId, id);
    return !scope || proposal?.runId === scope.runId ? proposal : undefined;
  }
  return projectTools(
    {
      async get(id) {
        const state = await ctx.store.get(id);
        if (!state) throw new Error('Unknown project.');
        return state.project;
      },
      proposal: visibleProposal,
      preview: framePreview(app, ctx, visibleProposal, scope?.signal),
      async generateImage(input, signal) {
        const { projectId, ...body } = input;
        const { asset } = await generateImage(ctx, projectId, body, signal);
        const state = await ctx.store.get(projectId);
        return {
          asset,
          command: { op: 'asset.register', asset },
          revision: state?.project.revision ?? 0,
        };
      },
      ...(typeof ctx.dataDir === 'string'
        ? {
            attachment: (projectId, name) => {
              // Run-scoped ports (chat agents, their MCP grants) see only what was sent with the message.
              // The unscoped operator port keeps project-wide access.
              if (scope && !(scope.attachments ?? []).includes(name))
                throw new ToolError('Unknown attachment name. Use a name from the prompt.');
              return attachmentsFor(ctx.dataDir).read(projectId, name);
            },
          }
        : {}),
      propose: (input, signal) =>
        service.create(
          input,
          input.projectId,
          scope ? AbortSignal.any([scope.signal, signal]) : signal,
          scope,
        ),
    },
    scope?.projectId,
  );
}

type Params = { projectId: string; proposalId: string };
export const registerProposals: RouteModule = async (app, ctx) => {
  const service = registry(ctx);
  await service.load();
  const unsubscribe = ctx.store.onChange((projectId, receipt) => {
    void service.run(projectId, () => service.reconcile(projectId, receipt.revision, receipt.origin));
  });
  app.addHook('onClose', async () => {
    unsubscribe();
    await service.flush();
  });
  const path = '/api/projects/:projectId/proposals';
  app.post<{ Params: Params }>(path, async (req, reply) => {
    const result = await service.create(req.body, req.params.projectId, new AbortController().signal);
    if (result.ok) return { proposal: result.proposal };
    return reply
      .code(result.error.code === 'INTERNAL' ? 500 : result.error.code === 'STALE_REVISION' ? 409 : 422)
      .send({ error: result.error });
  });
  app.get<{ Params: Params }>(path, async (req) => ({
    proposals: service.list(req.params.projectId).reverse(),
  }));
  // "Rebase and apply": a stale proposal is replayed on the current project and applied as one batch (one undo)
  // only when it still simulates and touches none of the ids changed since its base revision. The user asks for it.
  app.post<{ Params: Params }>(`${path}/:proposalId/rebase`, (req, reply) =>
    service.run(req.params.projectId, async () => {
      const { projectId, proposalId } = req.params;
      const state = await ctx.store.get(projectId);
      const p = service.read(projectId, proposalId);
      if (!state || !p) return failure(reply, 404, 'NOT_FOUND', 'Unknown project or proposal.');
      const { revision } = state.project;
      if (p.status !== 'stale' && !(p.status === 'pending' && revision !== p.baseRevision))
        return failure(reply, 409, 'PROPOSAL_NOT_PENDING', 'Only a stale proposal can be rebased.');
      const body = ApplyProposalBodySchema.safeParse(req.body);
      if (!body.success)
        return failure(reply, 422, 'INVALID_INPUT', 'Supply a request id and expected revision.');
      if (body.data.expectedRevision !== revision)
        return reply.code(409).send({ error: staleRevision(body.data.expectedRevision, revision) });
      // Disjointness must be provable: every revision since the base needs its receipt. Otherwise refuse.
      const since = Object.values(state.receipts).filter((r) => r.revision > p.baseRevision);
      if (new Set(since.map((r) => r.revision)).size < revision - p.baseRevision)
        return failure(
          reply,
          409,
          'STALE_REVISION',
          'The project changed too much since this proposal was made to compare safely. Re-read the timeline and propose again.',
        );
      const prepared = await ctx.prepare(p.commands);
      if (!prepared.ok) return reply.code(422).send({ error: prepared.error });
      const sim = simulate(state.project, p.commands, prepared.value);
      if (!sim.ok) return reply.code(422).send({ error: sim.error });
      const changedSince = new Set(since.flatMap((r) => r.changedIds));
      const touched = new Set([
        ...p.changedIds,
        ...sim.value.changedIds,
        ...referencedIds(p.commands, state.project),
      ]);
      const conflictIds = [...touched].filter((id) => changedSince.has(id)).sort();
      if (conflictIds.length) {
        const error = {
          ...staleRevision(p.baseRevision, revision),
          message: `Cannot rebase: this proposal and your later edits both change ${conflictIds.join(', ')}. Re-read the timeline and propose again.`,
        };
        return reply.code(409).send({ error, conflictIds });
      }
      const result = await ctx.store.commit(
        projectId,
        { projectId, ...body.data, commands: p.commands, label: p.rationale.slice(0, 100) },
        { kind: 'agent', provider: p.provider, proposalId: p.id },
        prepared.value,
      );
      if (!result.ok)
        return reply.code(result.error.code === 'STALE_REVISION' ? 409 : 422).send({ error: result.error });
      const { receipt, state: after } = result.value;
      const current = service.read(projectId, p.id) ?? p;
      if (current.status !== 'applied')
        await service.save({ ...current, status: 'applied', error: undefined });
      return {
        proposal: service.read(projectId, p.id),
        receipt,
        project: after.project,
        canUndo: !!after.past.length,
        canRedo: !!after.future.length,
      };
    }),
  );
  // Read-only media of an image that only a pending proposal registers (`image_generate`), for the Player. It
  // works only while the proposal is pending at the project's current revision, and serves just the bytes of
  // an asset.register command that matches the stored file, so apply, reject or a newer revision ends access.
  app.get<{ Params: Params & { assetId: string } }>(
    `${path}/:proposalId/assets/:assetId`,
    async (req, reply) => {
      const { projectId, proposalId, assetId } = req.params;
      const state = await ctx.store.get(projectId);
      const p = service.read(projectId, proposalId);
      if (!state || p?.status !== 'pending' || p.baseRevision !== state.project.revision)
        return failure(reply, 404, 'NOT_FOUND', 'Unknown or inactive proposal.');
      const command = p.commands.find((c) => c.op === 'asset.register' && c.asset.id === assetId);
      if (
        command?.op !== 'asset.register' ||
        (await verifyStoredImage(ctx.dataDir, projectId, command.asset))
      )
        return failure(reply, 404, 'NOT_FOUND', 'Asset not found.');
      return reply
        .type(command.asset.mime)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Cache-Control', 'no-store')
        .send(createReadStream(join(ctx.dataDir, 'projects', projectId, 'media', command.asset.sha256)));
    },
  );
  for (const action of ['candidate', 'apply', 'reject']) {
    app.route<{ Params: Params }>({
      method: action === 'candidate' ? 'GET' : 'POST',
      url: `${path}/:proposalId/${action}`,
      async handler(req, reply) {
        const { projectId, proposalId } = req.params;
        return service.run(projectId, async () => {
          const state = await ctx.store.get(projectId);
          const p = service.read(projectId, proposalId);
          if (!state || !p) return failure(reply, 404, 'NOT_FOUND', 'Unknown project or proposal.');
          const { revision } = state.project;
          if (p.status === 'stale' || (p.status === 'pending' && revision !== p.baseRevision)) {
            const error = staleRevision(p.baseRevision, revision);
            await service.reconcile(projectId, revision);
            return reply.code(409).send({ error });
          }
          if (p.status !== 'pending')
            return failure(reply, 409, 'PROPOSAL_NOT_PENDING', 'This proposal is no longer pending.');
          if (action === 'reject') return { proposal: await service.save({ ...p, status: 'rejected' }) };
          const prepared = await ctx.prepare(p.commands);
          if (!prepared.ok) return reply.code(422).send({ error: prepared.error });
          if (action === 'candidate') {
            const sim = simulate(state.project, p.commands, prepared.value);
            if (!sim.ok) return reply.code(422).send({ error: sim.error });
            return { project: sim.value.project, baseRevision: p.baseRevision };
          }
          const body = ApplyProposalBodySchema.safeParse(req.body);
          if (!body.success)
            return failure(reply, 422, 'INVALID_INPUT', 'Supply a request id and expected revision.');
          if (body.data.expectedRevision !== revision)
            return reply.code(409).send({ error: staleRevision(body.data.expectedRevision, revision) });

          const result = await ctx.store.commit(
            projectId,
            { projectId, ...body.data, commands: p.commands, label: p.rationale.slice(0, 100) },
            { kind: 'agent', provider: p.provider, proposalId: p.id },
            prepared.value,
          );
          if (!result.ok) {
            return reply
              .code(result.error.code === 'STALE_REVISION' ? 409 : 422)
              .send({ error: result.error });
          }
          const { receipt, state: after } = result.value;
          await service.reconcile(projectId, receipt.revision, receipt.origin);
          return {
            proposal: service.read(projectId, p.id),
            receipt,
            project: after.project,
            canUndo: !!after.past.length,
            canRedo: !!after.future.length,
          };
        });
      },
    });
  }
};

// Ids a proposal reads or writes beyond what simulating it changes: destination tracks, clip endpoints, assets,
// generated components, the owning track of an edited clip, and the project itself for a rename. Anything the
// user changed since the base revision that is in this set blocks a rebase.
const REFERENCE_KEYS = new Set(['id', 'ids', 'trackId', 'rightId', 'left', 'right', 'assetId']);
export function referencedIds(commands: readonly AnyCommand[], project: Project) {
  const ids = new Set<string>();
  const walk = (value: unknown, key?: string) => {
    if (typeof value === 'string') {
      if (key && REFERENCE_KEYS.has(key)) ids.add(value);
    } else if (Array.isArray(value)) for (const item of value) walk(item, key);
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(v, k === 'component' ? undefined : k);
  };
  for (const command of commands) {
    walk(command);
    if (command.op === 'project.rename') ids.add(project.id);
    if ('component' in command && command.component.type === 'generated') ids.add(command.component.id);
    if (
      command.op === 'clip.add' &&
      'component' in command.clip &&
      command.clip.component.type === 'generated'
    )
      ids.add(command.clip.component.id);
  }
  for (const id of [...ids]) {
    const clip = project.clips[id];
    if (!clip) continue;
    ids.add(clip.trackId);
    if ('assetId' in clip) ids.add(clip.assetId);
    if ('component' in clip && clip.component.type === 'generated') ids.add(clip.component.id);
  }
  return ids;
}
