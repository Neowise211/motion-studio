// Pure, read-only project pacing and composition analytics engine.
import type { Clip, Project, Track } from './model';
import { clipEnd, projectDuration } from './time';

export type PacingLabel = 'rapid' | 'energetic' | 'balanced' | 'slow' | 'empty';

export interface ShotPacingBuckets {
  fastUnder1_5s: number;
  energetic1_5to3_5s: number;
  steady3_5to6s: number;
  slowOver6s: number;
}

export interface TemplateUsage {
  componentId: string;
  count: number;
}

export interface ProjectAnalytics {
  durationFrames: number;
  durationSec: number;
  trackCount: number;
  clipCount: number;
  transitionCount: number;
  markerCount: number;
  assetCount: number;
  generatedComponentCount: number;
  shotCount: number;
  avgShotSec: number;
  minShotSec: number;
  maxShotSec: number;
  buckets: ShotPacingBuckets;
  pacingLabel: PacingLabel;
  keyedClipCount: number;
  totalKeyframeCount: number;
  motionCoverageRatio: number;
  audioCoverageRatio: number;
  templates: TemplateUsage[];
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return round3(value);
}

function clipKeyframeCount(clip: Clip): number {
  let count = 0;
  for (const keys of Object.values(clip.keys)) count += keys.length;
  return count;
}

function selectPrimaryShots(
  tracks: readonly Track[],
  clipsByTrack: ReadonlyMap<string, readonly Clip[]>,
): readonly Clip[] {
  const pickBestTrack = (kind: Track['kind']): readonly Clip[] => {
    let best: readonly Clip[] = [];
    for (const track of tracks) {
      if (track.kind !== kind || track.hidden) continue;
      const trackClips = clipsByTrack.get(track.id);
      if (!trackClips || trackClips.length === 0) continue;
      if (trackClips.length > best.length) best = trackClips;
    }
    return best;
  };
  const videoShots = pickBestTrack('video');
  if (videoShots.length > 0) return videoShots;
  return pickBestTrack('overlay');
}

function classifyPacing(shotCount: number, avgShotSec: number): PacingLabel {
  if (shotCount === 0) return 'empty';
  if (avgShotSec < 1.5) return 'rapid';
  if (avgShotSec < 3.5) return 'energetic';
  if (avgShotSec <= 6) return 'balanced';
  return 'slow';
}

function mergedCoverageFrames(intervals: Array<[number, number]>): number {
  if (intervals.length === 0) return 0;
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const first = intervals[0] as [number, number];
  let curStart = first[0];
  let curEnd = first[1];
  let total = 0;
  for (let i = 1; i < intervals.length; i++) {
    const [start, end] = intervals[i] as [number, number];
    if (start <= curEnd) {
      if (end > curEnd) curEnd = end;
    } else {
      total += curEnd - curStart;
      curStart = start;
      curEnd = end;
    }
  }
  return total + (curEnd - curStart);
}

/**
 * Computes deterministic pacing, rhythm, motion density, audio coverage, and template usage stats
 * for a project snapshot without mutating it.
 */
export function analyzeProjectStats(project: Project): ProjectAnalytics {
  const fps = project.fps > 0 ? project.fps : 30;
  const clips = Object.values(project.clips);
  const clipCount = clips.length;
  const durationFrames = clipCount === 0 ? 0 : projectDuration(project);
  const durationSec = round3(durationFrames / fps);

  const trackById = new Map<string, Track>();
  for (const track of project.tracks) trackById.set(track.id, track);

  const clipsByTrack = new Map<string, Clip[]>();
  const transitionClips = new Set<string>();
  for (const trn of Object.values(project.transitions)) {
    transitionClips.add(trn.left);
    transitionClips.add(trn.right);
  }

  let keyedClipCount = 0;
  let totalKeyframeCount = 0;
  let visualClipCount = 0;
  let movingVisualClipCount = 0;
  const audioIntervals: Array<[number, number]> = [];
  const templateCounts = new Map<string, number>();

  for (const clip of clips) {
    const trackList = clipsByTrack.get(clip.trackId);
    if (trackList) trackList.push(clip);
    else clipsByTrack.set(clip.trackId, [clip]);

    const keyCount = clipKeyframeCount(clip);
    if (keyCount > 0) {
      keyedClipCount += 1;
      totalKeyframeCount += keyCount;
    }

    if (clip.kind === 'audio') {
      const track = trackById.get(clip.trackId);
      if (track && !track.muted && durationFrames > 0) {
        const start = Math.max(0, clip.start);
        const end = Math.min(durationFrames, clipEnd(clip));
        if (end > start) audioIntervals.push([start, end]);
      }
      continue;
    }

    if (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'motion') {
      visualClipCount += 1;
      if (keyCount > 0 || transitionClips.has(clip.id) || clip.kind === 'motion') {
        movingVisualClipCount += 1;
      }
    }

    if (clip.kind === 'motion') {
      const componentId = clip.component.id;
      templateCounts.set(componentId, (templateCounts.get(componentId) ?? 0) + 1);
    }
  }

  const shots = selectPrimaryShots(project.tracks, clipsByTrack);
  const buckets: ShotPacingBuckets = {
    fastUnder1_5s: 0,
    energetic1_5to3_5s: 0,
    steady3_5to6s: 0,
    slowOver6s: 0,
  };

  let shotCount = 0;
  let sumShotSec = 0;
  let minShotSec = 0;
  let maxShotSec = 0;

  if (shots.length > 0) {
    shotCount = shots.length;
    minShotSec = Number.POSITIVE_INFINITY;
    maxShotSec = Number.NEGATIVE_INFINITY;
    for (const shot of shots) {
      const sec = shot.length / fps;
      sumShotSec += sec;
      if (sec < minShotSec) minShotSec = sec;
      if (sec > maxShotSec) maxShotSec = sec;
      if (sec < 1.5) buckets.fastUnder1_5s += 1;
      else if (sec < 3.5) buckets.energetic1_5to3_5s += 1;
      else if (sec <= 6) buckets.steady3_5to6s += 1;
      else buckets.slowOver6s += 1;
    }
    minShotSec = round3(minShotSec);
    maxShotSec = round3(maxShotSec);
  }

  const avgShotSec = shotCount === 0 ? 0 : round3(sumShotSec / shotCount);
  const pacingLabel = classifyPacing(shotCount, avgShotSec);
  const motionCoverageRatio = visualClipCount === 0 ? 0 : clamp01(movingVisualClipCount / visualClipCount);
  const audioCoverageRatio =
    durationFrames === 0 ? 0 : clamp01(mergedCoverageFrames(audioIntervals) / durationFrames);

  const templates: TemplateUsage[] = [...templateCounts.entries()]
    .map(([componentId, count]) => ({ componentId, count }))
    .sort((a, b) => b.count - a.count || a.componentId.localeCompare(b.componentId));

  return {
    durationFrames,
    durationSec,
    trackCount: project.tracks.length,
    clipCount,
    transitionCount: Object.keys(project.transitions).length,
    markerCount: Object.keys(project.markers).length,
    assetCount: Object.keys(project.assets).length,
    generatedComponentCount: Object.keys(project.components).length,
    shotCount,
    avgShotSec,
    minShotSec,
    maxShotSec,
    buckets,
    pacingLabel,
    keyedClipCount,
    totalKeyframeCount,
    motionCoverageRatio,
    audioCoverageRatio,
    templates,
  };
}
