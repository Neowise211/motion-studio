import type { ToolStore } from '@motion-studio/agents';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../context';

const maxPngBytes = 2 * 1024 * 1024;
export class PreviewError extends Error {}

export function framePreview(
  app: FastifyInstance,
  ctx: ServerContext,
  read: ToolStore['proposal'],
  runSignal?: AbortSignal,
): NonNullable<ToolStore['preview']> {
  return async ({ projectId, proposalId, frame, scale = 0.5 }, signal) => {
    const stop = runSignal ? AbortSignal.any([signal, runSignal]) : signal;
    const currentRevision = async () => {
      stop.throwIfAborted();
      const state = await ctx.store.get(projectId);
      stop.throwIfAborted();
      if (!state) throw new PreviewError('Project unavailable.');
      const revision = state.project.revision;
      if (proposalId) {
        const proposal = read(projectId, proposalId);
        if (proposal?.status !== 'pending' || proposal.baseRevision !== revision)
          throw new PreviewError('Choose a visible pending proposal at the current revision.');
      }
      return revision;
    };
    // The frame route returns only PNG bytes. A revision cannot decrease, so
    // bracketing the render avoids attaching a newer revision to an older still.
    const revision = await currentRevision();
    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frame`,
      headers: { host: ctx.options.allowedHosts?.[0] ?? '127.0.0.1' },
      payload: { frame, scale, proposalId },
    });
    if ((await currentRevision()) !== revision)
      throw new PreviewError('Project changed during rendering. Read the timeline again.');
    if (response.statusCode === 409)
      throw new PreviewError('Renderer busy. Retry after the current render finishes.');
    if (response.statusCode === 422) throw new PreviewError('Choose a frame inside the timeline.');
    if (response.statusCode !== 200 || response.headers['content-type'] !== 'image/png')
      throw new PreviewError('Frame render failed.');
    if (response.rawPayload.length > maxPngBytes)
      throw new PreviewError('PNG exceeds 2 MiB. Choose a smaller scale.');
    return { pngBase64: response.rawPayload.toString('base64'), frame, revision };
  };
}
