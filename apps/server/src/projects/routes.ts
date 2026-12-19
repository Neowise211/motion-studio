import {
  BatchSchema,
  CreateProjectBodySchema,
  type ProjectResponse,
  type ProjectState,
  UndoBodySchema,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { invalid, unwrap } from '../http/errors';
import type { ProjectStore } from './store';

function response({ project, past, future }: ProjectState): ProjectResponse {
  return {
    project,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoLabel: past.at(-1)?.label,
    redoLabel: future.at(-1)?.label,
  };
}

type Route = { Params: { projectId: string } };
export function registerProjects(app: FastifyInstance, store: ProjectStore) {
  app.get('/api/projects', async () => ({ projects: await store.list() }));
  app.post('/api/projects', async (request) =>
    response(await store.create(CreateProjectBodySchema.parse(request.body))),
  );
  app.get<Route>('/api/projects/:projectId', async (request) =>
    response(await store.get(request.params.projectId)),
  );
  app.post<Route>('/api/projects/:projectId/edits', async (request) => {
    const batch = BatchSchema.parse(request.body);
    if (batch.projectId !== request.params.projectId)
      throw invalid('The batch projectId must match the URL.');
    return unwrap(await store.edit(batch));
  });
  for (const action of ['undo', 'redo'] as const) {
    app.post<Route>(`/api/projects/:projectId/${action}`, async (request) => {
      const body = UndoBodySchema.parse(request.body);
      return unwrap(await store.history(action, { ...body, projectId: request.params.projectId }));
    });
  }
}
