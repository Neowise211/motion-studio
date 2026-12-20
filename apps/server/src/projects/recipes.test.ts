import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ErrorResponseSchema,
  newId,
  ProjectResponseSchema,
  RECIPE_SUMMARIES,
  RecipeSummarySchema,
} from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';

let dir: string;
let app: Awaited<ReturnType<typeof createApp>>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recipes-server-test-'));
  app = await createApp({ dataDir: dir });
});

afterEach(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('recipe HTTP routes', () => {
  it('lists all starter recipe summaries at GET /api/recipes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/recipes' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { recipes: unknown[] };
    expect(body.recipes).toHaveLength(RECIPE_SUMMARIES.length);
    for (const item of body.recipes) {
      expect(RecipeSummarySchema.safeParse(item).success).toBe(true);
      expect(item && typeof item === 'object' && 'build' in item).toBe(false);
    }
  });

  it('creates 16:9 and 9:16 projects from recipes, fetches them, and undoes in one step', async () => {
    const cases = [
      {
        recipeId: 'productPromo15s',
        name: 'Autumn Promo',
        title: 'Design with clarity.',
        subtitle: 'brand.example',
        brandColor: '#7c3aed',
        expectedPreset: '16:9',
      },
      {
        recipeId: 'verticalReel15s',
        name: 'Social Drop',
        expectedPreset: '9:16',
      },
      {
        recipeId: 'featureLaunch30s',
        expectedPreset: '16:9',
      },
    ];

    for (const tc of cases) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/projects/from-recipe',
        payload: {
          recipeId: tc.recipeId,
          ...(tc.name ? { name: tc.name } : {}),
          ...(tc.title ? { title: tc.title } : {}),
          ...(tc.subtitle ? { subtitle: tc.subtitle } : {}),
          ...(tc.brandColor ? { brandColor: tc.brandColor } : {}),
        },
      });

      expect(created.statusCode).toBe(200);
      const parsed = ProjectResponseSchema.parse(created.json());
      expect(parsed.project.preset).toBe(tc.expectedPreset);
      expect(parsed.project.revision).toBe(1);
      expect(parsed.canUndo).toBe(true);
      expect(parsed.undoLabel).toMatch(/^Starter:/);
      expect(Object.keys(parsed.project.clips).length).toBeGreaterThan(0);

      if (tc.name) expect(parsed.project.name).toBe(tc.name);
      if (tc.title) expect(JSON.stringify(parsed.project)).toContain(tc.title);
      if (tc.subtitle) expect(JSON.stringify(parsed.project)).toContain(tc.subtitle);
      if (tc.brandColor) expect(JSON.stringify(parsed.project)).toContain(tc.brandColor);

      const fetched = await app.inject({
        method: 'GET',
        url: `/api/projects/${parsed.project.id}`,
      });
      expect(fetched.statusCode).toBe(200);
      expect(ProjectResponseSchema.parse(fetched.json()).project).toEqual(parsed.project);

      const undone = await app.inject({
        method: 'POST',
        url: `/api/projects/${parsed.project.id}/undo`,
        payload: { expectedRevision: 1, requestId: newId('req') },
      });
      expect(undone.statusCode).toBe(200);

      const afterUndo = await app.inject({
        method: 'GET',
        url: `/api/projects/${parsed.project.id}`,
      });
      const afterUndoParsed = ProjectResponseSchema.parse(afterUndo.json());
      expect(afterUndoParsed.project.revision).toBe(2);
      expect(afterUndoParsed.canUndo).toBe(false);
      expect(afterUndoParsed.project.clips).toEqual({});
      expect(afterUndoParsed.project.transitions).toEqual({});
      expect(afterUndoParsed.project.markers).toEqual({});
    }
  });

  it('returns 404 for unknown recipeId and 400 for malformed bodies', async () => {
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/projects/from-recipe',
      payload: { recipeId: 'doesNotExist' },
    });
    expect(unknown.statusCode).toBe(404);
    expect(ErrorResponseSchema.parse(unknown.json()).error.code).toBe('NOT_FOUND');

    const badColor = await app.inject({
      method: 'POST',
      url: '/api/projects/from-recipe',
      payload: { recipeId: 'productPromo15s', brandColor: 'not-a-hex' },
    });
    expect(badColor.statusCode).toBe(400);
    expect(ErrorResponseSchema.parse(badColor.json()).error.code).toBe('INVALID_INPUT');

    const missingId = await app.inject({
      method: 'POST',
      url: '/api/projects/from-recipe',
      payload: {},
    });
    expect(missingId.statusCode).toBe(400);
    expect(ErrorResponseSchema.parse(missingId.json()).error.code).toBe('INVALID_INPUT');
  });
});
