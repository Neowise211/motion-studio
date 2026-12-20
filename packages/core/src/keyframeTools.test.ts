import { describe, expect, it } from 'vitest';
import {
  buildBatchEaseCommands,
  buildPasteKeyframesCommands,
  buildRetimeKeyframesCommands,
  buildReverseKeyframesCommands,
  extractClipKeyframes,
} from './keyframeTools';
import type { Clip, MotionClip } from './model';

function makeMotionClip(overrides: Partial<MotionClip> = {}): MotionClip {
  return {
    id: 'clip_src',
    trackId: 'trk_v1',
    kind: 'motion',
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: {},
    designDurationInFrames: 120,
    ...overrides,
  };
}

describe('extractClipKeyframes', () => {
  it('captures visible keyframes relative to clip.in and ignores keys outside the source window', () => {
    const clip = makeMotionClip({
      in: 10,
      length: 40,
      keys: {
        x: [
          { at: 5, value: -100, ease: 'linear' },
          { at: 10, value: 0, ease: 'easeOut' },
          { at: 30, value: 120, ease: { bezier: [0.2, 0.8, 0.2, 1] } },
          { at: 50, value: 200, ease: 'linear' }, // exclusive end: outside [10, 50)
        ],
        opacity: [{ at: 20, value: 0.5, ease: 'easeInOut' }],
        scale: [{ at: 0, value: 2, ease: 'linear' }], // entirely outside window
      },
    });

    const snap = extractClipKeyframes(clip);
    expect(snap.sourceLength).toBe(40);
    expect(snap.totalKeys).toBe(3);
    expect(Object.keys(snap.channels).sort()).toEqual(['opacity', 'x']);
    expect(snap.channels.x).toEqual([
      { offset: 0, value: 0, ease: 'easeOut' },
      { offset: 20, value: 120, ease: { bezier: [0.2, 0.8, 0.2, 1] } },
    ]);
    expect(snap.channels.opacity).toEqual([{ offset: 10, value: 0.5, ease: 'easeInOut' }]);

    // Clones bezier tuples so external mutation does not corrupt the snapshot.
    const bezier = snap.channels.x?.[1]?.ease;
    if (bezier && typeof bezier === 'object') bezier.bezier[0] = 0.99;
    expect(clip.keys.x?.[2]?.ease).toEqual({ bezier: [0.2, 0.8, 0.2, 1] });
  });
});

describe('buildPasteKeyframesCommands', () => {
  it('maps relative offsets into target clip source range and clamps overflows with deduplication', () => {
    const src = makeMotionClip({
      in: 10,
      length: 60,
      keys: {
        x: [
          { at: 10, value: 0, ease: 'easeOut' },
          { at: 40, value: 100, ease: 'linear' },
          { at: 65, value: 200, ease: 'backOut' },
        ],
        opacity: [
          { at: 10, value: 0, ease: 'easeIn' },
          { at: 25, value: 1, ease: 'linear' },
        ],
      },
    });
    const target = makeMotionClip({
      id: 'clip_dst',
      in: 20,
      length: 40, // valid source frames: [20, 59]
    });

    const snap = extractClipKeyframes(src);
    const cmds = buildPasteKeyframesCommands(target, snap, { offsetFrames: 5, channels: ['x'] });

    // Offsets [0, 30, 55] + in(20) + offset(5) => [25, 55, 80 -> clamped to 59]
    expect(cmds).toEqual([
      { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 25, value: 0, ease: 'easeOut' } },
      { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 55, value: 100, ease: 'linear' } },
      { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 59, value: 200, ease: 'backOut' } },
    ]);
  });

  it('removes existing visible keys on pasted channels when replaceExisting is true', () => {
    const src = makeMotionClip({
      keys: {
        x: [
          { at: 0, value: 10, ease: 'easeInOut' },
          { at: 20, value: 50, ease: 'linear' },
        ],
      },
    });
    const target = makeMotionClip({
      id: 'clip_dst',
      in: 10,
      length: 40,
      keys: {
        x: [
          { at: 5, value: -1, ease: 'linear' }, // outside visible window: preserved
          { at: 10, value: 99, ease: 'linear' }, // overwritten by new key at 10 (no redundant remove)
          { at: 25, value: 77, ease: 'linear' }, // removed
          { at: 60, value: 200, ease: 'linear' }, // outside visible window: preserved
        ],
      },
    });

    const cmds = buildPasteKeyframesCommands(target, extractClipKeyframes(src), { replaceExisting: true });
    expect(cmds).toEqual([
      { op: 'key.remove', id: 'clip_dst', channel: 'x', at: 25 },
      { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 10, value: 10, ease: 'easeInOut' } },
      { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 30, value: 50, ease: 'linear' } },
    ]);
  });

  it('skips prop:* channels when pasting onto a non-motion clip', () => {
    const src = makeMotionClip({
      keys: {
        opacity: [{ at: 0, value: 0.2, ease: 'linear' }],
        'prop:amplitude': [{ at: 0, value: 0.9, ease: 'linear' }],
      },
    });
    const caption: Clip = {
      id: 'clip_cap',
      trackId: 'trk_c1',
      kind: 'caption',
      start: 0,
      in: 0,
      length: 30,
      text: 'Hello',
      values: {},
      keys: {},
    };

    const cmds = buildPasteKeyframesCommands(caption, extractClipKeyframes(src));
    expect(cmds).toEqual([
      { op: 'key.set', id: 'clip_cap', channel: 'opacity', key: { at: 0, value: 0.2, ease: 'linear' } },
    ]);
  });
});

describe('buildReverseKeyframesCommands', () => {
  it('reverses values and segment easings across time on a channel', () => {
    const clip = makeMotionClip({
      in: 10,
      length: 50,
      keys: {
        y: [
          { at: 10, value: 0, ease: 'easeOut' },
          { at: 25, value: 40, ease: 'backOut' },
          { at: 40, value: 100, ease: 'linear' },
        ],
      },
    });

    const cmds = buildReverseKeyframesCommands(clip, 'y');
    expect(cmds).toEqual([
      { op: 'key.set', id: 'clip_src', channel: 'y', key: { at: 10, value: 100, ease: 'backOut' } },
      { op: 'key.set', id: 'clip_src', channel: 'y', key: { at: 25, value: 40, ease: 'easeOut' } },
      { op: 'key.set', id: 'clip_src', channel: 'y', key: { at: 40, value: 0, ease: 'linear' } },
    ]);
  });

  it('returns no commands for fewer than two visible keys or a symmetric curve', () => {
    const single = makeMotionClip({ keys: { x: [{ at: 0, value: 10, ease: 'linear' }] } });
    expect(buildReverseKeyframesCommands(single, 'x')).toEqual([]);

    const symmetric = makeMotionClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'easeInOut' },
          { at: 15, value: 100, ease: 'easeInOut' },
          { at: 30, value: 0, ease: 'easeInOut' },
        ],
      },
    });
    expect(buildReverseKeyframesCommands(symmetric, 'x')).toEqual([]);
  });
});

describe('buildRetimeKeyframesCommands', () => {
  it('compresses and stretches keyframe timing around the first visible keyframe', () => {
    const clip = makeMotionClip({
      in: 10,
      length: 40, // [10, 49]
      keys: {
        x: [
          { at: 15, value: 0, ease: 'easeOut' },
          { at: 25, value: 50, ease: 'linear' },
          { at: 35, value: 100, ease: 'linear' },
        ],
      },
    });

    // Compress 0.5x around frame 15 -> [15, 20, 25]
    expect(buildRetimeKeyframesCommands(clip, 'x', 0.5)).toEqual([
      { op: 'key.remove', id: 'clip_src', channel: 'x', at: 35 },
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 20, value: 50, ease: 'linear' } },
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 25, value: 100, ease: 'linear' } },
    ]);

    // Stretch 2x around frame 15 -> [15, 35, 55 -> clamped to 49]
    expect(buildRetimeKeyframesCommands(clip, 'x', 2)).toEqual([
      { op: 'key.remove', id: 'clip_src', channel: 'x', at: 25 },
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 35, value: 50, ease: 'linear' } },
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 49, value: 100, ease: 'linear' } },
    ]);
  });

  it('handles invalid scale factors and no-op scale cleanly', () => {
    const clip = makeMotionClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'linear' },
          { at: 20, value: 100, ease: 'linear' },
        ],
      },
    });
    expect(buildRetimeKeyframesCommands(clip, 'x', 0)).toEqual([]);
    expect(buildRetimeKeyframesCommands(clip, 'x', -1)).toEqual([]);
    expect(buildRetimeKeyframesCommands(clip, 'x', Number.NaN)).toEqual([]);
    expect(buildRetimeKeyframesCommands(clip, 'x', 1)).toEqual([]);
  });
});

describe('buildBatchEaseCommands', () => {
  it('applies an easing to every visible keyframe that differs', () => {
    const clip = makeMotionClip({
      keys: {
        scale: [
          { at: 0, value: 0.8, ease: 'linear' },
          { at: 15, value: 1.1, ease: 'backOut' },
          { at: 30, value: 1, ease: 'easeInOut' },
        ],
      },
    });

    expect(buildBatchEaseCommands(clip, 'scale', 'backOut')).toEqual([
      { op: 'key.set', id: 'clip_src', channel: 'scale', key: { at: 0, value: 0.8, ease: 'backOut' } },
      { op: 'key.set', id: 'clip_src', channel: 'scale', key: { at: 30, value: 1, ease: 'backOut' } },
    ]);
  });

  it('supports elasticOut, bounceOut, and bezier curves', () => {
    const clip = makeMotionClip({
      keys: {
        x: [{ at: 0, value: 0, ease: { bezier: [0.1, 0.2, 0.3, 0.4] } }],
      },
    });
    expect(buildBatchEaseCommands(clip, 'x', { bezier: [0.1, 0.2, 0.3, 0.4] })).toEqual([]);
    expect(buildBatchEaseCommands(clip, 'x', 'elasticOut')).toEqual([
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 0, value: 0, ease: 'elasticOut' } },
    ]);
    expect(buildBatchEaseCommands(clip, 'x', 'bounceOut')).toEqual([
      { op: 'key.set', id: 'clip_src', channel: 'x', key: { at: 0, value: 0, ease: 'bounceOut' } },
    ]);
  });
});
