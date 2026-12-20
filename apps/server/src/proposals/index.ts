import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import {
  disabledOptInToolMessage,
  type ExportToolResult,
  type ProviderId,
  projectTools,
  ToolError,
  type ToolOutputs,
} from '@motion-studio/agents';
import {
  type AnyCommand,
  ApplyProposalBodySchema,
  type EditError,
  newId,
  type Project,
  type ProjectState,
  type Proposal,
  ProposeInputSchema,
  type Receipt,
  type Result,
  simulate,
  staleRevision,
} from '@motion-studio/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { attachmentsFor } from '../agents/attachments';
import { importLocalAsset } from '../assets/routes';
import type { RouteModule, ServerContext } from '../context';
import { HttpError } from '../http/errors';
import { generateImage } from '../image-gen/generate';
import { verifyStoredImage } from '../image-gen/verify';
import type { DiskStore } from '../projects/store';
import { type ExportStatus, getExportStatus, startExport } from '../render';
import { type AgentFinishSettings, readAgentFinishSettings } from '../settings/config';
import { layoutHints } from './hints';
import { ProposalDisk, prune } from './persist';
import { framePreview } from './preview';

export function failure(reply: FastifyReply, status: number, code: EditError['code'], message: string) {
  return reply.code(status).send({ error: { code, message } });
}
/** Longest chain of stacked proposals. The store keeps 50 proposals per project, so a chain must fit. */
export const MAX_CHAIN = 40;
type Scope = {
  projectId: string;
  runId: string;
  provider: ProviderId;
  signal: AbortSignal;
  created: (id: string) => void;
  /** Images the user sent with this message. A run can read only these; absent means none. */
  attachments?: readonly string[];
  /** Optional snapshot of opt-in finish settings passed by the agent runner. */
  finishSettings?: AgentFinishSettings;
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
  // Proposals stacked on a proposal that was just applied stay valid: they are rebased onto the new revision.
  async reconcile(id: string, revision: number, origin?: Receipt['origin']) {
    const changed = this.list(id).filter(
      (p) => p.status === 'pending' && (origin ? p.baseRevision < revision : p.baseRevision !== revision),
    );
    if (!changed.length) return;
    const appliedId = origin?.kind === 'agent' ? origin.proposalId : undefined;
    // Decide before changing anything: rebasing a child clears its link, which a grandchild still walks.
    const links = new Map(this.list(id).map((p) => [p.id, p.baseProposalId]));
    const builtOnApplied = (p: Proposal) => {
      for (let c = p.baseProposalId, n = 0; c && n <= MAX_CHAIN; n++) {
        if (c === appliedId) return true;
        c = links.get(c);
      }
      return false;
    };
    const rebase = new Set(changed.filter((p) => appliedId && builtOnApplied(p)).map((p) => p.id));
    for (const p of changed) {
      let proposal: Proposal;
      if (appliedId && p.id === appliedId) proposal = { ...p, status: 'applied' };
      else if (rebase.has(p.id)) {
        const { baseProposalId, ...rest } = p;
        proposal = {
          ...rest,
          baseRevision: revision,
          ...(baseProposalId === appliedId ? {} : { baseProposalId }),
        };
      } else proposal = { ...p, status: 'stale', error: staleRevision(p.baseRevision, revision) };
      this.items.set(p.id, proposal);
      this.ctx.publish(id, { type: 'proposal', proposal });
    }
    await this.persist(id);
  }
  private async persist(id: string) {
    try {
      await this.disk?.save(id, this.list(id));
      this.dirty.delete(id);
    } catch {
      // Retry on the next successful snapshot or close. Restart also checks the durable revision.
      this.dirty.add(id);
    }
  }
  /** Marks every pending proposal stacked (directly or not) on `rootId` stale. */
  async staleDependants(projectId: string, rootId: string, message: string) {
    const dead = new Set([rootId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of this.list(projectId)) {
        if (p.status !== 'pending' || !p.baseProposalId || !dead.has(p.baseProposalId) || dead.has(p.id))
          continue;
        dead.add(p.id);
        grew = true;
        const proposal: Proposal = {
          ...p,
          status: 'stale',
          error: { code: 'PROPOSAL_NOT_PENDING', message },
        };
        this.items.set(p.id, proposal);
        this.ctx.publish(projectId, { type: 'proposal', proposal });
      }
    }
    if (dead.size > 1) await this.persist(projectId);
  }
  /**
   * The pending proposals `startId` builds on, oldest first (including `startId`). Every one must be pending,
   * from the same project (and run, for an agent) and made against the current revision.
   */
  bases(projectId: string, startId: string, revision: number, runId?: string): Result<Proposal[]> {
    const chain: Proposal[] = [];
    for (let id: string | undefined = startId; id; ) {
      const p = this.read(projectId, id);
      if (!p || (runId !== undefined && p.runId !== runId))
        return {
          ok: false,
          error: {
            code: 'NOT_FOUND',
            message: `Unknown base proposal ${id}. Use a pending proposal of this chat.`,
          },
        };
      if (p.status !== 'pending')
        return {
          ok: false,
          error: {
            code: 'PROPOSAL_NOT_PENDING',
            message: `Base proposal ${id} is ${p.status}. Read the timeline again and propose without baseProposalId.`,
          },
        };
      if (chain.length >= MAX_CHAIN)
        return {
          ok: false,
          error: {
            code: 'INVALID_INPUT',
            message: `A chain holds at most ${MAX_CHAIN} proposals. Ask the user to apply some first.`,
          },
        };
      if (p.baseRevision !== revision) return { ok: false, error: staleRevision(p.baseRevision, revision) };
      chain.unshift(p);
      id = p.baseProposalId;
    }
    return { ok: true, value: chain };
  }
  /** Simulates the proposals in order on `project`: the project after them and the last one's changedIds. */
  async stack(
    project: Project,
    chain: { id: string; commands: Proposal['commands'] }[],
  ): Promise<Result<{ project: Project; changedIds: string[] }>> {
    let current = project;
    let changedIds: string[] = [];
    for (const [i, item] of chain.entries()) {
      const prepared = await this.ctx.prepare(item.commands);
      if (!prepared.ok) return prepared;
      const sim = simulate(current, item.commands, prepared.value);
      if (!sim.ok)
        return i === chain.length - 1
          ? sim
          : {
              ok: false,
              error: {
                ...sim.error,
                message: `Base proposal ${item.id} no longer applies: ${sim.error.message}`,
              },
            };
      current = sim.value.project;
      changedIds = sim.value.changedIds;
    }
    return { ok: true, value: { project: current, changedIds } };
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
    const { commands, rationale, expectedRevision: baseRevision, baseProposalId } = parsed.data;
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
      let chain: Proposal[] = [];
      if (baseProposalId) {
        const found = this.bases(projectId, baseProposalId, baseRevision, scope?.runId);
        if (!found.ok) return found;
        chain = found.value;
        // The new proposal is one more link.
        if (chain.length >= MAX_CHAIN)
          return {
            ok: false,
            error: {
              code: 'INVALID_INPUT',
              message: `A chain holds at most ${MAX_CHAIN} proposals. Ask the user to apply some first.`,
            },
          };
      }
      const sim = await this.stack(state.project, [...chain, { id: 'new', commands }]);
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
          ...(baseProposalId ? { baseProposalId } : {}),
          commands,
          status: 'pending',
          changedIds: sim.value.changedIds,
          createdAt: new Date().toISOString(),
        });
      } catch {
        return { ok: false, error: { code: 'INTERNAL', message: 'Could not save proposal.' } };
      }
      scope?.created(proposal.id);
      const hints = layoutHints(sim.value.project, sim.value.changedIds);
      return { ok: true, proposal, ...(hints.length > 0 ? { hints } : {}) };
    });
  }
  async applyProposal(
    projectId: string,
    proposalId: string,
    body: { expectedRevision: number; requestId: string },
    allowChain: boolean,
    runId?: string,
  ): Promise<
    | {
        ok: true;
        proposal: Proposal;
        appliedProposalIds: string[];
        receipt: Receipt;
        state: ProjectState;
      }
    | { ok: false; status: number; error: EditError }
  > {
    return this.run(projectId, async () => {
      const state = await this.ctx.store.get(projectId);
      const p = this.read(projectId, proposalId);
      if (!state || !p || (runId !== undefined && p.runId !== runId))
        return {
          ok: false,
          status: 404,
          error: { code: 'NOT_FOUND', message: 'Unknown project or proposal.' },
        };
      const { revision } = state.project;
      if (p.status === 'stale' || (p.status === 'pending' && revision !== p.baseRevision)) {
        const error = staleRevision(p.baseRevision, revision);
        await this.reconcile(projectId, revision);
        return { ok: false, status: 409, error };
      }
      if (p.status !== 'pending')
        return {
          ok: false,
          status: 409,
          error: { code: 'PROPOSAL_NOT_PENDING', message: 'This proposal is no longer pending.' },
        };
      if (body.expectedRevision !== revision)
        return { ok: false, status: 409, error: staleRevision(body.expectedRevision, revision) };

      let targets: Proposal[] = [p];
      if (p.baseProposalId) {
        const found = this.bases(projectId, p.id, revision, runId);
        if (!found.ok) {
          const { error } = found;
          await this.save({ ...p, status: 'stale', error });
          return { ok: false, status: error.code === 'STALE_REVISION' ? 409 : 422, error };
        }
        if (!allowChain) {
          return {
            ok: false,
            status: 409,
            error: {
              code: 'PROPOSAL_NOT_PENDING',
              message: `Apply proposal ${(found.value[0] as Proposal).id} first: this one builds on it. Proposals in a chain are applied in order.`,
            },
          };
        }
        targets = found.value;
      }

      // Pre-validate and compile the entire chain before committing the first proposal.
      const preparedList: Awaited<ReturnType<ServerContext['prepare']>>[] = [];
      for (const item of targets) {
        const prepared = await this.ctx.prepare(item.commands);
        if (!prepared.ok) return { ok: false, status: 422, error: prepared.error };
        preparedList.push(prepared);
      }
      if (targets.length > 1) {
        const sim = await this.stack(state.project, targets);
        if (!sim.ok) return { ok: false, status: 422, error: sim.error };
      }

      const appliedProposalIds: string[] = [];
      let currentRevision = revision;
      let lastReceipt!: Receipt;
      let lastState!: ProjectState;
      for (let i = 0; i < targets.length; i++) {
        const item = targets[i] as Proposal;
        const prepared = preparedList[i];
        if (!prepared?.ok)
          return { ok: false, status: 422, error: { code: 'INTERNAL', message: 'Preparation failed.' } };
        const result = await this.ctx.store.commit(
          projectId,
          {
            projectId,
            requestId: i === 0 ? body.requestId : newId('req'),
            expectedRevision: currentRevision,
            commands: item.commands,
            label: item.rationale.slice(0, 100),
          },
          { kind: 'agent', provider: item.provider, proposalId: item.id },
          prepared.value,
        );
        if (!result.ok)
          return {
            ok: false,
            status: result.error.code === 'STALE_REVISION' ? 409 : 422,
            error: result.error,
          };
        lastReceipt = result.value.receipt;
        lastState = result.value.state;
        currentRevision = lastReceipt.revision;
        appliedProposalIds.push(item.id);
        await this.reconcile(projectId, currentRevision, lastReceipt.origin);
      }

      return {
        ok: true,
        proposal: this.read(projectId, p.id) ?? { ...p, status: 'applied' },
        appliedProposalIds,
        receipt: lastReceipt,
        state: lastState,
      };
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

/** Final proposal statuses of a project, for the chat history. */
export function proposalStatuses(ctx: ServerContext, projectId: string) {
  return new Map(
    registry(ctx)
      .list(projectId)
      .map((p) => [p.id, p.status]),
  );
}

function formatExportStatus(status: ExportStatus): ExportToolResult {
  return {
    jobId: status.jobId,
    status: status.phase,
    progress: status.progress,
    ...(status.outputPath ? { outputPath: status.outputPath } : {}),
    ...(status.error ? { error: status.error } : {}),
  };
}

const EXPORT_TERMINAL = new Set<ExportStatus['phase']>(['done', 'error', 'cancelled']);

async function sleepAbortable(ms: number, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function toolPort(app: FastifyInstance, ctx: ServerContext, scope?: Scope) {
  const service = registry(ctx);
  function visibleProposal(projectId: string, id: string) {
    const proposal = service.read(projectId, id);
    return !scope || proposal?.runId === scope.runId ? proposal : undefined;
  }
  const finishSettings = () =>
    scope?.finishSettings ? Promise.resolve(scope.finishSettings) : readAgentFinishSettings(ctx.dataDir);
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
      async applyProposal(input, signal) {
        const settings = await finishSettings();
        if (!settings.autoApplyProposals) throw new ToolError(disabledOptInToolMessage('proposal_apply'));
        signal.throwIfAborted();
        const state = await ctx.store.get(input.projectId);
        if (!state) throw new ToolError('Unknown project.');
        const result = await service.applyProposal(
          input.projectId,
          input.proposalId,
          { expectedRevision: state.project.revision, requestId: newId('req') },
          input.applyChain,
          scope?.runId,
        );
        if (!result.ok) return { ok: false, error: result.error };
        return {
          ok: true,
          revision: result.receipt.revision,
          appliedProposalIds: result.appliedProposalIds,
          proposal: result.proposal,
        };
      },
      async importAsset(input, signal) {
        const settings = await finishSettings();
        if (!settings.allowAssetImport) throw new ToolError(disabledOptInToolMessage('asset_import'));
        signal.throwIfAborted();
        const store = ctx.store as Partial<DiskStore>;
        if (typeof store.registerAsset !== 'function' || typeof store.directory !== 'function')
          throw new ToolError('Asset import unavailable.');
        return importLocalAsset(store as DiskStore, input.projectId, input.path, settings.importRoots, {
          name: input.name,
        });
      },
      async exportProject(input, signal) {
        const settings = await finishSettings();
        if (!settings.allowAgentExport) throw new ToolError(disabledOptInToolMessage('project_export'));
        signal.throwIfAborted();
        const state = await ctx.store.get(input.projectId);
        if (!state) throw new ToolError('Unknown project.');
        let jobId: string;
        try {
          ({ jobId } = await startExport(ctx, input.projectId, {
            expectedRevision: state.project.revision,
            requestId: newId('req'),
          }));
        } catch (error) {
          if (error instanceof HttpError) throw new ToolError(error.message);
          throw error;
        }
        let status = getExportStatus(ctx, input.projectId, jobId);
        if (!status) throw new ToolError('Export job failed to start.');
        if (input.wait) {
          const deadline = Date.now() + input.timeoutSeconds * 1000;
          const combined = scope ? AbortSignal.any([scope.signal, signal]) : signal;
          while (!EXPORT_TERMINAL.has(status.phase) && Date.now() < deadline) {
            await sleepAbortable(Math.min(100, Math.max(10, deadline - Date.now())), combined);
            const next = getExportStatus(ctx, input.projectId, jobId);
            if (!next) throw new ToolError('Export job disappeared.');
            status = next;
          }
        }
        return formatExportStatus(status);
      },
      async exportStatus(input, signal) {
        const settings = await finishSettings();
        if (!settings.allowAgentExport) throw new ToolError(disabledOptInToolMessage('export_status'));
        signal.throwIfAborted();
        const status = getExportStatus(ctx, input.projectId, input.jobId);
        if (!status) throw new ToolError('Unknown export job.');
        return formatExportStatus(status);
      },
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
      if (!state) return failure(reply, 404, 'NOT_FOUND', 'Unknown or inactive proposal.');
      // The same validated chain the candidate simulates: this proposal and every pending base it builds on,
      // all at the current revision. Anything applied, rejected, stale, unknown or foreign ends access.
      const chain = service.bases(projectId, proposalId, state.project.revision);
      if (!chain.ok) return failure(reply, 404, 'NOT_FOUND', 'Unknown or inactive proposal.');
      let command: Extract<Proposal['commands'][number], { op: 'asset.register' }> | undefined;
      for (const item of [...chain.value].reverse()) {
        const found = item.commands.find((c) => c.op === 'asset.register' && c.asset.id === assetId);
        if (found?.op === 'asset.register') {
          command = found;
          break;
        }
      }
      if (!command || (await verifyStoredImage(ctx.dataDir, projectId, command.asset)))
        return failure(reply, 404, 'NOT_FOUND', 'Asset not found.');
      return reply
        .type(command.asset.mime)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Cache-Control', 'no-store')
        .send(createReadStream(join(ctx.dataDir, 'projects', projectId, 'media', command.asset.sha256)));
    },
  );
  for (const action of ['apply', 'apply-chain'] as const) {
    app.post<{ Params: Params }>(`${path}/:proposalId/${action}`, async (req, reply) => {
      const { projectId, proposalId } = req.params;
      const body = ApplyProposalBodySchema.safeParse(req.body);
      if (!body.success)
        return failure(reply, 422, 'INVALID_INPUT', 'Supply a request id and expected revision.');
      const result = await service.applyProposal(projectId, proposalId, body.data, action === 'apply-chain');
      if (!result.ok) return reply.code(result.status).send({ error: result.error });
      return {
        proposal: result.proposal,
        appliedProposalIds: result.appliedProposalIds,
        revision: result.receipt.revision,
        receipt: result.receipt,
        project: result.state.project,
        canUndo: !!result.state.past.length,
        canRedo: !!result.state.future.length,
      };
    });
  }
  for (const action of ['candidate', 'reject']) {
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
          if (action === 'reject') {
            const rejected = await service.save({ ...p, status: 'rejected' });
            await service.staleDependants(
              projectId,
              p.id,
              `Its base proposal ${p.id} was rejected. Propose again without it.`,
            );
            return { proposal: rejected };
          }
          let bases: Proposal[] = [];
          if (p.baseProposalId) {
            const found = service.bases(projectId, p.baseProposalId, revision);
            if (!found.ok) {
              const { error } = found;
              await service.save({ ...p, status: 'stale', error });
              return reply.code(error.code === 'STALE_REVISION' ? 409 : 422).send({ error });
            }
            bases = found.value;
          }
          const sim = await service.stack(state.project, [...bases, p]);
          if (!sim.ok) return reply.code(422).send({ error: sim.error });
          return { project: sim.value.project, baseRevision: p.baseRevision };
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
