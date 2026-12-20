import { clipEnd, type Project } from '@motion-studio/core';

export type SnapKind = 'playhead' | 'beat' | 'marker' | 'clip-start' | 'clip-end';

export type SnapTarget = {
  frame: number;
  kind: SnapKind;
};

export type SnapResult = {
  frame: number;
  snappedTo: number | null;
  kind?: SnapKind;
};

const PRIORITY: Record<SnapKind, number> = {
  playhead: 0,
  beat: 1,
  marker: 2,
  'clip-start': 3,
  'clip-end': 4,
};

/** Collect all magnetic snap targets (playhead, markers/beats, and other clip edges). */
export function computeSnapTargets({
  project,
  excludeClipId,
  playheadFrame,
}: {
  project: Project;
  excludeClipId?: string;
  playheadFrame: number;
}): SnapTarget[] {
  const targets: SnapTarget[] = [{ frame: playheadFrame, kind: 'playhead' }];
  for (const marker of Object.values(project.markers)) {
    targets.push({ frame: marker.at, kind: marker.label === 'beat' ? 'beat' : 'marker' });
  }
  for (const clip of Object.values(project.clips)) {
    if (excludeClipId !== undefined && clip.id === excludeClipId) continue;
    targets.push({ frame: clip.start, kind: 'clip-start' });
    targets.push({ frame: clipEnd(clip), kind: 'clip-end' });
  }
  return targets.sort((a, b) => a.frame - b.frame || PRIORITY[a.kind] - PRIORITY[b.kind]);
}

/** Snap a candidate frame to the nearest target within thresholdFrames, with kind priority on ties. */
export function snapFrame(
  candidate: number,
  targets: SnapTarget[],
  thresholdFrames: number,
  options?: { bypass?: boolean },
): SnapResult {
  if (options?.bypass || thresholdFrames <= 0 || targets.length === 0) {
    return { frame: candidate, snappedTo: null };
  }
  let best: SnapTarget | null = null;
  let bestDistance = Infinity;
  for (const target of targets) {
    const distance = Math.abs(target.frame - candidate);
    if (distance > thresholdFrames) continue;
    if (
      best === null ||
      distance < bestDistance ||
      (distance === bestDistance && PRIORITY[target.kind] < PRIORITY[best.kind])
    ) {
      best = target;
      bestDistance = distance;
    }
  }
  if (!best) return { frame: candidate, snappedTo: null };
  return { frame: best.frame, snappedTo: best.frame, kind: best.kind };
}
