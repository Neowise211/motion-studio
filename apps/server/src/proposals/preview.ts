import type { ToolStore } from '@motion-studio/agents';
import type { Project } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../context';
import { formatGuidesSummary, measureTextClips } from './guides';
import { drawGuidesOverlay } from './pngGuides';

const maxPngBytes = 2 * 1024 * 1024;
export class PreviewError extends Error {}

export function framePreview(
  app: FastifyInstance,
  ctx: ServerContext,
  read: ToolStore['proposal'],
  runSignal?: AbortSignal,
): NonNullable<ToolStore['preview']> {
  const fail = (message: string, detail?: object) => {
    app.log.warn({ ...detail, message }, 'frame_preview failed');
    return new PreviewError(message);
  };
  return async ({ projectId, proposalId: requested, frame, scale = 0.5, guides }, signal) => {
    const stop = runSignal ? AbortSignal.any([signal, runSignal]) : signal;
    const host = ctx.options.allowedHosts?.[0] ?? '127.0.0.1';
    // An applied proposal is part of the project now: show the committed timeline and say so.
    let note: string | undefined;
    let proposalId = requested;
    if (requested) {
      const known = read(projectId, requested);
      if (known?.status === 'applied') {
        note = 'Proposal already applied; showing the current timeline.';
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
              ? `Proposal ${proposalId} was rejected by the user. Propose again (read timeline_summary first) before previewing.`
              : `Proposal ${proposalId} is ${status}: the project changed after it was made. Read timeline_summary and propose again, then preview the new proposal.`,
            { proposalId, status },
          );
        }
      }
      return revision;
    };
    const snapshotForGuides = async (): Promise<Project> => {
      if (proposalId) {
        const candidate = await app.inject({
          method: 'GET',
          headers: { host },
          url: `/api/projects/${projectId}/proposals/${proposalId}/candidate`,
        });
        if (candidate.statusCode !== 200)
          throw fail('Proposal changed while computing guides. Read the timeline again.');
        return candidate.json<{ project: Project }>().project;
      }
      const state = await ctx.store.get(projectId);
      if (!state) throw fail('Project unavailable.', { projectId });
      return state.project;
    };
    // The frame route returns only PNG bytes. A revision cannot decrease, so
    // bracketing the render avoids attaching a newer revision to an older still.
    const revision = await currentRevision();
    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frame`,
      headers: { host },
      payload: { frame, scale, proposalId },
    });
    if ((await currentRevision()) !== revision)
      throw fail('Project changed during rendering. Read the timeline again.');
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
      // Client errors carry a safe, actionable message (scene error, frame out of range, busy renderer).
      if (message && response.statusCode < 500)
        throw fail(message, { projectId, frame, status: response.statusCode });
      throw fail('Frame render failed.', { projectId, frame, status: response.statusCode });
    }
    if (response.headers['content-type'] !== 'image/png') throw fail('Frame render failed.');
    let payload: Buffer = response.rawPayload;
    let summary: string | undefined;
    if (guides) {
      const rendered = await snapshotForGuides();
      if ((await currentRevision()) !== revision)
        throw fail('Project changed during rendering. Read the timeline again.');
      const measured = measureTextClips(rendered, frame);
      payload = drawGuidesOverlay(payload, measured, rendered.width, rendered.height);
      summary = formatGuidesSummary(measured, rendered, frame);
    }
    if (payload.length > maxPngBytes) throw new PreviewError('PNG exceeds 2 MiB. Choose a smaller scale.');
    return {
      pngBase64: payload.toString('base64'),
      frame,
      revision,
      ...(note ? { note } : {}),
      ...(summary !== undefined ? { summary } : {}),
    };
  };
}
