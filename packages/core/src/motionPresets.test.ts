import { describe, expect, it } from 'vitest';
import { BUILTIN_CATALOG } from './catalog';
import { CommandSchema } from './commands';
import { materializeProps } from './fields';
import type { Clip, MotionClip } from './model';
import {
  buildMotionPresetCommands,
  buildStaggeredEntranceCommands,
  getMotionPreset,
  MOTION_PRESET_CATEGORIES,
  MOTION_PRESETS,
} from './motionPresets';
import { channelValueAt } from './time';
import { createProject, simulate } from './writer';

function makeFixtureClip(overrides: Partial<MotionClip> = {}): MotionClip {
  return {
    id: 'clip_hero',
    trackId: 'trk_overlay',
    kind: 'motion',
    start: 10,
    in: 0,
    length: 90,
    designDurationInFrames: 120,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values: {},
    keys: {},
    ...overrides,
  };
}

function projectWithClips(clips: Clip[]) {
  const base = createProject({ name: 'Presets', preset: '9:16' });
  const overlayTrack = base.tracks[1];
  if (!overlayTrack) throw new Error('Expected overlay track');
  const mapped = Object.fromEntries(clips.map((c) => [c.id, { ...c, trackId: overlayTrack.id }]));
  return { ...base, clips: mapped };
}

describe('motionPresets catalog', () => {
  it('defines at least 12 curated presets covering all 4 categories', () => {
    expect(MOTION_PRESETS.length).toBeGreaterThanOrEqual(12);
    const categories = new Set(MOTION_PRESETS.map((p) => p.category));
    for (const cat of MOTION_PRESET_CATEGORIES) expect(categories.has(cat)).toBe(true);
    const ids = new Set(MOTION_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(MOTION_PRESETS.length);
  });

  it('returns preset metadata via getMotionPreset and rejects unknown ids', () => {
    const pop = getMotionPreset('heroPopIn');
    expect(pop.category).toBe('entrance');
    expect(pop.channels).toEqual(['scale', 'opacity']);
    expect(() => getMotionPreset('nonexistent' as never)).toThrow(/Unknown motion preset/);
  });
});

describe('buildMotionPresetCommands', () => {
  it('emits valid, deterministic commands that simulate cleanly for every preset', () => {
    const clip = makeFixtureClip({ in: 15, length: 90 });
    const project = projectWithClips([clip]);

    for (const preset of MOTION_PRESETS) {
      const a = buildMotionPresetCommands(clip, preset.id);
      const b = buildMotionPresetCommands(clip, preset.id);
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(0);

      for (const cmd of a) {
        expect(CommandSchema.safeParse(cmd).success).toBe(true);
        expect(cmd.op).toBe('key.set');
        if (cmd.op === 'key.set') {
          expect(cmd.key.at).toBeGreaterThanOrEqual(clip.in);
          expect(cmd.key.at).toBeLessThanOrEqual(clip.in + clip.length - 1);
        }
      }

      const sim = simulate(project, a);
      expect(sim.ok).toBe(true);
    }
  });

  it('respects intensity scaling and durationFrames override', () => {
    const clip = makeFixtureClip({ in: 10, length: 60 });
    const cmds = buildMotionPresetCommands(clip, 'slideUpReveal', {
      durationFrames: 30,
      intensity: 0.5,
    });
    const yKeys = cmds.filter((c) => c.op === 'key.set' && c.channel === 'y');
    expect(yKeys).toHaveLength(2);
    if (yKeys[0]?.op === 'key.set' && yKeys[1]?.op === 'key.set') {
      expect(yKeys[0].key).toEqual({ at: 10, value: 45, ease: 'easeOut' });
      expect(yKeys[1].key).toEqual({ at: 39, value: 0, ease: 'linear' });
    }
  });

  it('anchors exit presets to the end of the trimmed source window', () => {
    const clip = makeFixtureClip({ in: 20, length: 50 });
    const cmds = buildMotionPresetCommands(clip, 'slideDownExit', { durationFrames: 15 });
    const yKeys = cmds.filter((c) => c.op === 'key.set' && c.channel === 'y');
    expect(yKeys).toHaveLength(2);
    if (yKeys[0]?.op === 'key.set' && yKeys[1]?.op === 'key.set') {
      expect(yKeys[0].key.at).toBe(55); // 69 - 14
      expect(yKeys[1].key.at).toBe(69); // 20 + 50 - 1
      expect(yKeys[0].key.ease).toBe('easeIn');
      expect(yKeys[1].key.value).toBe(90);
    }
  });

  it('generates sinusoidal hover for gentleFloat and hold plateau for dramaticFocusZoom', () => {
    const clip = makeFixtureClip({ in: 0, length: 90 });
    const project = projectWithClips([clip]);

    const floatCmds = buildMotionPresetCommands(clip, 'gentleFloat');
    expect(floatCmds.length).toBeGreaterThanOrEqual(5);
    const floated = simulate(project, floatCmds);
    expect(floated.ok).toBe(true);
    if (floated.ok) {
      const updated = floated.value.project.clips[clip.id] as Clip;
      expect(channelValueAt(updated, 'y', 0)).toBe(0);
      expect(channelValueAt(updated, 'y', 89)).toBe(0);
      const samples = Array.from({ length: 90 }, (_, f) => channelValueAt(updated, 'y', f));
      expect(Math.max(...samples)).toBeGreaterThan(5);
      expect(Math.min(...samples)).toBeLessThan(-5);
    }

    const zoomCmds = buildMotionPresetCommands(clip, 'dramaticFocusZoom');
    const zoomed = simulate(project, zoomCmds);
    expect(zoomed.ok).toBe(true);
    if (zoomed.ok) {
      const updated = zoomed.value.project.clips[clip.id] as Clip;
      expect(channelValueAt(updated, 'scale', 0)).toBe(1);
      expect(channelValueAt(updated, 'scale', 45)).toBeCloseTo(1.45, 3);
      expect(channelValueAt(updated, 'scale', 89)).toBe(1);
    }
  });

  it('replaces existing keys on touched channels only when replaceExisting is true', () => {
    const clip = makeFixtureClip({
      keys: {
        scale: [
          { at: 5, value: 0.5, ease: 'linear' },
          { at: 40, value: 1.2, ease: 'linear' },
        ],
        rotate: [{ at: 10, value: 15, ease: 'linear' }],
      },
    });
    const project = projectWithClips([clip]);

    const layerCmds = buildMotionPresetCommands(clip, 'heroPopIn', { replaceExisting: false });
    expect(layerCmds.some((c) => c.op === 'key.remove')).toBe(false);

    const replaceCmds = buildMotionPresetCommands(clip, 'heroPopIn', { replaceExisting: true });
    const removals = replaceCmds.filter((c) => c.op === 'key.remove');
    expect(removals).toHaveLength(2);
    const sim = simulate(project, replaceCmds);
    expect(sim.ok).toBe(true);
    if (sim.ok) {
      const updated = sim.value.project.clips[clip.id] as Clip;
      // Rotate is untouched; scale only has the preset keys.
      expect(updated.keys.rotate).toEqual([{ at: 10, value: 15, ease: 'linear' }]);
      expect(updated.keys.scale?.map((k) => k.at)).toEqual([0, 17]);
    }
  });

  it('handles 1-frame clips without emitting duplicate timestamps', () => {
    const clip = makeFixtureClip({ in: 5, length: 1 });
    const cmds = buildMotionPresetCommands(clip, 'heroPopIn');
    const seen = new Set<string>();
    for (const cmd of cmds) {
      expect(cmd.op).toBe('key.set');
      if (cmd.op === 'key.set') {
        const key = `${cmd.channel}:${cmd.key.at}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        expect(cmd.key.at).toBe(5);
      }
    }
  });

  it('rejects invalid preset IDs and out-of-range intensity', () => {
    const clip = makeFixtureClip();
    expect(() => buildMotionPresetCommands(clip, 'bogus' as never)).toThrow();
    expect(() => buildMotionPresetCommands(clip, 'heroPopIn', { intensity: -1 })).toThrow();
    expect(() => buildMotionPresetCommands(clip, 'heroPopIn', { intensity: Number.NaN })).toThrow();
  });
});

describe('buildStaggeredEntranceCommands', () => {
  it('offsets entrance timing across multiple clips and respects clip.in and clip.length', () => {
    const c1 = makeFixtureClip({ id: 'clip_one', start: 0, in: 0, length: 90 });
    const c2 = makeFixtureClip({ id: 'clip_two', start: 0, in: 10, length: 90 });
    const c3 = makeFixtureClip({ id: 'clip_three', start: 0, in: 5, length: 12 });

    const cmds = buildStaggeredEntranceCommands([c1, c2, c3], 'glideFromLeft', 8, {
      durationFrames: 16,
    });

    const firstX = (id: string) => cmds.find((c) => c.op === 'key.set' && c.id === id && c.channel === 'x');
    const k1 = firstX('clip_one');
    const k2 = firstX('clip_two');
    const k3 = firstX('clip_three');
    expect(k1?.op === 'key.set' && k1.key.at).toBe(0);
    expect(k2?.op === 'key.set' && k2.key.at).toBe(18); // in=10 + offset=8
    expect(k3?.op === 'key.set' && k3.key.at).toBe(16); // clamped to in+length-1 = 5+12-1
  });
});
