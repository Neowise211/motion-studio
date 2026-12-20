import { createProject } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { computeSnapTargets, snapFrame } from './snap';

function makeProject() {
  const base = createProject({ name: 'Snap test', preset: '16:9' });
  const trackId = base.tracks[0]?.id ?? '';
  return {
    ...base,
    clips: {
      clip_a: {
        id: 'clip_a',
        kind: 'video' as const,
        assetId: 'ast_1',
        trackId,
        start: 10,
        in: 0,
        length: 30,
        keys: {},
        values: {},
      },
      clip_b: {
        id: 'clip_b',
        kind: 'video' as const,
        assetId: 'ast_1',
        trackId,
        start: 60,
        in: 0,
        length: 40,
        keys: {},
        values: {},
      },
    },
    markers: {
      mrk_1: { id: 'mrk_1', at: 50, label: 'Marker 1' },
      mrk_beat: { id: 'mrk_beat', at: 75, label: 'beat' },
    },
  };
}

describe('computeSnapTargets', () => {
  it('collects playhead, markers, beat markers, and other clip edges while excluding the dragged clip', () => {
    const project = makeProject();
    const targets = computeSnapTargets({
      project,
      excludeClipId: 'clip_a',
      playheadFrame: 45,
    });
    expect(targets).toEqual([
      { frame: 45, kind: 'playhead' },
      { frame: 50, kind: 'marker' },
      { frame: 60, kind: 'clip-start' },
      { frame: 75, kind: 'beat' },
      { frame: 100, kind: 'clip-end' },
    ]);
  });

  it('keeps all clip edges when excludeClipId is omitted', () => {
    const project = makeProject();
    const targets = computeSnapTargets({
      project,
      playheadFrame: 120,
    });
    expect(targets.map((t) => t.frame)).toEqual([10, 40, 50, 60, 75, 100, 120]);
  });
});

describe('snapFrame', () => {
  it('selects the nearest target within threshold', () => {
    const targets = [
      { frame: 30, kind: 'clip-start' as const },
      { frame: 34, kind: 'marker' as const },
    ];
    expect(snapFrame(32.5, targets, 5)).toEqual({ frame: 34, snappedTo: 34, kind: 'marker' });
    expect(snapFrame(31, targets, 5)).toEqual({ frame: 30, snappedTo: 30, kind: 'clip-start' });
  });

  it('respects the threshold cutoff inclusively', () => {
    const targets = [{ frame: 50, kind: 'clip-end' as const }];
    expect(snapFrame(45, targets, 5)).toEqual({ frame: 50, snappedTo: 50, kind: 'clip-end' });
    expect(snapFrame(44.9, targets, 5)).toEqual({ frame: 44.9, snappedTo: null });
  });

  it('prioritizes playhead over beat, marker, clip-start, and clip-end on ties', () => {
    const shared = [
      { frame: 50, kind: 'clip-end' as const },
      { frame: 50, kind: 'clip-start' as const },
      { frame: 50, kind: 'marker' as const },
      { frame: 50, kind: 'beat' as const },
      { frame: 50, kind: 'playhead' as const },
    ];
    expect(snapFrame(48, shared, 5)).toEqual({ frame: 50, snappedTo: 50, kind: 'playhead' });
    expect(snapFrame(48, shared.slice(0, 4), 5)).toEqual({ frame: 50, snappedTo: 50, kind: 'beat' });
    expect(snapFrame(48, shared.slice(0, 3), 5)).toEqual({ frame: 50, snappedTo: 50, kind: 'marker' });
    expect(snapFrame(48, shared.slice(0, 2), 5)).toEqual({ frame: 50, snappedTo: 50, kind: 'clip-start' });
  });

  it('supports bypassing snapping or zero threshold', () => {
    const targets = [{ frame: 50, kind: 'playhead' as const }];
    expect(snapFrame(49, targets, 5, { bypass: true })).toEqual({ frame: 49, snappedTo: null });
    expect(snapFrame(49, targets, 0)).toEqual({ frame: 49, snappedTo: null });
    expect(snapFrame(49, [], 5)).toEqual({ frame: 49, snappedTo: null });
  });
});
