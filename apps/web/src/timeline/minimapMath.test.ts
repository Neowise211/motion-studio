import { type Clip, createProject, type Project } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  computeMinimapBars,
  formatMinimapTimecode,
  frameFromMinimapX,
  frameToMinimapPct,
  MINIMAP_COLORS,
} from './minimapMath';

function makeClip(overrides: Partial<Clip> & Pick<Clip, 'id' | 'trackId' | 'start' | 'length'>): Clip {
  return {
    kind: 'video',
    assetId: 'ast_sample',
    in: 0,
    keys: {},
    values: {},
    ...overrides,
  } as Clip;
}

describe('computeMinimapBars', () => {
  it('handles an empty project safely with unit duration', () => {
    const project = createProject({ name: 'Empty', preset: '16:9' });
    const layout = computeMinimapBars(project);
    expect(layout.totalFrames).toBe(1);
    expect(layout.lanes).toHaveLength(project.tracks.length);
    // Front-most track is rendered first to match Timeline.tsx.
    expect(layout.lanes.map((l) => l.id)).toEqual(project.tracks.map((t) => t.id).reverse());
    expect(layout.lanes.every((l) => l.bars.length === 0)).toBe(true);
    expect(layout.markers).toEqual([]);
  });

  it('normalizes clip bars with semantic track colors and sorted order', () => {
    const base = createProject({ name: 'Multi', preset: '16:9' });
    const [video, overlay, audio, caption] = base.tracks;
    if (!video || !overlay || !audio || !caption) throw new Error('Expected 4 default tracks');

    const project: Project = {
      ...base,
      tracks: base.tracks.map((t) => (t.id === audio.id ? { ...t, muted: true } : t)),
      clips: {
        clip_v2: makeClip({ id: 'clip_v2', trackId: video.id, start: 150, length: 150 }),
        clip_v1: makeClip({ id: 'clip_v1', trackId: video.id, start: 0, length: 90 }),
        clip_ov: makeClip({
          id: 'clip_ov',
          trackId: overlay.id,
          kind: 'motion',
          component: { type: 'builtin', id: 'title' },
          props: {},
          designDurationInFrames: 60,
          start: 60,
          length: 60,
        }),
        clip_au: makeClip({
          id: 'clip_au',
          trackId: audio.id,
          kind: 'audio',
          assetId: 'ast_audio',
          start: 30,
          length: 270,
        }),
        clip_cp: makeClip({
          id: 'clip_cp',
          trackId: caption.id,
          kind: 'caption',
          text: 'Hello',
          start: 90,
          length: 60,
        }),
      },
      markers: {
        mrk_b: { id: 'mrk_b', at: 240, label: 'Outro' },
        mrk_a: { id: 'mrk_a', at: 75, label: 'Hook' },
      },
    };

    const layout = computeMinimapBars(project);
    expect(layout.totalFrames).toBe(300);

    const videoLane = layout.lanes.find((l) => l.id === video.id);
    expect(videoLane?.dimmed).toBe(false);
    expect(videoLane?.bars.map((b) => b.id)).toEqual(['clip_v1', 'clip_v2']);
    expect(videoLane?.bars[0]).toMatchObject({
      kind: 'video',
      color: MINIMAP_COLORS.video,
      xPct: 0,
      widthPct: 30,
    });
    expect(videoLane?.bars[1]).toMatchObject({
      xPct: 50,
      widthPct: 50,
    });

    const overlayLane = layout.lanes.find((l) => l.id === overlay.id);
    expect(overlayLane?.bars[0]).toMatchObject({
      kind: 'overlay',
      color: MINIMAP_COLORS.overlay,
      xPct: 20,
      widthPct: 20,
    });

    const audioLane = layout.lanes.find((l) => l.id === audio.id);
    expect(audioLane?.dimmed).toBe(true);
    expect(audioLane?.bars[0]).toMatchObject({
      kind: 'audio',
      color: MINIMAP_COLORS.audio,
      xPct: 10,
      widthPct: 90,
    });

    const captionLane = layout.lanes.find((l) => l.id === caption.id);
    expect(captionLane?.bars[0]).toMatchObject({
      kind: 'caption',
      color: MINIMAP_COLORS.caption,
      xPct: 30,
      widthPct: 20,
    });

    expect(layout.markers).toEqual([
      { id: 'mrk_a', at: 75, label: 'Hook', xPct: 25 },
      { id: 'mrk_b', at: 240, label: 'Outro', xPct: 80 },
    ]);
  });

  it('expands total duration when a marker sits beyond the last clip', () => {
    const base = createProject({ name: 'Markers', preset: '9:16' });
    const video = base.tracks[0];
    if (!video) throw new Error('Expected video track');

    const project: Project = {
      ...base,
      clips: {
        clip_a: makeClip({ id: 'clip_a', trackId: video.id, start: 0, length: 100 }),
      },
      markers: {
        mrk_far: { id: 'mrk_far', at: 199, label: 'End cue' },
      },
    };

    const layout = computeMinimapBars(project);
    expect(layout.totalFrames).toBe(200);
    expect(layout.lanes.find((l) => l.id === video.id)?.bars[0]?.widthPct).toBeCloseTo(50, 5);
    expect(layout.markers[0]?.xPct).toBeCloseTo(99.5, 5);
  });

  it('skips orphan clips pointing to unknown tracks', () => {
    const base = createProject({ name: 'Orphan', preset: '16:9' });
    const project: Project = {
      ...base,
      clips: {
        clip_missing: makeClip({ id: 'clip_missing', trackId: 'trk_missing', start: 0, length: 60 }),
      },
    };
    const layout = computeMinimapBars(project);
    expect(layout.totalFrames).toBe(60);
    expect(layout.lanes.every((l) => l.bars.length === 0)).toBe(true);
  });
});

describe('frameFromMinimapX', () => {
  it('maps pointer positions linearly and clamps to [0, totalFrames - 1]', () => {
    expect(frameFromMinimapX(0, 0, 200, 100)).toBe(0);
    expect(frameFromMinimapX(200, 0, 200, 100)).toBe(99);
    expect(frameFromMinimapX(100, 0, 200, 100)).toBe(50);
    expect(frameFromMinimapX(150, 100, 200, 101)).toBe(25);
    expect(frameFromMinimapX(-50, 10, 200, 100)).toBe(0);
    expect(frameFromMinimapX(500, 10, 200, 100)).toBe(99);
  });

  it('returns 0 for degenerate widths, durations, or non-finite inputs', () => {
    expect(frameFromMinimapX(50, 0, 0, 100)).toBe(0);
    expect(frameFromMinimapX(50, 0, -20, 100)).toBe(0);
    expect(frameFromMinimapX(50, 0, 200, 1)).toBe(0);
    expect(frameFromMinimapX(50, 0, 200, 0)).toBe(0);
    expect(frameFromMinimapX(Number.NaN, 0, 200, 100)).toBe(0);
    expect(frameFromMinimapX(50, 0, Number.POSITIVE_INFINITY, 100)).toBe(0);
  });
});

describe('formatMinimapTimecode and frameToMinimapPct', () => {
  it('formats frame indices as MM:SS:FF at 30 fps', () => {
    expect(formatMinimapTimecode(0)).toBe('00:00:00');
    expect(formatMinimapTimecode(29)).toBe('00:00:29');
    expect(formatMinimapTimecode(30)).toBe('00:01:00');
    expect(formatMinimapTimecode(1845)).toBe('01:01:15');
    expect(formatMinimapTimecode(-10)).toBe('00:00:00');
  });

  it('clamps percentage projections safely', () => {
    expect(frameToMinimapPct(50, 200)).toBe(25);
    expect(frameToMinimapPct(-10, 200)).toBe(0);
    expect(frameToMinimapPct(300, 200)).toBe(100);
    expect(frameToMinimapPct(10, 0)).toBe(0);
  });
});
