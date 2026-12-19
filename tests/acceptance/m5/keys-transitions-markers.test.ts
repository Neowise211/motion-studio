// M5 locked acceptance: keyframes in source frames, declared-overlap transitions, markers. ADR-003, ADR-010.
import { channelValueAt, projectDuration, sourceFrameAt } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { apply, expectError, projectWithVideo, trackId, tryApply, videoClip } from '../helpers';

describe('M5 keyframes', () => {
  it('sets keys sorted by source frame, replaces at the same frame, and removes', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 100) }]);
    s = apply(s, [
      { op: 'key.set', id: 'clip_a', channel: 'opacity', key: { at: 50, value: 1, ease: 'linear' } },
      { op: 'key.set', id: 'clip_a', channel: 'opacity', key: { at: 0, value: 0, ease: 'easeInOut' } },
      { op: 'key.set', id: 'clip_a', channel: 'opacity', key: { at: 50, value: 0.8, ease: 'linear' } },
    ]);
    expect(s.project.clips.clip_a?.keys.opacity?.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [50, 0.8],
    ]);
    s = apply(s, [{ op: 'key.remove', id: 'clip_a', channel: 'opacity', at: 0 }]);
    expect(s.project.clips.clip_a?.keys.opacity).toHaveLength(1);
    expectError(tryApply(s, [{ op: 'key.remove', id: 'clip_a', channel: 'opacity', at: 7 }]), 'NOT_FOUND');
  });

  it('keeps the animation continuous across a split (keys live in source frames)', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 100) }]);
    s = apply(s, [
      { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 0, value: 0, ease: 'linear' } },
      { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 99, value: 990, ease: 'linear' } },
    ]);
    const before = s.project.clips.clip_a;
    if (!before) throw new Error('missing');
    const xAt = (t: number) => channelValueAt(before, 'x', sourceFrameAt(before, t));
    const expected = [39, 40, 41, 70].map(xAt);
    s = apply(s, [{ op: 'clip.split', id: 'clip_a', at: 40, rightId: 'clip_b' }]);
    const a = s.project.clips.clip_a;
    const b = s.project.clips.clip_b;
    if (!a || !b) throw new Error('missing pieces');
    const got = [
      channelValueAt(a, 'x', sourceFrameAt(a, 39)),
      channelValueAt(b, 'x', sourceFrameAt(b, 40)),
      channelValueAt(b, 'x', sourceFrameAt(b, 41)),
      channelValueAt(b, 'x', sourceFrameAt(b, 70)),
    ];
    expect(got).toEqual(expected);
  });
});

describe('M5 transitions', () => {
  function twoClips() {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 30, 100) },
    ]);
    return s;
  }
  const fade = (frames = 8) => ({
    op: 'transition.set' as const,
    transition: { id: 'trn_1', left: 'clip_a', right: 'clip_b', frames, kind: 'fade' as const },
  });

  it('adds a transition as a declared overlap in one batch (two 30-frame clips + 8 frames = 52)', () => {
    let s = twoClips();
    const v = trackId(s.project, 'video');
    expectError(tryApply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 22 }]), 'OVERLAP');
    s = apply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 22 }, fade(8)]);
    expect(s.project.transitions.trn_1).toMatchObject({ left: 'clip_a', right: 'clip_b', frames: 8 });
    expect(projectDuration(s.project)).toBe(52);
  });

  it('rejects a transition whose frames do not equal the overlap', () => {
    const s = twoClips();
    const v = trackId(s.project, 'video');
    expectError(tryApply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 22 }, fade(6)]), 'OVERLAP');
    expectError(tryApply(s, [fade(8)]), 'OVERLAP');
  });

  it('removes incident transitions when a clip is removed, and when concat packs the pair', () => {
    let s = twoClips();
    const v = trackId(s.project, 'video');
    s = apply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 22 }, fade(8)]);
    const removed = apply(s, [{ op: 'clip.remove', id: 'clip_a' }]);
    expect(Object.keys(removed.project.transitions)).toEqual([]);
    const packed = apply(s, [{ op: 'clips.concat', ids: ['clip_a', 'clip_b'], trackId: v, start: 0 }]);
    expect(Object.keys(packed.project.transitions)).toEqual([]);
    expect(packed.project.clips.clip_b?.start).toBe(30);
  });

  it('redirects the edge to the right piece when the left clip is split, and rejects cuts inside it', () => {
    let s = twoClips();
    const v = trackId(s.project, 'video');
    s = apply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 22 }, fade(8)]);
    expectError(
      tryApply(s, [{ op: 'clip.split', id: 'clip_a', at: 25, rightId: 'clip_a2' }]),
      'OUT_OF_RANGE',
    );
    s = apply(s, [{ op: 'clip.split', id: 'clip_a', at: 10, rightId: 'clip_a2' }]);
    expect(s.project.transitions.trn_1).toMatchObject({ left: 'clip_a2', right: 'clip_b' });
  });

  it('rejects a triple overlap even when each pair could be declared', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 22, 30) },
      fadeBetween('trn_1', 'clip_a', 'clip_b', 8),
    ]);
    // clip_c [26, 56) overlaps clip_b by 26 (declared) but also clip_a in [26, 30): three clips at once.
    expectError(
      tryApply(s, [
        { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 26, 30) },
        fadeBetween('trn_2', 'clip_b', 'clip_c', 26),
      ]),
      'OVERLAP',
    );
  });
});

function fadeBetween(id: string, left: string, right: string, frames: number) {
  return { op: 'transition.set' as const, transition: { id, left, right, frames, kind: 'fade' as const } };
}

describe('M5 markers', () => {
  it('sets, moves and removes markers', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'marker.set', id: 'mrk_1', at: 30, label: 'Beat' }]);
    s = apply(s, [{ op: 'marker.set', id: 'mrk_1', at: 45, label: 'Drop' }]);
    expect(s.project.markers.mrk_1).toMatchObject({ at: 45, label: 'Drop' });
    s = apply(s, [{ op: 'marker.remove', id: 'mrk_1' }]);
    expect(s.project.markers).toEqual({});
  });
});
