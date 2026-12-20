import {
  BatchSchema,
  buildRecipeCommands,
  CreateProjectBodySchema,
  CreateProjectFromRecipeBodySchema,
  getRecipe,
  initialState,
  newId,
  type ProjectResponse,
  type ProjectState,
  RECIPE_SUMMARIES,
  UndoBodySchema,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { invalid, missing, unwrap } from '../http/errors';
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
  app.get('/api/recipes', async () => ({ recipes: RECIPE_SUMMARIES }));
  app.get('/api/projects', async () => ({ projects: await store.list() }));
  app.post('/api/projects', async (request) => {
    const { name, preset } = CreateProjectBodySchema.parse(request.body);
    return response(initialState(await store.create(name, preset)));
  });
  app.post('/api/projects/from-recipe', async (request) => {
    const body = CreateProjectFromRecipeBodySchema.parse(request.body);
    const recipe = getRecipe(body.recipeId);
    if (!recipe) throw missing('Recipe not found.');
    const project = await store.create(body.name ?? recipe.name, body.preset ?? recipe.preset);
    const commands = buildRecipeCommands(recipe.id, project, {
      title: body.title,
      subtitle: body.subtitle,
      brandColor: body.brandColor,
    });
    const batch = BatchSchema.parse({
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands,
      label: `Starter: ${recipe.name}`,
    });
    const prepared = unwrap(await prepareBatch(batch.commands));
    return response(unwrap(await store.commit(project.id, batch, { kind: 'user' }, prepared)).state);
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
