import { describe, expect, it } from 'vitest';
import { BUILTIN_CATALOG } from '../catalog';
import {
  buildRecipeCommands,
  commit,
  createProject,
  getRecipe,
  IdSchema,
  initialState,
  newId,
  PRESET_SIZE,
  RECIPE_SUMMARIES,
  RECIPES,
  RecipeSummarySchema,
  TEMPLATE_CATALOG,
  undo,
} from '../index';
import { checkOccupancy } from '../occupancy';
import { clipEnd } from '../time';

const EXPECTED_IDS = [
  'productPromo15s',
  'featureLaunch30s',
  'verticalReel15s',
  'uiWalkthrough20s',
  'kineticQuote10s',
  'chapterOpener5s',
] as const;

describe('starter project recipes', () => {
  it('exposes all 6 recipes and metadata-only summaries', () => {
    expect(RECIPES.map((r) => r.id)).toEqual([...EXPECTED_IDS]);
    expect(RECIPE_SUMMARIES).toHaveLength(6);
    for (const summary of RECIPE_SUMMARIES) {
      expect(RecipeSummarySchema.safeParse(summary).success).toBe(true);
      expect('build' in summary).toBe(false);
    }
    expect(getRecipe('missingRecipe')).toBeUndefined();
    expect(() => buildRecipeCommands('missingRecipe', createProject({ name: 'X', preset: '16:9' }))).toThrow(
      /Unknown recipe/,
    );
  });

  for (const recipe of RECIPES) {
    it(`builds and commits ${recipe.id} cleanly with valid templates, timing, and transitions`, () => {
      const project = createProject({ name: recipe.name, preset: recipe.preset });
      const commands = buildRecipeCommands(recipe.id, project);

      // Must fit in a single writer batch.
      expect(commands.length).toBeGreaterThan(0);
      expect(commands.length).toBeLessThanOrEqual(100);

      // Deterministic IDs across repeated calls.
      const commandsAgain = buildRecipeCommands(recipe.id, project);
      expect(commandsAgain).toEqual(commands);

      const state = initialState(project);
      const result = commit(
        state,
        {
          projectId: project.id,
          expectedRevision: 0,
          requestId: newId('req'),
          commands,
          label: `Starter: ${recipe.name}`,
        },
        { kind: 'user' },
      );

      if (!result.ok) {
        throw new Error(
          `Recipe ${recipe.id} failed at command ${result.error.commandIndex}: ${result.error.message}`,
        );
      }

      const next = result.value.state.project;
      expect(next.revision).toBe(1);
      expect(next.width).toBe(PRESET_SIZE[recipe.preset].width);
      expect(next.height).toBe(PRESET_SIZE[recipe.preset].height);

      // Check IDs, occupancy, transitions, and clip invariants.
      expect(checkOccupancy(next)).toBeUndefined();
      const clips = Object.values(next.clips);
      expect(clips.length).toBeGreaterThan(0);

      const trackIndex = new Map(next.tracks.map((t, i) => [t.id, i]));
      const maxEnd = Math.max(...clips.map((clip) => clipEnd(clip)));
      expect(maxEnd).toBe(recipe.durationInFrames);

      const cameraIndices: number[] = [];
      const nonCameraVisualIndices: number[] = [];

      for (const clip of clips) {
        expect(IdSchema.safeParse(clip.id).success).toBe(true);
        expect(Number.isInteger(clip.start)).toBe(true);
        expect(Number.isInteger(clip.length)).toBe(true);
        expect(clip.start).toBeGreaterThanOrEqual(0);
        expect(clipEnd(clip)).toBeLessThanOrEqual(recipe.durationInFrames);

        const idx = trackIndex.get(clip.trackId);
        expect(idx).toBeDefined();

        if (clip.kind === 'motion') {
          expect(clip.designDurationInFrames).toBe(clip.length);
          if (clip.component.type === 'template') {
            expect(Object.hasOwn(TEMPLATE_CATALOG, clip.component.id)).toBe(true);
            if (clip.component.id === 'camera') cameraIndices.push(idx as number);
            else nonCameraVisualIndices.push(idx as number);

            if (clip.component.id === 'typeText' && typeof clip.props.fontSize === 'number') {
              if (recipe.preset === '16:9') expect(clip.props.fontSize).toBeGreaterThanOrEqual(88);
              else expect(clip.props.fontSize).toBeGreaterThanOrEqual(96);
            }
            if (clip.component.id === 'uiPanel' && typeof clip.props.fontSize === 'number') {
              expect(clip.props.fontSize).toBeGreaterThanOrEqual(30);
            }
          } else if (clip.component.type === 'builtin') {
            expect(Object.hasOwn(BUILTIN_CATALOG, clip.component.id)).toBe(true);
          }
        }
      }

      // Camera clips must sit strictly above every other visual clip.
      if (cameraIndices.length > 0) {
        const highestVisual = Math.max(...nonCameraVisualIndices);
        for (const camIdx of cameraIndices) {
          expect(camIdx).toBeGreaterThan(highestVisual);
        }
      }

      // Exact transition overlaps on matching tracks.
      for (const trn of Object.values(next.transitions)) {
        expect(IdSchema.safeParse(trn.id).success).toBe(true);
        const left = next.clips[trn.left];
        const right = next.clips[trn.right];
        expect(left).toBeDefined();
        expect(right).toBeDefined();
        expect(left?.trackId).toBe(right?.trackId);
        if (left && right) {
          expect(clipEnd(left) - right.start).toBe(trn.frames);
        }
      }

      // All markers lie within the recipe duration.
      for (const marker of Object.values(next.markers)) {
        expect(IdSchema.safeParse(marker.id).success).toBe(true);
        expect(marker.at).toBeGreaterThanOrEqual(0);
        expect(marker.at).toBeLessThanOrEqual(recipe.durationInFrames);
      }

      // Undo reverts the entire recipe in a single step.
      const undone = undo(result.value.state, {
        projectId: project.id,
        expectedRevision: 1,
        requestId: newId('req'),
      });
      if (!undone.ok) throw new Error(undone.error.message);
      expect(undone.value.state.project.clips).toEqual({});
      expect(undone.value.state.project.transitions).toEqual({});
      expect(undone.value.state.project.markers).toEqual({});
      expect(undone.value.state.project.tracks).toEqual(project.tracks);
    });

    it(`applies title, subtitle, and brandColor overrides cleanly for ${recipe.id}`, () => {
      const project = createProject({ name: recipe.name, preset: recipe.preset });
      const customTitle = 'Custom launch headline.';
      const customSubtitle = 'hello.example';
      const customColor = '#e11d48';
      const commands = buildRecipeCommands(recipe.id, project, {
        title: customTitle,
        subtitle: customSubtitle,
        brandColor: customColor,
      });

      const result = commit(
        initialState(project),
        {
          projectId: project.id,
          expectedRevision: 0,
          requestId: newId('req'),
          commands,
        },
        { kind: 'user' },
      );
      if (!result.ok) throw new Error(result.error.message);

      const serialized = JSON.stringify(result.value.state.project);
      expect(serialized).toContain(customTitle);
      expect(serialized).toContain(customSubtitle);
      expect(serialized).toContain(customColor);
    });
  }
});
