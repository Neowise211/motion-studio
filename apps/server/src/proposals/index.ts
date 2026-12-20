import { join } from 'node:path';
import { type ProviderId, projectTools, type ToolOutputs } from '@motion-studio/agents';
import {
  ApplyProposalBodySchema,
  type EditError,
  newId,
  type Proposal,
  ProposeInputSchema,
  simulate,
  staleRevision,
} from '@motion-studio/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { retainFinished } from '../agents/retention';
import type { RouteModule, ServerContext } from '../context';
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
};
class Proposals {
  readonly items = new Map<string, Proposal>();
  private readonly finished = retainFinished(this.items);
  readonly applying = new Set<string>();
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
    for (const p of [...this.items.values()]) {
      if (p.status !== 'pending') continue;
      const state = await this.ctx.store.get(p.projectId);
      if (!state) this.items.delete(p.id);
      else if (state.project.revision !== p.baseRevision)
        this.update(p, 'stale', staleRevision(p.baseRevision, state.project.revision));
    }
  }
  private persist(projectId: string) {
    const list = prune([...this.items.values()].filter((p) => p.projectId === projectId));
    const keep = new Set(list.map((p) => p.id));
    for (const p of [...this.items.values()])
      if (p.projectId === projectId && !keep.has(p.id)) this.items.delete(p.id);
    void this.disk?.save(projectId, list);
  }
  read(projectId: string, id: string) {
    const p = this.items.get(id);
    return p?.projectId === projectId ? p : undefined;
  }
  update(p: Proposal, status: Proposal['status'], error?: EditError) {
    const proposal = { ...p, status, error };
    this.items.set(p.id, proposal);
    if (status !== 'pending') this.finished(p.id);
    this.persist(p.projectId);
    this.ctx.publish(p.projectId, { type: 'proposal', proposal });
    return proposal;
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
    const state = await this.ctx.store.get(projectId);
    signal.throwIfAborted();
    if (!state) return { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown project.' } };
    if (state.project.revision !== baseRevision)
      return { ok: false, error: staleRevision(baseRevision, state.project.revision) };
    const prepared = await this.ctx.prepare(commands);
    if (!prepared.ok) return prepared;
    const sim = simulate(state.project, commands, prepared.value);
    if (!sim.ok) return sim;
    const proposal = this.update(
      {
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
      },
      'pending',
    );
    scope?.created(proposal.id);
    return { ok: true, proposal };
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
    for (const p of service.items.values()) {
      if (p.projectId !== projectId || p.status !== 'pending' || p.baseRevision >= receipt.revision) continue;
      if (receipt.origin.kind === 'agent' && receipt.origin.proposalId === p.id && service.applying.has(p.id))
        service.update(p, 'applied');
      else service.update(p, 'stale', staleRevision(p.baseRevision, receipt.revision));
    }
  });
  app.addHook('onClose', async () => {
    unsubscribe();
    await service.disk?.flush();
  });
  const path = '/api/projects/:projectId/proposals';
  app.post<{ Params: Params }>(path, async (req, reply) => {
    const result = await service.create(req.body, req.params.projectId, new AbortController().signal);
    if (result.ok) return { proposal: result.proposal };
    return reply.code(result.error.code === 'STALE_REVISION' ? 409 : 422).send({ error: result.error });
  });
  app.get<{ Params: Params }>(path, async (req) => ({
    proposals: [...service.items.values()].filter((p) => p.projectId === req.params.projectId).reverse(),
  }));
  for (const action of ['candidate', 'apply', 'reject']) {
    app.route<{ Params: Params }>({
      method: action === 'candidate' ? 'GET' : 'POST',
      url: `${path}/:proposalId/${action}`,
      async handler(req, reply) {
        const { projectId, proposalId } = req.params;
        const state = await ctx.store.get(projectId);
        const p = service.read(projectId, proposalId);
        if (!state || !p) return failure(reply, 404, 'NOT_FOUND', 'Unknown project or proposal.');
        const { revision } = state.project;
        if (p.status === 'stale' || (p.status === 'pending' && revision !== p.baseRevision)) {
          const error = staleRevision(p.baseRevision, revision);
          if (p.status === 'pending') service.update(p, 'stale', error);
          return reply.code(409).send({ error });
        }
        if (p.status !== 'pending' || service.applying.has(p.id))
          return failure(reply, 409, 'PROPOSAL_NOT_PENDING', 'This proposal is no longer pending.');
        if (action === 'reject') return { proposal: service.update(p, 'rejected') };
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
        service.applying.add(p.id);
        try {
          const result = await ctx.store.commit(
            projectId,
            { projectId, ...body.data, commands: p.commands, label: p.rationale.slice(0, 100) },
            { kind: 'agent', provider: p.provider, proposalId: p.id },
            prepared.value,
          );
          if (!result.ok) {
            if (result.error.code === 'STALE_REVISION' && service.items.get(p.id)?.status === 'pending')
              service.update(p, 'stale', result.error);
            return reply
              .code(result.error.code === 'STALE_REVISION' ? 409 : 422)
              .send({ error: result.error });
          }
          const { receipt, state: after } = result.value;
          return {
            proposal: service.read(projectId, p.id),
            receipt,
            project: after.project,
            canUndo: !!after.past.length,
            canRedo: !!after.future.length,
          };
        } finally {
          service.applying.delete(p.id);
        }
      },
    });
  }
};
