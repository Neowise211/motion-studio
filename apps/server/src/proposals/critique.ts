import type { ToolOutputs, ToolStore } from '@motion-studio/agents';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../context';

export class CritiqueToolError extends Error {}

export function visualCritique(
  app: FastifyInstance,
  ctx: ServerContext,
  read: ToolStore['proposal'],
  runSignal?: AbortSignal,
): NonNullable<ToolStore['critique']> {
  const fail = (message: string, detail?: object) => {
    app.log.warn({ ...detail, message }, 'visual_critique failed');
    return new CritiqueToolError(message);
  };
  return async (
    {
      projectId,
      proposalId: requested,
      frames,
      count = 6,
      fromFrame,
      toFrame,
      scale = 0.5,
      referenceAssetId,
      includeSheet = true,
    },
    signal,
  ) => {
    const stop = runSignal ? AbortSignal.any([signal, runSignal]) : signal;
    if (fromFrame !== undefined && toFrame !== undefined && fromFrame > toFrame) {
      throw fail('fromFrame must be less than or equal to toFrame.', { projectId, fromFrame, toFrame });
    }
    let note: string | undefined;
    let proposalId = requested;
    if (requested) {
      const known = read(projectId, requested);
      if (known?.status === 'applied') {
        note = 'Proposal already applied; critiquing the current timeline.';
        proposalId = undefined;
      }
    }
    const currentRevision = async () => {
      stop.throwIfAborted();
      const state = await ctx.store.get(projectId);
      stop.throwIfAborted();
      if (!state) throw fail('Project unavailable.', { projectId });
      const revision = state.project.revision;
      if (proposalId) {
        const proposal = read(projectId, proposalId);
        if (!proposal) throw fail(`Unknown proposal ${proposalId}. Use a proposal id from edit_propose.`);
        if (proposal.status !== 'pending' || proposal.baseRevision !== revision) {
          const status = proposal.status === 'pending' ? 'stale' : proposal.status;
          throw fail(
            status === 'rejected'
              ? `Proposal ${proposalId} was rejected by the user. Propose again (read timeline_summary first) before critiquing.`
              : `Proposal ${proposalId} is ${status}: the project changed after it was made. Read timeline_summary and propose again, then critique the new proposal.`,
            { proposalId, status },
          );
        }
      }
      return revision;
    };

    const revision = await currentRevision();
    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/critique`,
      headers: { host: ctx.options.allowedHosts?.[0] ?? '127.0.0.1' },
      payload: {
        ...(proposalId ? { proposalId } : {}),
        ...(frames ? { frames } : {}),
        count,
        ...(fromFrame !== undefined ? { fromFrame } : {}),
        ...(toFrame !== undefined ? { toFrame } : {}),
        scale,
        ...(referenceAssetId ? { referenceAssetId } : {}),
        includeSheet,
      },
    });
    if ((await currentRevision()) !== revision)
      throw fail('Project changed during critique. Read the timeline again.');
    if (response.statusCode === 409 && !response.headers['content-type']?.includes('json'))
      throw fail('Renderer busy. Retry after the current render finishes.');
    if (response.statusCode !== 200) {
      const body = (() => {
        try {
          return response.json<{ error?: { message?: string } }>();
        } catch {
          return {};
        }
      })();
      const message = body.error?.message;
      if (response.statusCode === 409 && !message)
        throw fail('Renderer busy. Retry after the current render finishes.');
      if (message && response.statusCode < 500)
        throw fail(message, { projectId, status: response.statusCode });
      throw fail('Visual critique failed.', { projectId, status: response.statusCode });
    }
    const data = response.json<ToolOutputs['visual_critique']>();
    return {
      scores: data.scores,
      readyToShip: data.readyToShip,
      polishChecklist: data.polishChecklist,
      issues: data.issues,
      worstFrames: data.worstFrames,
      sampledFrames: data.sampledFrames,
      hasReference: data.hasReference,
      revision: data.revision,
      ...(note ? { note } : {}),
      ...(includeSheet && data.contactSheetPngBase64
        ? { contactSheetPngBase64: data.contactSheetPngBase64 }
        : {}),
    };
  };
}
