// Pure batch transition planners for a single track. All edits are returned as validated Command arrays
// (never mutating project state directly, per R1).
import { type Command, CommandSchema } from './commands';
import {
  type Clip,
  type Id,
  MAX_FRAMES,
  type Project,
  type Transition,
  type TransitionOptions,
  TransitionOptionsSchema,
  TransitionSchema,
} from './model';
import { clipEnd } from './time';
import { newId } from './writer';

export type TransitionKind = Transition['kind'];

export interface ApplyTrackTransitionsInput {
  trackId: Id;
  kind: TransitionKind;
  frames: number;
  options?: TransitionOptions;
  /** Optional id factory for generated transition ids (default: `() => newId('trn')`). */
  idFactory?: (left: Clip, right: Clip, index: number) => Id;
}

export interface StripTrackTransitionsInput {
  trackId: Id;
  /** When true, packs all clips on the track end-to-end with `clips.concat` for zero-gap hard cuts. */
  repackHardCuts?: boolean;
}

export type TrackTransitionPlan = {
  commands: Command[];
  /** Number of transitions applied (apply mode) or removed (strip mode). */
  appliedCount: number;
  /** Number of adjacent clip pairs skipped (too short or would create a triple-overlap). */
  skippedCount: number;
  summary: string;
};

function getEditableTrackClips(project: Project, trackId: Id) {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error(`Track ${trackId} not found.`);
  if (track.locked) throw new Error(`Track ${trackId} is locked.`);

  const clips = Object.values(project.clips)
    .filter((clip) => clip.trackId === trackId)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

  const clipIds = new Set(clips.map((clip) => clip.id));
  const transitions = Object.values(project.transitions)
    .filter((edge) => clipIds.has(edge.left) || clipIds.has(edge.right))
    .sort((a, b) => a.id.localeCompare(b.id));

  return { track, clips, transitions };
}

function cleanOptions(options: TransitionOptions | undefined): TransitionOptions | undefined {
  if (options === undefined) return undefined;
  const parsed = TransitionOptionsSchema.safeParse(options);
  if (!parsed.success) {
    throw new Error(`Invalid transition options: ${parsed.error.issues[0]?.message ?? 'check fields.'}`);
  }
  return Object.keys(parsed.data).length > 0 ? parsed.data : undefined;
}

/**
 * Build a validated command batch that replaces all transitions on `trackId` with cohesive transitions
 * between adjacent clips.
 *
 * Guarantees:
 * - Removes existing transitions touching clips on `trackId` before shifting/re-applying.
 * - Skips any adjacent pair where either clip has `length < frames + 2` or where overlapping by `frames`
 *   would create a triple-overlap with the preceding clip.
 * - Every applied pair overlaps by EXACTLY `frames`, and every skipped pair is non-overlapping.
 * - Preserves intentional original gaps on skipped pairs without leaving shift-induced black gaps.
 */
export function buildApplyTrackTransitionsCommands(
  project: Project,
  input: ApplyTrackTransitionsInput,
): TrackTransitionPlan {
  const { track, clips, transitions } = getEditableTrackClips(project, input.trackId);

  const kindParsed = TransitionSchema.shape.kind.safeParse(input.kind);
  if (!kindParsed.success) {
    throw new Error(`Invalid transition kind: ${String(input.kind)}.`);
  }
  const framesParsed = TransitionSchema.shape.frames.safeParse(input.frames);
  if (!framesParsed.success) {
    throw new Error(
      `Invalid transition frames: ${framesParsed.error.issues[0]?.message ?? 'must be an integer >= 2.'}`,
    );
  }
  const kind = kindParsed.data;
  const frames = framesParsed.data;
  const options = cleanOptions(input.options);
  const idFactory = input.idFactory ?? (() => newId('trn'));

  const commands: Command[] = [];
  const removedIds = new Set<string>();
  for (const edge of transitions) {
    removedIds.add(edge.id);
    commands.push({ op: 'transition.remove', id: edge.id });
  }

  if (clips.length < 2) {
    const removedNote = transitions.length > 0 ? ` Removed ${transitions.length} existing.` : '';
    return {
      commands,
      appliedCount: 0,
      skippedCount: 0,
      summary: `Track "${track.name}" has ${clips.length} clip${clips.length === 1 ? '' : 's'}; no transitions applied.${removedNote}`,
    };
  }

  const usedIds = new Set(Object.keys(project.transitions).filter((id) => !removedIds.has(id)));
  const firstClip = clips[0] as Clip;
  const placed: { clip: Clip; start: number; end: number }[] = [
    { clip: firstClip, start: firstClip.start, end: clipEnd(firstClip) },
  ];

  const moveCommands: Command[] = [];
  const transitionCommands: Command[] = [];
  let appliedCount = 0;
  let skippedCount = 0;

  for (let i = 1; i < clips.length; i++) {
    const curr = clips[i] as Clip;
    const prev = placed[i - 1] as { clip: Clip; start: number; end: number };
    const earlier = i >= 2 ? placed[i - 2] : undefined;

    const origGap = Math.max(0, curr.start - clipEnd(prev.clip));
    const longEnough = prev.clip.length >= frames + 2 && curr.length >= frames + 2;
    const overlapStart = prev.end - frames;
    const noTripleOverlap = earlier === undefined || overlapStart >= earlier.end;

    if (longEnough && noTripleOverlap) {
      const newStart = overlapStart;
      const newEnd = newStart + curr.length;
      if (newStart < 0 || newEnd > MAX_FRAMES) {
        throw new Error(`Clip ${curr.id} would move out of frame bounds [${0}, ${MAX_FRAMES}].`);
      }
      if (newStart !== curr.start) {
        moveCommands.push({ op: 'clip.move', id: curr.id, trackId: input.trackId, start: newStart });
      }
      const transitionId = idFactory(prev.clip, curr, i - 1);
      if (usedIds.has(transitionId)) {
        throw new Error(`Duplicate transition id generated: ${transitionId}.`);
      }
      usedIds.add(transitionId);

      const transition: Transition = {
        id: transitionId,
        left: prev.clip.id,
        right: curr.id,
        frames,
        kind,
        ...(options !== undefined ? { options } : {}),
      };
      transitionCommands.push(CommandSchema.parse({ op: 'transition.set', transition }));
      placed.push({ clip: curr, start: newStart, end: newEnd });
      appliedCount++;
    } else {
      const newStart = prev.end + origGap;
      const newEnd = newStart + curr.length;
      if (newEnd > MAX_FRAMES) {
        throw new Error(`Clip ${curr.id} would move past MAX_FRAMES (${MAX_FRAMES}).`);
      }
      if (newStart !== curr.start) {
        moveCommands.push({ op: 'clip.move', id: curr.id, trackId: input.trackId, start: newStart });
      }
      placed.push({ clip: curr, start: newStart, end: newEnd });
      skippedCount++;
    }
  }

  commands.push(...moveCommands, ...transitionCommands);

  const parts = [
    `Applied ${appliedCount} ${kind} (${frames}f) transition${appliedCount === 1 ? '' : 's'} on track "${track.name}".`,
  ];
  if (skippedCount > 0) parts.push(`Skipped ${skippedCount} pair${skippedCount === 1 ? '' : 's'}.`);
  if (transitions.length > 0) {
    parts.push(`Replaced ${transitions.length} existing transition${transitions.length === 1 ? '' : 's'}.`);
  }

  return {
    commands,
    appliedCount,
    skippedCount,
    summary: parts.join(' '),
  };
}

/**
 * Build a validated command batch that removes all transitions on `trackId`.
 *
 * - When `repackHardCuts` is true, appends `clips.concat` to pack all clips end-to-end with zero gaps
 *   starting at the earliest clip's `start`.
 * - When `repackHardCuts` is false (default), shifts overlapping clips right just enough (`clip.move`)
 *   to eliminate overlaps while preserving existing non-transition gaps.
 */
export function buildStripTrackTransitionsCommands(
  project: Project,
  input: StripTrackTransitionsInput,
): TrackTransitionPlan {
  const { track, clips, transitions } = getEditableTrackClips(project, input.trackId);
  const repackHardCuts = input.repackHardCuts ?? false;

  const commands: Command[] = transitions.map((edge) => ({ op: 'transition.remove', id: edge.id }));

  if (repackHardCuts && clips.length >= 2) {
    if (clips.length > 500) {
      throw new Error(`Cannot repack ${clips.length} clips with clips.concat (max 500).`);
    }
    const start = (clips[0] as Clip).start;
    const totalLength = clips.reduce((sum, clip) => sum + clip.length, 0);
    if (start + totalLength > MAX_FRAMES) {
      throw new Error(`Repacking track "${track.name}" would exceed MAX_FRAMES (${MAX_FRAMES}).`);
    }
    commands.push({
      op: 'clips.concat',
      ids: clips.map((clip) => clip.id),
      trackId: input.trackId,
      start,
    });
  } else if (clips.length >= 2) {
    let prevEnd = clipEnd(clips[0] as Clip);
    for (let i = 1; i < clips.length; i++) {
      const curr = clips[i] as Clip;
      const newStart = Math.max(curr.start, prevEnd);
      const newEnd = newStart + curr.length;
      if (newEnd > MAX_FRAMES) {
        throw new Error(`Clip ${curr.id} would move past MAX_FRAMES (${MAX_FRAMES}).`);
      }
      if (newStart !== curr.start) {
        commands.push({ op: 'clip.move', id: curr.id, trackId: input.trackId, start: newStart });
      }
      prevEnd = newEnd;
    }
  }

  const parts = [
    `Removed ${transitions.length} transition${transitions.length === 1 ? '' : 's'} on track "${track.name}".`,
  ];
  if (repackHardCuts && clips.length >= 2) {
    parts.push(`Repacked ${clips.length} clips into zero-gap hard cuts.`);
  }

  return {
    commands,
    appliedCount: transitions.length,
    skippedCount: 0,
    summary: parts.join(' '),
  };
}
