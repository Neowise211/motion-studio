import { buildShotlist, exportCmxEdl, exportShotlistCsv, exportShotlistMarkdown } from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DiskStore } from './store';

const ShotlistQuerySchema = z.object({
  format: z.enum(['json', 'markdown', 'csv', 'edl']).default('json'),
});

type ShotlistRoute = {
  Params: { projectId: string };
};

export function registerShotlist(app: FastifyInstance, store: DiskStore) {
  app.get<ShotlistRoute>('/api/projects/:projectId/shotlist', async (request, reply) => {
    const { format } = ShotlistQuerySchema.parse(request.query);
    const { project } = await store.require(request.params.projectId);

    switch (format) {
      case 'markdown':
        return reply.type('text/markdown; charset=utf-8').send(exportShotlistMarkdown(project));
      case 'csv':
        return reply.type('text/csv; charset=utf-8').send(exportShotlistCsv(project));
      case 'edl':
        return reply.type('text/plain; charset=utf-8').send(exportCmxEdl(project));
      case 'json':
        return reply.type('application/json; charset=utf-8').send(buildShotlist(project));
    }
  });
}
