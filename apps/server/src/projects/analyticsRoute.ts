import { analyzeProjectStats } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../context';
import { missing } from '../http/errors';

type AnalyticsRoute = { Params: { projectId: string } };

/** Read-only project pacing and composition analytics endpoint. */
export function registerAnalytics(app: FastifyInstance, ctx: ServerContext) {
  app.get<AnalyticsRoute>('/api/projects/:projectId/analytics', async (request) => {
    const state = await ctx.store.get(request.params.projectId);
    if (!state) throw missing('Project not found.');
    return analyzeProjectStats(state.project);
  });
}
