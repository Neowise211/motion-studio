// Pure multi-clip command generators for spatial alignment, distribution, temporal staggering, and batch edits.
import type { Command } from './commands';
import { CHANNEL_DEFAULTS, type Clip, MAX_FRAMES, type Project } from './model';
import { clipEnd } from './time';

export type SpatialAlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'resetCenter';
export type SpatialDistributeAxis = 'x' | 'y';
export type BatchTransformChannel = 'opacity' | 'scale' | 'rotate';

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

function roundCoord(n: number): number {
  return normalizeZero(Number(n.toFixed(2)));
}

function staticValue(clip: Clip, channel: 'x' | 'y' | BatchTransformChannel): number {
  return clip.values[channel] ?? CHANNEL_DEFAULTS[channel];
}

function resolveEditableClips(project: Project, clipIds: readonly string[], visualOnly: boolean): Clip[] {
  const lockedTracks = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id));
  const seen = new Set<string>();
  const result: Clip[] = [];
  for (const id of clipIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const clip = project.clips[id];
    if (!clip) continue;
    if (lockedTracks.has(clip.trackId)) continue;
    if (visualOnly && clip.kind === 'audio') continue;
    result.push(clip);
  }
  return result;
}

/**
 * Aligns selected unlocked visual clips along x or y using static `clip.value` commands.
 * Audio clips and clips on locked tracks are skipped.
 */
export function buildSpatialAlignCommands(
  project: Project,
  clipIds: readonly string[],
  mode: SpatialAlignMode,
): Command[] {
  const clips = resolveEditableClips(project, clipIds, true);
  if (mode === 'resetCenter') {
    const commands: Command[] = [];
    for (const clip of clips) {
      if (staticValue(clip, 'x') !== 0) {
        commands.push({ op: 'clip.value', id: clip.id, channel: 'x', value: 0 });
      }
      if (staticValue(clip, 'y') !== 0) {
        commands.push({ op: 'clip.value', id: clip.id, channel: 'y', value: 0 });
      }
    }
    return commands;
  }

  if (clips.length < 2) return [];
  const axis: 'x' | 'y' = mode === 'left' || mode === 'centerX' || mode === 'right' ? 'x' : 'y';
  const values = clips.map((c) => staticValue(c, axis));
  const min = Math.min(...values);
  const max = Math.max(...values);

  let target: number;
  switch (mode) {
    case 'left':
    case 'top':
      target = min;
      break;
    case 'right':
    case 'bottom':
      target = max;
      break;
    case 'centerX':
    case 'centerY':
      target = roundCoord((min + max) / 2);
      break;
  }

  const commands: Command[] = [];
  for (const clip of clips) {
    if (staticValue(clip, axis) !== target) {
      commands.push({ op: 'clip.value', id: clip.id, channel: axis, value: target });
    }
  }
  return commands;
}

/**
 * Evenly distributes 3 or more selected unlocked visual clips between the outermost selected clips
 * along the chosen axis using static `clip.value` commands.
 */
export function buildSpatialDistributeCommands(
  project: Project,
  clipIds: readonly string[],
  axis: SpatialDistributeAxis,
): Command[] {
  const clips = resolveEditableClips(project, clipIds, true);
  if (clips.length < 3) return [];

  const sorted = [...clips].sort((a, b) => {
    const diff = staticValue(a, axis) - staticValue(b, axis);
    if (diff !== 0) return diff;
    return a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });

  const first = sorted[0] as Clip;
  const last = sorted[sorted.length - 1] as Clip;
  const min = staticValue(first, axis);
  const max = staticValue(last, axis);
  const step = (max - min) / (sorted.length - 1);

  const commands: Command[] = [];
  for (let i = 1; i < sorted.length - 1; i++) {
    const clip = sorted[i] as Clip;
    const target = roundCoord(min + step * i);
    if (staticValue(clip, axis) !== target) {
      commands.push({ op: 'clip.value', id: clip.id, channel: axis, value: target });
    }
  }
  return commands;
}

type FrameSpan = { start: number; end: number };

function insertSpan(spans: FrameSpan[], span: FrameSpan): void {
  let idx = spans.findIndex((s) => s.start > span.start);
  if (idx < 0) idx = spans.length;
  spans.splice(idx, 0, span);
}

function findNonOverlappingStart(desired: number, length: number, occupied: readonly FrameSpan[]): number {
  const maxStart = Math.max(0, MAX_FRAMES - length);
  let start = Math.min(Math.max(0, desired), maxStart);
  for (const span of occupied) {
    if (start + length <= span.start) break;
    if (start < span.end) start = span.end;
  }
  return Math.min(start, maxStart);
}

/**
 * Staggers the start frames of selected unlocked clips (`baseStart + i * stepFrames`), keeping each clip
 * on its own track and pushing forward as needed to avoid overlaps on the same track.
 */
export function buildStaggerStartsCommands(
  project: Project,
  clipIds: readonly string[],
  stepFrames: number,
): Command[] {
  if (!Number.isFinite(stepFrames)) return [];
  const clips = resolveEditableClips(project, clipIds, false);
  if (clips.length < 2) return [];

  const step = Math.max(0, Math.round(stepFrames));
  // Preserve input order when clips share the same start frame.
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const baseStart = (sorted[0] as Clip).start;
  const movingIds = new Set(sorted.map((c) => c.id));

  // Seed occupancy per track with unselected clips so we never collide with them either.
  const occupiedByTrack = new Map<string, FrameSpan[]>();
  for (const clip of Object.values(project.clips)) {
    if (movingIds.has(clip.id)) continue;
    const list = occupiedByTrack.get(clip.trackId) ?? [];
    insertSpan(list, { start: clip.start, end: clipEnd(clip) });
    occupiedByTrack.set(clip.trackId, list);
  }

  const commands: Command[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const clip = sorted[i] as Clip;
    const occupied = occupiedByTrack.get(clip.trackId) ?? [];
    const desired = baseStart + i * step;
    const targetStart = findNonOverlappingStart(desired, clip.length, occupied);
    insertSpan(occupied, { start: targetStart, end: targetStart + clip.length });
    occupiedByTrack.set(clip.trackId, occupied);
    if (targetStart !== clip.start) {
      commands.push({ op: 'clip.move', id: clip.id, trackId: clip.trackId, start: targetStart });
    }
  }
  return commands;
}

/**
 * Sets a uniform static transform channel value across all selected unlocked visual clips.
 */
export function buildBatchChannelValueCommands(
  project: Project,
  clipIds: readonly string[],
  channel: BatchTransformChannel,
  value: number,
): Command[] {
  if (!Number.isFinite(value)) return [];
  const clamped =
    channel === 'opacity'
      ? Math.min(1, Math.max(0, value))
      : channel === 'scale'
        ? Math.max(0, value)
        : value;
  const nextValue = normalizeZero(clamped);
  const clips = resolveEditableClips(project, clipIds, true);
  const commands: Command[] = [];
  for (const clip of clips) {
    if (staticValue(clip, channel) !== nextValue) {
      commands.push({ op: 'clip.value', id: clip.id, channel, value: nextValue });
    }
  }
  return commands;
}
