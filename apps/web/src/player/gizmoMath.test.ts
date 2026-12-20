import { type Clip, createProject, type Project, type Track } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  buildTransformCommands,
  clientDeltaToCompDelta,
  clipBaseBox,
  computeRotationFromPointer,
  computeScaleFromCorner,
  fittedStageRect,
  formatHudLabel,
  getGizmoTargetClip,
  getSnapTargets,
  snapPosition,
} from './gizmoMath';

function makeProject(clips: Clip[] = [], trackOverrides: Partial<Track> = {}): Project {
  const base = createProject({ name: 'Gizmo test', preset: '16:9' });
  const track: Track = {
    id: 'trk_main',
    kind: 'video',
    name: 'Main',
    locked: false,
    muted: false,
    hidden: false,
    ...trackOverrides,
  };
  return {
    ...base,
    tracks: [track],
    clips: Object.fromEntries(clips.map((c) => [c.id, c])),
  };
}

function makeMotionClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip_1',
    trackId: 'trk_main',
    kind: 'motion',
    component: { type: 'builtin', id: 'title' },
    props: {},
    start: 10,
    length: 60,
    in: 0,
    designDurationInFrames: 60,
    values: {},
    keys: {},
    ...overrides,
  } as Clip;
}

describe('fittedStageRect', () => {
  it('letterboxes wide containers and pillarboxes tall containers', () => {
    expect(fittedStageRect(800, 600, 1920, 1080)).toEqual({ x: 0, y: 75, width: 800, height: 450 });
    expect(fittedStageRect(800, 600, 1080, 1920)).toEqual({
      x: 231.25,
      y: 0,
      width: 337.5,
      height: 600,
    });
  });

  it('returns zero rect for non-positive dimensions', () => {
    expect(fittedStageRect(0, 400, 1920, 1080)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('clientDeltaToCompDelta', () => {
  it('scales client pointer deltas to composition pixels', () => {
    expect(clientDeltaToCompDelta(100, -50, { width: 960, height: 540 }, 1920, 1080)).toEqual({
      x: 200,
      y: -100,
    });
  });

  it('guards against zero-sized stage rects', () => {
    expect(clientDeltaToCompDelta(25, 30, { width: 0, height: 0 }, 1920, 1080)).toEqual({ x: 0, y: 0 });
  });
});

describe('snapPosition', () => {
  it('exposes center, rule-of-thirds, and action-safe targets', () => {
    const targets = getSnapTargets(1920, 1080);
    expect(targets.x.map((t) => t.pos)).toEqual([0, -320.06, 320.06, -864, 864]);
    expect(targets.y.map((t) => t.pos)).toEqual([0, -180.04, 180.04, -486, 486]);
  });

  it('snaps to center when within threshold and emits guides', () => {
    const result = snapPosition(10, -12, 1920, 1080, { threshold: 16 });
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.guides).toEqual([
      { axis: 'x', pos: 0, label: 'Center' },
      { axis: 'y', pos: 0, label: 'Middle' },
    ]);
  });

  it('snaps to rule-of-thirds and safe areas', () => {
    const thirds = snapPosition(330, -172, 1920, 1080, { threshold: 16 });
    expect(thirds.x).toBeCloseTo(1920 * 0.1667, 2);
    expect(thirds.y).toBeCloseTo(-1080 * 0.1667, 2);
    expect(thirds.guides.map((g) => g.label)).toEqual(['Right third', 'Upper third']);

    const safe = snapPosition(-855, 495, 1920, 1080, { threshold: 16 });
    expect(safe.x).toBe(-864);
    expect(safe.y).toBe(486);
    expect(safe.guides.map((g) => g.label)).toEqual(['Left safe', 'Bottom safe']);
  });

  it('bypasses snapping when disabled (Alt key held)', () => {
    const result = snapPosition(8, -6, 1920, 1080, { threshold: 16, disabled: true });
    expect(result).toEqual({ x: 8, y: -6, guides: [] });
  });

  it('leaves positions outside threshold untouched', () => {
    const result = snapPosition(120, -90, 1920, 1080, { threshold: 16 });
    expect(result).toEqual({ x: 120, y: -90, guides: [] });
  });
});

describe('computeScaleFromCorner', () => {
  it('scales proportionally by radial distance from clip center', () => {
    const next = computeScaleFromCorner({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 150, y: 0 }, 1);
    expect(next).toBe(1.5);
  });

  it('snaps to step increments when shift is held and clamps bounds', () => {
    expect(
      computeScaleFromCorner({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 123, y: 0 }, 1, { shift: true }),
    ).toBe(1.25);
    expect(computeScaleFromCorner({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }, 1)).toBe(0.05);
    expect(computeScaleFromCorner({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 1000, y: 0 }, 1)).toBe(10);
  });
});

describe('computeRotationFromPointer', () => {
  it('computes relative rotation delta across the ±180° seam', () => {
    const next = computeRotationFromPointer({ x: 0, y: 0 }, { x: -100, y: -1 }, { x: -100, y: 1 }, 0);
    expect(next).toBeCloseTo(-1.15, 1);
  });

  it('snaps rotation to 15° increments when shift is held', () => {
    const next = computeRotationFromPointer({ x: 0, y: 0 }, { x: 0, y: -100 }, { x: 35, y: -94 }, 0, {
      shift: true,
    });
    expect(next).toBe(15);
  });
});

describe('getGizmoTargetClip', () => {
  it('returns the clip when a single unlocked, visible visual clip contains the frame', () => {
    const clip = makeMotionClip();
    const project = makeProject([clip]);
    expect(getGizmoTargetClip(project, ['clip_1'], 10)).toBe(clip);
    expect(getGizmoTargetClip(project, ['clip_1'], 69)).toBe(clip);
    expect(getGizmoTargetClip(project, ['clip_1'], 9)).toBeNull();
    expect(getGizmoTargetClip(project, ['clip_1'], 70)).toBeNull();
  });

  it('excludes multi-selection, locked/hidden tracks, audio clips, and camera clips', () => {
    const clip = makeMotionClip();
    const audio: Clip = {
      id: 'clip_aud',
      trackId: 'trk_main',
      kind: 'audio',
      assetId: 'ast_1',
      start: 0,
      length: 60,
      in: 0,
      values: {},
      keys: {},
    };
    const camera = makeMotionClip({
      id: 'clip_cam',
      component: { type: 'template', id: 'camera' },
    } as Partial<Clip>);
    const project = makeProject([clip, audio, camera]);
    expect(getGizmoTargetClip(project, ['clip_1', 'clip_cam'], 20)).toBeNull();
    expect(getGizmoTargetClip(project, ['clip_aud'], 20)).toBeNull();
    expect(getGizmoTargetClip(project, ['clip_cam'], 20)).toBeNull();
    expect(getGizmoTargetClip(makeProject([clip], { locked: true }), ['clip_1'], 20)).toBeNull();
    expect(getGizmoTargetClip(makeProject([clip], { hidden: true }), ['clip_1'], 20)).toBeNull();
  });
});

describe('clipBaseBox', () => {
  it('uses asset aspect ratio when media dimensions are known', () => {
    const base = makeProject();
    const project: Project = {
      ...base,
      assets: {
        ast_img: {
          id: 'ast_img',
          name: 'square.png',
          sha256: 'a'.repeat(64),
          mime: 'image/png',
          kind: 'image',
          length: null,
          width: 1000,
          height: 1000,
        },
      },
    };
    const imageClip: Clip = {
      id: 'clip_img',
      trackId: 'trk_main',
      kind: 'image',
      assetId: 'ast_img',
      start: 0,
      length: 30,
      in: 0,
      values: {},
      keys: {},
    };
    expect(clipBaseBox(project, imageClip)).toEqual({ width: 1080, height: 1080 });
  });
});

describe('buildTransformCommands', () => {
  it('emits clip.value for unkeyed channels and key.set for keyed channels, skipping unchanged ones', () => {
    const clip = makeMotionClip({
      values: { x: 10, y: 0, scale: 1, rotate: 0 },
      keys: {
        x: [{ at: 0, value: 10, ease: 'easeIn' }],
      },
    });
    const cmds = buildTransformCommands(
      clip,
      15,
      { x: 10, y: 0, scale: 1, rotate: 0 },
      { x: 120, y: -40, scale: 1, rotate: 0 },
    );
    expect(cmds).toEqual([
      { op: 'key.set', id: 'clip_1', channel: 'x', key: { at: 15, value: 120, ease: 'linear' } },
      { op: 'clip.value', id: 'clip_1', channel: 'y', value: -40 },
    ]);
  });

  it('preserves existing key easing when overwriting a key at the current source frame', () => {
    const clip = makeMotionClip({
      keys: {
        rotate: [{ at: 12, value: 0, ease: 'easeOut' }],
      },
    });
    const cmds = buildTransformCommands(
      clip,
      12,
      { x: 0, y: 0, scale: 1, rotate: 0 },
      { x: 0, y: 0, scale: 1, rotate: 30 },
    );
    expect(cmds).toEqual([
      { op: 'key.set', id: 'clip_1', channel: 'rotate', key: { at: 12, value: 30, ease: 'easeOut' } },
    ]);
  });
});

describe('formatHudLabel', () => {
  it('formats move, scale, and rotate readouts', () => {
    expect(formatHudLabel('move', { x: 120.4, y: -39.6, scale: 1, rotate: 0 })).toBe('x: 120, y: -40');
    expect(formatHudLabel('scale', { x: 0, y: 0, scale: 1.254, rotate: 0 })).toBe('1.25×');
    expect(formatHudLabel('rotate', { x: 0, y: 0, scale: 1, rotate: 15 })).toBe('15°');
  });
});
