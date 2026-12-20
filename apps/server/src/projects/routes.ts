import {
  BatchSchema,
  CreateProjectBodySchema,
  initialState,
  type ProjectResponse,
  type ProjectState,
  UndoBodySchema,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { invalid, unwrap } from '../http/errors';
import { prepareBatch } from '../prepare';
import type { DiskStore } from './store';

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
export function registerProjects(app: FastifyInstance, store: DiskStore) {
  app.get('/api/projects', async () => ({ projects: await store.list() }));
  app.post('/api/projects', async (request) => {
    const { name, preset } = CreateProjectBodySchema.parse(request.body);
    return response(initialState(await store.create(name, preset)));
  });
  app.get<Route>('/api/projects/:projectId', async (request) =>
    response(await store.require(request.params.projectId)),
  );
  app.post<Route>('/api/projects/:projectId/edits', async (request) => {
    const batch = BatchSchema.parse(request.body);
    if (batch.projectId !== request.params.projectId)
      throw invalid('The batch projectId must match the URL.');
    await store.require(batch.projectId);
    const prepared = unwrap(await prepareBatch(batch.commands));
    return unwrap(await store.commit(batch.projectId, batch, { kind: 'user' }, prepared)).receipt;
  });
  for (const action of ['undo', 'redo'] as const) {
    app.post<Route>(`/api/projects/:projectId/${action}`, async (request) => {
      const body = UndoBodySchema.parse(request.body);
      const { projectId } = request.params;
      return unwrap(await store[action](projectId, { ...body, projectId })).receipt;
    });
  }
}
