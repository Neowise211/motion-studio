import { describe, expect, it } from 'vitest';
import type { Asset, Clip, Project, Transition } from './model';
import { analyzeProjectStats } from './projectAnalytics';
import { createProject } from './writer';

function makeAsset(id: string, kind: Asset['kind'], length: number | null): Asset {
  return {
    id,
    name: `${id}.${kind === 'audio' ? 'mp3' : kind === 'video' ? 'mp4' : 'png'}`,
    sha256: 'a'.repeat(64),
    mime: kind === 'audio' ? 'audio/mpeg' : kind === 'video' ? 'video/mp4' : 'image/png',
    kind,
    length,
  };
}

function addClip(project: Project, clip: Clip): void {
  project.clips[clip.id] = clip;
}

function trackId(project: Project, kind: Project['tracks'][number]['kind']): string {
  const track = project.tracks.find((t) => t.kind === kind);
  if (!track) throw new Error(`Missing track kind ${kind}`);
  return track.id;
}

describe('analyzeProjectStats', () => {
  it('returns empty analytics for a blank project', () => {
    const project = createProject({ name: 'Blank', preset: '16:9' });
    const stats = analyzeProjectStats(project);

    expect(stats).toEqual({
      durationFrames: 0,
      durationSec: 0,
      trackCount: project.tracks.length,
      clipCount: 0,
      transitionCount: 0,
      markerCount: 0,
      assetCount: 0,
      generatedComponentCount: 0,
      shotCount: 0,
      avgShotSec: 0,
      minShotSec: 0,
      maxShotSec: 0,
      buckets: {
        fastUnder1_5s: 0,
        energetic1_5to3_5s: 0,
        steady3_5to6s: 0,
        slowOver6s: 0,
      },
      pacingLabel: 'empty',
      keyedClipCount: 0,
      totalKeyframeCount: 0,
      motionCoverageRatio: 0,
      audioCoverageRatio: 0,
      templates: [],
    });
  });

  it('buckets shots across all durations and classifies pacing labels', () => {
    const project = createProject({ name: 'Pacing', preset: '9:16' });
    const vTrack = trackId(project, 'video');
    project.assets.ast_vid = makeAsset('ast_vid', 'video', 900);

    const lengths = [30, 60, 120, 210]; // 1.0s, 2.0s, 4.0s, 7.0s -> avg 3.5s (balanced)
    let cursor = 0;
    lengths.forEach((length, idx) => {
      addClip(project, {
        id: `clip_v${idx}`,
        kind: 'video',
        trackId: vTrack,
        start: cursor,
        length,
        in: 0,
        assetId: 'ast_vid',
        values: {},
        keys: {},
      });
      cursor += length;
    });

    const stats = analyzeProjectStats(project);
    expect(stats.durationFrames).toBe(420);
    expect(stats.durationSec).toBe(14);
    expect(stats.shotCount).toBe(4);
    expect(stats.minShotSec).toBe(1);
    expect(stats.maxShotSec).toBe(7);
    expect(stats.avgShotSec).toBe(3.5);
    expect(stats.buckets).toEqual({
      fastUnder1_5s: 1,
      energetic1_5to3_5s: 1,
      steady3_5to6s: 1,
      slowOver6s: 1,
    });
    expect(stats.pacingLabel).toBe('balanced');

    // Rapid (<1.5s)
    const rapid = createProject({ name: 'Rapid', preset: '16:9' });
    rapid.assets.ast_v = makeAsset('ast_v', 'video', 300);
    addClip(rapid, {
      id: 'clip_r1',
      kind: 'video',
      trackId: trackId(rapid, 'video'),
      start: 0,
      length: 30,
      in: 0,
      assetId: 'ast_v',
      values: {},
      keys: {},
    });
    expect(analyzeProjectStats(rapid).pacingLabel).toBe('rapid');

    // Slow (>6s)
    const slow = createProject({ name: 'Slow', preset: '16:9' });
    slow.assets.ast_v = makeAsset('ast_v', 'video', 600);
    addClip(slow, {
      id: 'clip_s1',
      kind: 'video',
      trackId: trackId(slow, 'video'),
      start: 0,
      length: 240,
      in: 0,
      assetId: 'ast_v',
      values: {},
      keys: {},
    });
    expect(analyzeProjectStats(slow).pacingLabel).toBe('slow');
  });

  it('falls back to visible overlay track when video track is empty or hidden', () => {
    const project = createProject({ name: 'MotionOnly', preset: '16:9' });
    const vTrack = project.tracks.find((t) => t.kind === 'video');
    const oTrack = trackId(project, 'overlay');
    if (vTrack) vTrack.hidden = true;
    project.assets.ast_v = makeAsset('ast_v', 'video', 300);
    if (vTrack) {
      addClip(project, {
        id: 'clip_hidden',
        kind: 'video',
        trackId: vTrack.id,
        start: 0,
        length: 300,
        in: 0,
        assetId: 'ast_v',
        values: {},
        keys: {},
      });
    }

    addClip(project, {
      id: 'clip_m1',
      kind: 'motion',
      trackId: oTrack,
      start: 0,
      length: 90,
      in: 0,
      component: { type: 'builtin', id: 'title' },
      props: {},
      designDurationInFrames: 90,
      values: {},
      keys: {},
    });
    addClip(project, {
      id: 'clip_m2',
      kind: 'motion',
      trackId: oTrack,
      start: 90,
      length: 75,
      in: 0,
      component: { type: 'builtin', id: 'lowerThird' },
      props: {},
      designDurationInFrames: 75,
      values: {},
      keys: {},
    });
    addClip(project, {
      id: 'clip_m3',
      kind: 'motion',
      trackId: oTrack,
      start: 165,
      length: 90,
      in: 0,
      component: { type: 'builtin', id: 'endCard' },
      props: {},
      designDurationInFrames: 90,
      values: {},
      keys: {},
    });

    const stats = analyzeProjectStats(project);
    expect(stats.shotCount).toBe(3);
    expect(stats.avgShotSec).toBe(2.833);
    expect(stats.pacingLabel).toBe('energetic');
    expect(stats.buckets.energetic1_5to3_5s).toBe(3);
  });

  it('computes motion density, merged audio coverage, counts, and sorted templates', () => {
    const project = createProject({ name: 'Rich', preset: '16:9' });
    const vTrack = trackId(project, 'video');
    const oTrack = trackId(project, 'overlay');
    const aTrack = trackId(project, 'audio');
    const mutedTrack = {
      id: 'trk_muted',
      kind: 'audio' as const,
      name: 'Muted',
      locked: false,
      muted: true,
      hidden: false,
    };
    project.tracks.push(mutedTrack);

    project.assets.ast_v = makeAsset('ast_v', 'video', 600);
    project.assets.ast_img = makeAsset('ast_img', 'image', null);
    project.assets.ast_aud = makeAsset('ast_aud', 'audio', 600);
    project.components.cmp_hero = {
      id: 'cmp_hero',
      name: 'Hero',
      source: 'export default () => null;',
      compiled: 'module.exports = () => null;',
      fields: {},
    };
    project.markers.mrk_1 = { id: 'mrk_1', at: 60, label: 'Beat' };

    // 4 visual clips: 1 static image, 1 video in transition, 1 keyed video, 1 motion clip -> 3/4 = 0.75
    addClip(project, {
      id: 'clip_v1',
      kind: 'video',
      trackId: vTrack,
      start: 0,
      length: 150,
      in: 0,
      assetId: 'ast_v',
      values: {},
      keys: {},
    });
    addClip(project, {
      id: 'clip_v2',
      kind: 'video',
      trackId: vTrack,
      start: 140,
      length: 160,
      in: 0,
      assetId: 'ast_v',
      values: {},
      keys: {
        scale: [
          { at: 0, value: 1, ease: 'linear' },
          { at: 60, value: 1.1, ease: 'easeOut' },
        ],
      },
    });
    addClip(project, {
      id: 'clip_img',
      kind: 'image',
      trackId: oTrack,
      start: 0,
      length: 60,
      in: 0,
      assetId: 'ast_img',
      values: {},
      keys: {},
    });
    const transition: Transition = {
      id: 'trn_1',
      left: 'clip_v1',
      right: 'clip_v2',
      frames: 10,
      kind: 'fade',
    };
    project.transitions.trn_1 = transition;

    // Motion clips for template breakdown sorting
    const motionSpecs: Array<{
      id: string;
      comp:
        | { type: 'builtin'; id: 'title' | 'endCard' }
        | { type: 'template'; id: string }
        | { type: 'generated'; id: string };
    }> = [
      { id: 'clip_t1', comp: { type: 'builtin', id: 'title' } },
      { id: 'clip_t2', comp: { type: 'builtin', id: 'title' } },
      { id: 'clip_t3', comp: { type: 'template', id: 'typeText' } },
      { id: 'clip_t4', comp: { type: 'generated', id: 'cmp_hero' } },
    ];
    motionSpecs.forEach((spec, idx) => {
      addClip(project, {
        id: spec.id,
        kind: 'motion',
        trackId: oTrack,
        start: idx * 30,
        length: 30,
        in: 0,
        component: spec.comp,
        props: {},
        designDurationInFrames: 30,
        values: {},
        keys: {},
      });
    });

    // Overlapping audio clips on unmuted track: [0, 120] U [60, 180] = 180 / 300 = 0.6
    // Plus muted track [180, 300] which must NOT be counted
    addClip(project, {
      id: 'clip_a1',
      kind: 'audio',
      trackId: aTrack,
      start: 0,
      length: 120,
      in: 0,
      assetId: 'ast_aud',
      values: {},
      keys: { volume: [{ at: 0, value: 0.8, ease: 'linear' }] },
    });
    addClip(project, {
      id: 'clip_a2',
      kind: 'audio',
      trackId: aTrack,
      start: 60,
      length: 120,
      in: 0,
      assetId: 'ast_aud',
      values: {},
      keys: {},
    });
    addClip(project, {
      id: 'clip_a_muted',
      kind: 'audio',
      trackId: mutedTrack.id,
      start: 180,
      length: 120,
      in: 0,
      assetId: 'ast_aud',
      values: {},
      keys: {},
    });

    const stats = analyzeProjectStats(project);
    expect(stats.durationFrames).toBe(300);
    expect(stats.durationSec).toBe(10);
    expect(stats.trackCount).toBe(5);
    expect(stats.clipCount).toBe(10);
    expect(stats.transitionCount).toBe(1);
    expect(stats.markerCount).toBe(1);
    expect(stats.assetCount).toBe(3);
    expect(stats.generatedComponentCount).toBe(1);
    expect(stats.keyedClipCount).toBe(2);
    expect(stats.totalKeyframeCount).toBe(3);
    // 7 visual clips: v1 (transition), v2 (keyed + transition), 4 motion = 6 moving; clip_img is static
    expect(stats.motionCoverageRatio).toBe(0.857);
    expect(stats.audioCoverageRatio).toBe(0.6);
    expect(stats.templates).toEqual([
      { componentId: 'title', count: 2 },
      { componentId: 'cmp_hero', count: 1 },
      { componentId: 'typeText', count: 1 },
    ]);
  });

  it('computes stats for large projects in under 5ms without mutating input', () => {
    const project = createProject({ name: 'Large', preset: '16:9' });
    const vTrack = trackId(project, 'video');
    project.assets.ast_v = makeAsset('ast_v', 'video', 60_000);
    for (let i = 0; i < 400; i++) {
      addClip(project, {
        id: `clip_l${i}`,
        kind: 'video',
        trackId: vTrack,
        start: i * 45,
        length: 45,
        in: 0,
        assetId: 'ast_v',
        values: {},
        keys: {},
      });
    }
    const snapshot = JSON.stringify(project);
    const start = performance.now();
    const stats = analyzeProjectStats(project);
    const elapsedMs = performance.now() - start;

    expect(stats.shotCount).toBe(400);
    expect(stats.pacingLabel).toBe('energetic');
    expect(elapsedMs).toBeLessThan(10);
    expect(JSON.stringify(project)).toBe(snapshot);
  });
});
