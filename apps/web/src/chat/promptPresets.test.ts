import { createProject, type MediaClip, type MotionClip } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  buildPromptForProject,
  getPresetsByCategory,
  getProjectPromptContext,
  getRecommendedCategory,
  mergePromptDraft,
  PROMPT_PRESETS,
} from './promptPresets';

function makeMotionClip(trackId: string, id: string, start = 0, length = 90): MotionClip {
  return {
    id,
    trackId,
    kind: 'motion',
    start,
    length,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: {},
    designDurationInFrames: length,
  };
}

function makeAudioClip(trackId: string, id: string, start = 0, length = 300): MediaClip {
  return {
    id,
    trackId,
    kind: 'audio',
    assetId: 'ast_music1',
    start,
    length,
    in: 0,
    values: {},
    keys: {},
  };
}

describe('promptPresets', () => {
  it('exposes the curated Start and Polish preset groups', () => {
    const start = getPresetsByCategory('start').map((p) => p.label);
    const polish = getPresetsByCategory('polish').map((p) => p.label);

    expect(PROMPT_PRESETS).toHaveLength(8);
    expect(start).toEqual([
      '15s Product Launch Promo',
      '9:16 Social Hook Reel',
      'Kinetic Typography Quote',
      'Feature Walkthrough Demo',
    ]);
    expect(polish).toEqual([
      'Audit & Fix Tiny Text / Contrast',
      'Add Smooth Camera Zooms',
      'Sync Cuts & Pulses to Music Beat',
      'Upgrade Transitions & Pacing',
    ]);
  });

  it('recommends Start on an empty timeline and Polish when clips exist', () => {
    const empty = createProject({ name: 'Empty', preset: '16:9' });
    expect(getRecommendedCategory(empty)).toBe('start');
    expect(getRecommendedCategory(null)).toBe('start');

    const trackId = empty.tracks[0]?.id ?? 'trk_v1';
    const populated = {
      ...empty,
      clips: { clip_one: makeMotionClip(trackId, 'clip_one') },
    };
    expect(getRecommendedCategory(populated)).toBe('polish');
  });

  it('adapts dimensions, safe zone, clip count, and audio presence in built briefs', () => {
    const wide = createProject({ name: 'Wide', preset: '16:9' });
    const wideBrief = buildPromptForProject('product-launch-promo', wide);
    expect(wideBrief).toContain('1920x1080 (16:9, 30 fps)');
    expect(wideBrief).toContain('Timeline is currently empty.');
    expect(wideBrief).toContain('No music clip is placed yet');
    expect(wideBrief).toContain('Self-critique before finishing');

    const vertical = createProject({ name: 'Vertical', preset: '9:16' });
    const videoTrackId = vertical.tracks.find((t) => t.kind === 'video')?.id ?? 'trk_v1';
    const audioTrackId = vertical.tracks.find((t) => t.kind === 'audio')?.id ?? 'trk_a1';
    const verticalWithAudio = {
      ...vertical,
      clips: {
        clip_v1: makeMotionClip(videoTrackId, 'clip_v1', 0, 120),
        clip_a1: makeAudioClip(audioTrackId, 'clip_a1', 0, 300),
      },
    };

    const ctx = getProjectPromptContext(verticalWithAudio);
    expect(ctx.isPortrait).toBe(true);
    expect(ctx.clipCount).toBe(2);
    expect(ctx.hasAudio).toBe(true);
    expect(ctx.durationSeconds).toBe(10);

    const reelBrief = buildPromptForProject('social-hook-reel', verticalWithAudio);
    expect(reelBrief).toContain('1080x1920 (9:16, 30 fps)');
    expect(reelBrief).toContain('2 clips');
    expect(reelBrief).toContain('Audio is present (1 audio clip)');
    expect(reelBrief).toContain('vertical 9:16 safe zone');

    const beatBrief = buildPromptForProject('sync-to-beat', verticalWithAudio);
    expect(beatBrief).toContain('Analyze the existing audio track/clips');
  });

  it('produces non-empty concise briefs under textarea limit for every preset', () => {
    const project = createProject({ name: 'All Presets', preset: '16:9' });
    for (const preset of PROMPT_PRESETS) {
      const text = buildPromptForProject(preset.id, project);
      expect(text.length).toBeGreaterThan(80);
      expect(text.length).toBeLessThan(1200);
    }
  });

  it('merges drafts cleanly without clobbering or duplicating text', () => {
    expect(mergePromptDraft('', 'Brief A')).toBe('Brief A');
    expect(mergePromptDraft('   ', 'Brief A')).toBe('Brief A');
    expect(mergePromptDraft('Custom opener', 'Brief A')).toBe('Custom opener\n\nBrief A');
    expect(mergePromptDraft('Custom opener\n\nBrief A', 'Brief A')).toBe('Custom opener\n\nBrief A');
  });
});
