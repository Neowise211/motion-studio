import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ErrorResponseSchema,
  ProjectResponseSchema,
  VERTICAL_RECIPES,
  VerticalRecipeSummarySchema,
} from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vertical-recipes-test-'));
  app = await createApp({ dataDir: dir });
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('vertical recipes routes', () => {
  it('lists all 5 vertical recipe summaries on GET /api/vertical-recipes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/vertical-recipes' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { recipes: unknown[] };
    expect(body.recipes).toHaveLength(5);
    const parsed = body.recipes.map((item) => VerticalRecipeSummarySchema.parse(item));
    expect(parsed.map((r) => r.id)).toEqual(VERTICAL_RECIPES.map((r) => r.id));
  });

  it('creates a 9:16 project and commits the selected recipe on POST /api/projects/from-vertical-recipe', async () => {
    for (const recipe of VERTICAL_RECIPES) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/projects/from-vertical-recipe',
        payload: { recipeId: recipe.id, name: `My ${recipe.name}` },
      });
      expect(res.statusCode).toBe(200);
      const parsed = ProjectResponseSchema.parse(res.json());
      expect(parsed.project.name).toBe(`My ${recipe.name}`);
      expect(parsed.project.preset).toBe('9:16');
      expect(parsed.project.width).toBe(1080);
      expect(parsed.project.height).toBe(1920);
      expect(parsed.project.revision).toBe(1);
      expect(parsed.canUndo).toBe(true);
      expect(parsed.undoLabel).toBe(`Recipe: ${recipe.name}`);
      expect(Object.keys(parsed.project.clips).length).toBeGreaterThan(0);

      // Verify persisted project is readable through GET /api/projects/:id.
      const fetched = await app.inject({ method: 'GET', url: `/api/projects/${parsed.project.id}` });
      expect(fetched.statusCode).toBe(200);
      const fetchedParsed = ProjectResponseSchema.parse(fetched.json());
      expect(fetchedParsed.project.revision).toBe(1);
      expect(fetchedParsed.project.clips).toEqual(parsed.project.clips);
    }
  });

  it('defaults the project name to the recipe name when omitted', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/from-vertical-recipe',
      payload: { recipeId: 'verticalPosterDrop' },
    });
    expect(res.statusCode).toBe(200);
    const parsed = ProjectResponseSchema.parse(res.json());
    expect(parsed.project.name).toBe('Poster Drop');
  });

  it('rejects unknown recipe ids and extra body fields with 400 INVALID_INPUT', async () => {
    for (const payload of [{ recipeId: 'nonexistent' }, { recipeId: 'verticalHookReel', extra: true }, {}]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/projects/from-vertical-recipe',
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(ErrorResponseSchema.parse(res.json()).error.code).toBe('INVALID_INPUT');
    }
  });
});
