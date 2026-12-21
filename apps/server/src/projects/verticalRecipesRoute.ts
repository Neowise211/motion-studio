import {
  buildVerticalRecipeCommands,
  getVerticalRecipe,
  listVerticalRecipes,
  newId,
  type ProjectResponse,
  type ProjectState,
  VerticalRecipeIdSchema,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { unwrap } from '../http/errors';
import type { DiskStore } from './store';

const FromVerticalRecipeBodySchema = z.strictObject({
  recipeId: VerticalRecipeIdSchema,
  name: z.string().min(1).max(100).optional(),
});

function toProjectResponse({ project, past, future }: ProjectState): ProjectResponse {
  return {
    project,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoLabel: past.at(-1)?.label,
    redoLabel: future.at(-1)?.label,
  };
}

export function registerVerticalRecipes(app: FastifyInstance, store: DiskStore) {
  app.get('/api/vertical-recipes', async () => ({ recipes: listVerticalRecipes() }));

  app.post('/api/projects/from-vertical-recipe', async (request) => {
    const { recipeId, name } = FromVerticalRecipeBodySchema.parse(request.body);
    const recipe = getVerticalRecipe(recipeId);
    if (!recipe) throw new Error(`Unknown vertical recipe: ${recipeId}`);
    const project = await store.create(name ?? recipe.name, '9:16');
    const commands = buildVerticalRecipeCommands(recipeId);
    const committed = unwrap(
      await store.commit(
        project.id,
        {
          projectId: project.id,
          expectedRevision: 0,
          requestId: newId('req'),
          label: `Recipe: ${recipe.name}`,
          commands,
        },
        { kind: 'user' },
      ),
    );
    return toProjectResponse(committed.state);
  });
}
