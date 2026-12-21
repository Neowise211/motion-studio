import { describe, expect, it } from 'vitest';
import { CommandSchema } from './commands';
import { checkOccupancy } from './occupancy';
import { TEMPLATE_CATALOG } from './templates';
import {
  buildVerticalRecipeCommands,
  getVerticalRecipe,
  listVerticalRecipes,
  VERTICAL_RECIPES,
  VERTICAL_SAFE_ZONE,
  type VerticalRecipeIdFactory,
  VerticalRecipeIdSchema,
} from './verticalRecipes';
import { commit, createProject, initialState, newId, undo } from './writer';

function makeDeterministicIds(): VerticalRecipeIdFactory {
  let count = 0;
  return (prefix) => `${prefix}_vr${++count}`;
}

function commitRecipe(recipeId: (typeof VERTICAL_RECIPES)[number]['id']) {
  const project = createProject({ name: `Test ${recipeId}`, preset: '9:16' });
  const base = initialState(project);
  const commands = buildVerticalRecipeCommands(recipeId, makeDeterministicIds());
  const result = commit(
    base,
    {
      projectId: project.id,
      expectedRevision: 0,
      requestId: newId('req'),
      commands,
      label: `Recipe: ${recipeId}`,
    },
    { kind: 'user' },
  );
  return { base, commands, result };
}

describe('verticalRecipes', () => {
  it('exposes five 9:16 starter recipe summaries', () => {
    const recipes = listVerticalRecipes();
    expect(recipes).toHaveLength(5);
    expect(recipes.map((r) => r.id)).toEqual([
      'verticalHookReel',
      'verticalProductSpotlight',
      'verticalAudiogram',
      'verticalChecklist',
      'verticalPosterDrop',
    ]);
    for (const recipe of recipes) {
      expect(recipe.preset).toBe('9:16');
      expect(recipe.width).toBe(1080);
      expect(recipe.height).toBe(1920);
      expect(recipe.fps).toBe(30);
      expect(recipe.durationFrames).toBe(recipe.durationSeconds * recipe.fps);
      expect(getVerticalRecipe(recipe.id)?.id).toBe(recipe.id);
      for (const templateId of recipe.templates) {
        expect(TEMPLATE_CATALOG[templateId]).toBeDefined();
      }
    }
    expect(getVerticalRecipe('missing')).toBeUndefined();
  });

  it('rejects unknown recipe ids', () => {
    expect(() => buildVerticalRecipeCommands('unknownRecipe' as never)).toThrow();
    expect(VerticalRecipeIdSchema.safeParse('unknownRecipe').success).toBe(false);
  });

  for (const recipe of VERTICAL_RECIPES) {
    describe(recipe.id, () => {
      it('produces validated commands within batch limit and commits cleanly on a 9:16 project', () => {
        const { base, commands, result } = commitRecipe(recipe.id);
        expect(commands.length).toBeGreaterThan(0);
        expect(commands.length).toBeLessThanOrEqual(100);
        for (const cmd of commands) {
          expect(CommandSchema.safeParse(cmd).success).toBe(true);
        }
        expect(result.ok, result.ok ? '' : JSON.stringify(result.error)).toBe(true);
        if (!result.ok) return;

        const { state, receipt } = result.value;
        expect(receipt.revision).toBe(1);
        expect(state.project.preset).toBe('9:16');
        expect(state.project.width).toBe(1080);
        expect(state.project.height).toBe(1920);
        expect(checkOccupancy(state.project)).toBeUndefined();

        // Background track is at the bottom (index 0).
        const bgTrack = state.project.tracks[0];
        expect(bgTrack).toBeDefined();
        const bgClips = Object.values(state.project.clips).filter((c) => c.trackId === bgTrack?.id);
        expect(bgClips.some((c) => c.kind === 'motion' && c.component.id === 'background')).toBe(true);

        // Camera track sits on top (highest index).
        const topTrack = state.project.tracks.at(-1);
        expect(topTrack).toBeDefined();
        const cameraClips = Object.values(state.project.clips).filter(
          (c) => c.kind === 'motion' && c.component.type === 'template' && c.component.id === 'camera',
        );
        expect(cameraClips.length).toBeGreaterThanOrEqual(1);
        for (const camClip of cameraClips) {
          expect(camClip.trackId).toBe(topTrack?.id);
        }

        // Every used template exists in TEMPLATE_CATALOG and timeline covers the declared duration.
        const maxEnd = Math.max(...Object.values(state.project.clips).map((c) => c.start + c.length));
        expect(maxEnd).toBe(recipe.durationFrames);
        for (const clip of Object.values(state.project.clips)) {
          if (clip.kind === 'motion' && clip.component.type === 'template') {
            expect(TEMPLATE_CATALOG[clip.component.id]).toBeDefined();
          }
        }

        // All markers stay within the recipe duration.
        const markers = Object.values(state.project.markers);
        expect(markers.length).toBeGreaterThan(0);
        for (const marker of markers) {
          expect(marker.at).toBeGreaterThanOrEqual(0);
          expect(marker.at).toBeLessThan(recipe.durationFrames);
        }

        // Undo restores the original empty project state cleanly.
        const undone = undo(state, {
          projectId: base.project.id,
          expectedRevision: state.project.revision,
          requestId: newId('req'),
        });
        expect(undone.ok).toBe(true);
        if (!undone.ok) return;
        expect(undone.value.state.project.clips).toEqual(base.project.clips);
        expect(undone.value.state.project.tracks).toEqual(base.project.tracks);
        expect(undone.value.state.project.transitions).toEqual(base.project.transitions);
        expect(undone.value.state.project.markers).toEqual(base.project.markers);
      });

      it('keeps primary text readable (64-96px) and positioned inside 9:16 safe zones', () => {
        const { result } = commitRecipe(recipe.id);
        expect(result.ok, result.ok ? '' : JSON.stringify(result.error)).toBe(true);
        if (!result.ok) return;

        for (const clip of Object.values(result.value.state.project.clips)) {
          if (clip.kind !== 'motion' || clip.component.type !== 'template') continue;
          const id = clip.component.id;
          if (id === 'typeText' || id === 'checkbox') {
            const fontSize = Number(clip.props.fontSize);
            expect(fontSize).toBeGreaterThanOrEqual(64);
            expect(fontSize).toBeLessThanOrEqual(96);
            const y = clip.values.y ?? 0;
            expect(y).toBeGreaterThanOrEqual(VERTICAL_SAFE_ZONE.minY);
            expect(y).toBeLessThanOrEqual(VERTICAL_SAFE_ZONE.maxY);
          }
          if (id === 'pill' || id === 'posterArt' || id === 'uiPanel' || id === 'avatar') {
            const y = typeof clip.props.y === 'number' ? clip.props.y : (clip.values.y ?? 0);
            expect(y).toBeGreaterThanOrEqual(VERTICAL_SAFE_ZONE.minY);
            expect(y).toBeLessThanOrEqual(VERTICAL_SAFE_ZONE.maxY);
          }
        }
      });
    });
  }
});
