// Pure, R1-compliant track management command builders.
import type { Command } from './commands';
import type { Project, Track } from './model';
import { newId } from './writer';

export type TrackToolsIdPrefix = 'trk' | 'clip' | 'trn';
export type TrackToolsIdFactory = (prefix: TrackToolsIdPrefix) => string;
export type TrackMoveDirection = 'up' | 'down' | 'top' | 'bottom';

const MAX_TRACKS = 32;
const MAX_TRACK_NAME = 64;
const COPY_SUFFIX = ' Copy';

function duplicateTrackName(name: string): string {
  if (name.length + COPY_SUFFIX.length <= MAX_TRACK_NAME) return `${name}${COPY_SUFFIX}`;
  const base = name.slice(0, MAX_TRACK_NAME - COPY_SUFFIX.length).trimEnd();
  return `${base || 'Track'}${COPY_SUFFIX}`;
}

/**
 * Build commands to duplicate a track immediately above `trackId` (`index: trackIndex + 1`),
 * cloning every clip on that track with fresh IDs and every transition between those cloned clips.
 * Returns `[]` if the track does not exist or the project already has the maximum number of tracks (32).
 */
export function buildDuplicateTrackCommands(
  project: Project,
  trackId: string,
  idFactory: TrackToolsIdFactory = newId,
): Command[] {
  const trackIndex = project.tracks.findIndex((t) => t.id === trackId);
  if (trackIndex < 0 || project.tracks.length >= MAX_TRACKS) return [];
  const track = project.tracks[trackIndex] as Track;
  const newTrackId = idFactory('trk');

  const commands: Command[] = [
    {
      op: 'track.add',
      id: newTrackId,
      kind: track.kind,
      name: duplicateTrackName(track.name),
      index: trackIndex + 1,
    },
  ];

  const sourceClips = Object.values(project.clips)
    .filter((clip) => clip.trackId === trackId)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

  const clipIdMap = new Map<string, string>();
  const clipStartById = new Map<string, number>();

  for (const clip of sourceClips) {
    const newClipId = idFactory('clip');
    clipIdMap.set(clip.id, newClipId);
    clipStartById.set(clip.id, clip.start);
    const cloned = structuredClone(clip);
    cloned.id = newClipId;
    cloned.trackId = newTrackId;
    commands.push({ op: 'clip.add', clip: cloned });
  }

  const sourceTransitions = Object.values(project.transitions)
    .filter((t) => clipIdMap.has(t.left) && clipIdMap.has(t.right))
    .sort(
      (a, b) =>
        (clipStartById.get(a.left) ?? 0) - (clipStartById.get(b.left) ?? 0) || a.id.localeCompare(b.id),
    );

  for (const transition of sourceTransitions) {
    const left = clipIdMap.get(transition.left);
    const right = clipIdMap.get(transition.right);
    if (!left || !right) continue;
    const cloned = structuredClone(transition);
    cloned.id = idFactory('trn');
    cloned.left = left;
    cloned.right = right;
    commands.push({ op: 'transition.set', transition: cloned });
  }

  return commands;
}

/** True when `trackId` is the only visible non-audio track (and at least one other visual track exists). */
export function isTrackVisibilityIsolated(project: Project, trackId: string): boolean {
  const target = project.tracks.find((t) => t.id === trackId);
  if (!target || target.kind === 'audio' || target.hidden) return false;
  const otherVisual = project.tracks.filter((t) => t.kind !== 'audio' && t.id !== trackId);
  return otherVisual.length > 0 && otherVisual.every((t) => t.hidden);
}

/**
 * Toggle solo visibility for visual (non-audio) tracks in one undoable batch.
 * Hides all other visual tracks and ensures `trackId` is visible, or restores all visual tracks
 * to `hidden: false` if `trackId` is already isolated.
 * Returns `[]` if `trackId` is missing, is an audio track, or no track state needs changing.
 */
export function buildIsolateTrackVisibilityCommands(project: Project, trackId: string): Command[] {
  const target = project.tracks.find((t) => t.id === trackId);
  if (!target || target.kind === 'audio') return [];
  const visualTracks = project.tracks.filter((t) => t.kind !== 'audio');

  if (isTrackVisibilityIsolated(project, trackId)) {
    return visualTracks.filter((t) => t.hidden).map((t) => ({ op: 'track.update', id: t.id, hidden: false }));
  }

  const commands: Command[] = [];
  for (const track of visualTracks) {
    const wantHidden = track.id !== trackId;
    if (track.hidden !== wantHidden) {
      commands.push({ op: 'track.update', id: track.id, hidden: wantHidden });
    }
  }
  return commands;
}

/** True when `trackId` is unlocked and every other track in the project is locked. */
export function isTrackLockIsolated(project: Project, trackId: string): boolean {
  const target = project.tracks.find((t) => t.id === trackId);
  if (!target || target.locked) return false;
  const others = project.tracks.filter((t) => t.id !== trackId);
  return others.length > 0 && others.every((t) => t.locked);
}

/**
 * Toggle focus-lock isolation: locks all other tracks and unlocks `trackId`,
 * or unlocks all tracks if `trackId` is already the sole unlocked track.
 * Returns `[]` if `trackId` is missing or no track state needs changing.
 */
export function buildLockOtherTracksCommands(project: Project, trackId: string): Command[] {
  const target = project.tracks.find((t) => t.id === trackId);
  if (!target) return [];

  if (isTrackLockIsolated(project, trackId)) {
    return project.tracks
      .filter((t) => t.locked)
      .map((t) => ({ op: 'track.update', id: t.id, locked: false }));
  }

  const commands: Command[] = [];
  for (const track of project.tracks) {
    const wantLocked = track.id !== trackId;
    if (track.locked !== wantLocked) {
      commands.push({ op: 'track.update', id: track.id, locked: wantLocked });
    }
  }
  return commands;
}

/**
 * Emit a clamped `track.move` command in project order (back to front: index 0 is bottom,
 * index `tracks.length - 1` is top). Returns `[]` if the track is missing or already at the boundary.
 */
export function buildMoveTrackStepCommands(
  project: Project,
  trackId: string,
  direction: TrackMoveDirection,
): Command[] {
  const index = project.tracks.findIndex((t) => t.id === trackId);
  if (index < 0) return [];
  const last = project.tracks.length - 1;
  let target = index;
  switch (direction) {
    case 'up':
      target = Math.min(last, index + 1);
      break;
    case 'down':
      target = Math.max(0, index - 1);
      break;
    case 'top':
      target = last;
      break;
    case 'bottom':
      target = 0;
      break;
  }
  if (target === index) return [];
  return [{ op: 'track.move', id: trackId, index: target }];
}
