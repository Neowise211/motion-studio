// Pure R1-compliant clip timing command generators (loop, fit motion duration, extend, trim to playhead).
import type { Command } from './commands';
import { type Clip, type Id, MAX_FRAMES, type Project } from './model';
import { clipEnd } from './time';
import { newId } from './writer';

const MAX_LOOP_COUNT = 20;

/** Find the earliest subsequent clip on the same track whose end lies past `clipEnd(clip)`. */
function findNextClipOnTrack(project: Project, clip: Clip): Clip | undefined {
  const end = clipEnd(clip);
  let nearest: Clip | undefined;
  for (const other of Object.values(project.clips)) {
    if (other.id === clip.id || other.trackId !== clip.trackId) continue;
    if (clipEnd(other) <= end) continue;
    if (!nearest || other.start < nearest.start) nearest = other;
  }
  return nearest;
}

/**
 * Build `clip.add` commands for up to `count` (1..20) back-to-back copies of `clipId` immediately following it
 * on the same track. Stops cleanly before colliding with any later clip or `MAX_FRAMES`.
 * Preserves `in`, `values`, `keys`, `props`, and `designDurationInFrames` via deep clone.
 */
export function buildLoopClipCommands(
  project: Project,
  clipId: Id,
  count: number,
  idFactory: () => Id = () => newId('clip'),
): Command[] {
  const clip = project.clips[clipId];
  if (!clip || !Number.isFinite(count) || count < 1) return [];
  const copies = Math.min(MAX_LOOP_COUNT, Math.floor(count));
  const next = findNextClipOnTrack(project, clip);
  const limit = Math.min(MAX_FRAMES, next ? next.start : MAX_FRAMES);
  const commands: Command[] = [];
  let cursor = clipEnd(clip);
  for (let i = 0; i < copies; i++) {
    if (cursor + clip.length > limit) break;
    const copy = structuredClone(clip);
    copy.id = idFactory();
    copy.start = cursor;
    commands.push({ op: 'clip.add', clip: copy });
    cursor += clip.length;
  }
  return commands;
}

/**
 * Adjust a motion clip's `designDurationInFrames` (`clip.retime`) and timeline `length` (`clip.trim`) to fit
 * `targetLength`, ordering retime before trim when growing and trim before retime when shrinking so
 * `clip.in + clip.length <= clip.designDurationInFrames` holds after every command.
 */
export function buildFitMotionDurationCommands(clip: Clip, targetLength: number): Command[] {
  if (clip.kind !== 'motion' || !Number.isFinite(targetLength) || targetLength < 1) return [];
  const maxLength = Math.min(MAX_FRAMES - clip.start, MAX_FRAMES - clip.in);
  if (maxLength < 1) return [];
  const nextLength = Math.min(Math.round(targetLength), maxLength);
  const nextDesign = clip.in + nextLength;
  const needsRetime = nextDesign !== clip.designDurationInFrames;
  const needsTrim = nextLength !== clip.length;
  if (!needsRetime && !needsTrim) return [];

  const commands: Command[] = [];
  if (nextDesign > clip.designDurationInFrames) {
    if (needsRetime) commands.push({ op: 'clip.retime', id: clip.id, designDurationInFrames: nextDesign });
    if (needsTrim) commands.push({ op: 'clip.trim', id: clip.id, start: clip.start, length: nextLength });
  } else {
    if (needsTrim) commands.push({ op: 'clip.trim', id: clip.id, start: clip.start, length: nextLength });
    if (needsRetime) commands.push({ op: 'clip.retime', id: clip.id, designDurationInFrames: nextDesign });
  }
  return commands;
}

/**
 * Extend `clipId` up to the start of the next clip on the same track to close a trailing gap.
 * Motion clips emit `clip.retime` before `clip.trim` only when the current `designDurationInFrames` is shorter
 * than the extended source range. Video/audio clips stop at their asset's media length.
 */
export function buildExtendToNextClipCommands(project: Project, clipId: Id): Command[] {
  const clip = project.clips[clipId];
  if (!clip) return [];
  const next = findNextClipOnTrack(project, clip);
  if (!next || next.start <= clipEnd(clip)) return [];

  let targetLength = Math.min(next.start - clip.start, MAX_FRAMES - clip.in);
  if (targetLength <= clip.length) return [];

  if (clip.kind === 'motion') {
    const neededDesign = clip.in + targetLength;
    const trim: Command = { op: 'clip.trim', id: clip.id, start: clip.start, length: targetLength };
    return neededDesign > clip.designDurationInFrames
      ? [{ op: 'clip.retime', id: clip.id, designDurationInFrames: neededDesign }, trim]
      : [trim];
  }
  if (clip.kind === 'video' || clip.kind === 'audio') {
    const asset = project.assets[clip.assetId];
    if (!asset) return [];
    if (asset.length !== null) targetLength = Math.min(targetLength, asset.length - clip.in);
    if (targetLength <= clip.length) return [];
  }
  return [{ op: 'clip.trim', id: clip.id, start: clip.start, length: targetLength }];
}

/**
 * Trim the left (`in`) or right (`out`) edge of `clip` to `playheadFrame` without rippling adjacent clips.
 * Only trims inward when `playheadFrame` lies strictly inside `[clip.start + 1, clipEnd(clip) - 1]`.
 */
export function buildTrimToPlayheadCommands(
  clip: Clip,
  playheadFrame: number,
  edge: 'in' | 'out',
): Command[] {
  if (!Number.isFinite(playheadFrame)) return [];
  const frame = Math.round(playheadFrame);
  const end = clipEnd(clip);
  if (frame <= clip.start || frame >= end) return [];
  return edge === 'in'
    ? [{ op: 'clip.trim', id: clip.id, start: frame, length: end - frame }]
    : [{ op: 'clip.trim', id: clip.id, start: clip.start, length: frame - clip.start }];
}
