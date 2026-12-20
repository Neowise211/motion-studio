// Pure, composable timeline editing command generators. Every generator returns validated Command arrays
// ready to be committed atomically as a single undoable batch through the writer.
import type { Command } from './commands';
import { type Clip, MAX_FRAMES, type Project, type Transition } from './model';
import { checkOccupancy } from './occupancy';
import { clipEnd } from './time';
import { newId } from './writer';

function isTrackEditable(project: Project, trackId: string): boolean {
  const track = project.tracks.find((t) => t.id === trackId);
  return track !== undefined && !track.locked;
}

function trackClipsSorted(project: Project, trackId: string): Clip[] {
  return Object.values(project.clips)
    .filter((clip) => clip.trackId === trackId)
    .sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Remove `clipId` (plus any transitions attached to it) and shift all later clips on the same track earlier
 * to close the gap without creating overlaps. Transitions between later clips shift together and stay intact.
 *
 * When the deleted clip participated in a transition, the shift is capped so later clips never overlap the
 * preceding clip or move before frame 0.
 */
export function buildRippleDeleteCommands(project: Project, clipId: string): Command[] {
  const target = project.clips[clipId];
  if (!target || !isTrackEditable(project, target.trackId)) return [];

  const commands: Command[] = [];
  for (const edge of Object.values(project.transitions)) {
    if (edge.left === clipId || edge.right === clipId) {
      commands.push({ op: 'transition.remove', id: edge.id });
    }
  }
  commands.push({ op: 'clip.remove', id: clipId });

  const row = trackClipsSorted(project, target.trackId).filter((clip) => clip.id !== clipId);
  const earlier = row.filter((clip) => clip.start < target.start);
  const later = row.filter((clip) => clip.start >= target.start);
  const firstLater = later[0];
  if (!firstLater) return commands;

  const prevEnd = earlier.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
  const shift = Math.min(target.length, Math.max(0, firstLater.start - prevEnd));
  if (shift > 0) {
    for (const clip of later) {
      commands.push({ op: 'clip.move', id: clip.id, trackId: clip.trackId, start: clip.start - shift });
    }
  }
  return commands;
}

/**
 * Clone `clipId` (preserving props, values, keys, source offset, and designDurationInFrames) immediately after
 * the original clip on the same track, advancing to the next free gap if that slot is occupied.
 */
export function buildDuplicateClipCommands(
  project: Project,
  clipId: string,
  newClipId: string = newId('clip'),
): Command[] {
  const source = project.clips[clipId];
  if (!source || !isTrackEditable(project, source.trackId)) return [];
  if (Object.hasOwn(project.clips, newClipId)) return [];

  const row = trackClipsSorted(project, source.trackId);
  let candidate = clipEnd(source);
  for (const other of row) {
    if (clipEnd(other) <= candidate) continue;
    if (other.start >= candidate + source.length) break;
    candidate = clipEnd(other);
  }
  if (candidate + source.length > MAX_FRAMES) return [];

  const clone: Clip = { ...structuredClone(source), id: newClipId, start: candidate };
  return [{ op: 'clip.add', clip: clone }];
}

export type CloseGapsOptions = {
  /** Starting frame for the first clip on the track. Defaults to 0. */
  from?: number;
  /** When true, emit `clip.move` commands that preserve existing transitions between adjacent clips. */
  preserveTransitions?: boolean;
};

/**
 * Pack all clips on `trackId` cleanly from `options.from` (default frame 0), closing unintended gaps.
 * By default emits a single `clips.concat` command; with `preserveTransitions: true`, emits `clip.move`
 * commands that keep existing transition overlaps intact.
 */
export function buildCloseGapsCommands(
  project: Project,
  trackId: string,
  options: CloseGapsOptions = {},
): Command[] {
  if (!isTrackEditable(project, trackId)) return [];
  const row = trackClipsSorted(project, trackId);
  if (row.length === 0) return [];

  const start = options.from ?? 0;
  if (!Number.isInteger(start) || start < 0 || start > MAX_FRAMES) return [];

  if (!options.preserveTransitions) {
    let cursor = start;
    let packed = true;
    for (const clip of row) {
      if (clip.start !== cursor) packed = false;
      cursor += clip.length;
    }
    if (packed || cursor > MAX_FRAMES) return [];
    return [{ op: 'clips.concat', trackId, start, ids: row.map((clip) => clip.id) }];
  }

  const outgoing = new Map<string, Transition>();
  for (const edge of Object.values(project.transitions)) {
    outgoing.set(edge.left, edge);
  }

  const commands: Command[] = [];
  let cursor = start;
  let prev: Clip | undefined;
  for (const clip of row) {
    const edge = prev ? outgoing.get(prev.id) : undefined;
    const overlap = edge && edge.right === clip.id ? edge.frames : 0;
    const targetStart = cursor - overlap;
    if (targetStart < 0 || targetStart + clip.length > MAX_FRAMES) return [];
    if (targetStart !== clip.start) {
      commands.push({ op: 'clip.move', id: clip.id, trackId, start: targetStart });
    }
    cursor = targetStart + clip.length;
    prev = clip;
  }
  return commands;
}

/**
 * Split `clipId` at every project marker strictly inside `(clip.start, clip.start + clip.length)` using
 * sequential `clip.split` commands. Markers falling inside an attached incoming or outgoing transition
 * overlap are skipped so the batch stays valid.
 */
export function buildSplitAtMarkersCommands(
  project: Project,
  clipId: string,
  idFactory: () => string = () => newId('clip'),
): Command[] {
  const clip = project.clips[clipId];
  if (!clip || !isTrackEditable(project, clip.trackId)) return [];

  let minAt = clip.start;
  let maxAt = clipEnd(clip);
  for (const edge of Object.values(project.transitions)) {
    if (edge.right === clipId) minAt = Math.max(minAt, clip.start + edge.frames);
    if (edge.left === clipId) maxAt = Math.min(maxAt, clipEnd(clip) - edge.frames);
  }

  const cutFrames = Array.from(
    new Set(
      Object.values(project.markers)
        .map((marker) => marker.at)
        .filter((at) => at > minAt && at < maxAt),
    ),
  ).sort((a, b) => a - b);

  if (cutFrames.length === 0) return [];

  const commands: Command[] = [];
  let currentId = clip.id;
  for (const at of cutFrames) {
    const rightId = idFactory();
    commands.push({ op: 'clip.split', id: currentId, at, rightId });
    currentId = rightId;
  }
  return commands;
}

/**
 * Shift one or more selected clips by `deltaFrames` (positive or negative) on their existing tracks,
 * validating non-negative start frames, timeline bounds, locked tracks, and collisions (via `checkOccupancy`,
 * preserving existing transitions intact).
 */
export function buildNudgeClipsCommands(
  project: Project,
  clipIds: readonly string[],
  deltaFrames: number,
): Command[] {
  if (!Number.isInteger(deltaFrames) || deltaFrames === 0) return [];
  const uniqueIds = Array.from(new Set(clipIds));
  if (uniqueIds.length === 0) return [];

  const moving: Clip[] = [];
  const affectedTracks = new Set<string>();
  for (const id of uniqueIds) {
    const clip = project.clips[id];
    if (!clip || !isTrackEditable(project, clip.trackId)) return [];
    const nextStart = clip.start + deltaFrames;
    if (nextStart < 0 || nextStart + clip.length > MAX_FRAMES) return [];
    moving.push(clip);
    affectedTracks.add(clip.trackId);
  }

  const movingSet = new Set(uniqueIds);
  const projectedClips: Record<string, Clip> = {};
  for (const clip of Object.values(project.clips)) {
    if (!affectedTracks.has(clip.trackId)) continue;
    projectedClips[clip.id] = movingSet.has(clip.id) ? { ...clip, start: clip.start + deltaFrames } : clip;
  }
  const projectedTransitions: Record<string, Transition> = {};
  for (const edge of Object.values(project.transitions)) {
    if (projectedClips[edge.left] || projectedClips[edge.right]) {
      projectedTransitions[edge.id] = edge;
    }
  }
  if (checkOccupancy({ clips: projectedClips, transitions: projectedTransitions })) return [];

  const ordered = moving.slice().sort((a, b) => (deltaFrames > 0 ? b.start - a.start : a.start - b.start));
  return ordered.map((clip) => ({
    op: 'clip.move',
    id: clip.id,
    trackId: clip.trackId,
    start: clip.start + deltaFrames,
  }));
}
