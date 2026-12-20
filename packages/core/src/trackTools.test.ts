import { describe, expect, it } from 'vitest';
import { apply, projectWithVideo, trackId, videoClip } from '../../../tests/acceptance/helpers';
import { CommandSchema } from './commands';
import type { ProjectState } from './history';
import {
  buildDuplicateTrackCommands,
  buildIsolateTrackVisibilityCommands,
  buildLockOtherTracksCommands,
  buildMoveTrackStepCommands,
  isTrackLockIsolated,
  isTrackVisibilityIsolated,
  type TrackToolsIdPrefix,
} from './trackTools';
import { commit, redo, undo } from './writer';

function makeIdFactory() {
  let n = 0;
  return (prefix: TrackToolsIdPrefix) => `${prefix}_copy${++n}`;
}

function commitCommands(state: ProjectState, commands: ReturnType<typeof buildDuplicateTrackCommands>) {
  for (const command of commands) {
    expect(CommandSchema.safeParse(command).success).toBe(true);
  }
  const done = commit(
    state,
    {
      projectId: state.project.id,
      requestId: `req_op${state.project.revision}`,
      expectedRevision: state.project.revision,
      commands,
    },
    { kind: 'user' },
  );
  if (!done.ok) throw new Error(`${done.error.code}: ${done.error.message}`);
  return done.value.state;
}

function undoLast(state: ProjectState) {
  const done = undo(state, {
    projectId: state.project.id,
    expectedRevision: state.project.revision,
    requestId: `req_undo${state.project.revision}`,
  });
  if (!done.ok) throw new Error(`${done.error.code}: ${done.error.message}`);
  return done.value.state;
}

function redoLast(state: ProjectState) {
  const done = redo(state, {
    projectId: state.project.id,
    expectedRevision: state.project.revision,
    requestId: `req_redo${state.project.revision}`,
  });
  if (!done.ok) throw new Error(`${done.error.code}: ${done.error.message}`);
  return done.value.state;
}

describe('buildDuplicateTrackCommands', () => {
  it('duplicates a track right above the source with cloned clips, keys, and remapped transitions', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const overlayId = trackId(base.project, 'overlay');
    const captionId = trackId(base.project, 'caption');

    const withContent = apply(base, [
      {
        op: 'clip.add',
        clip: {
          ...videoClip(base.project, 'clip_a', 0, 40),
          values: { opacity: 0.8 },
          keys: { x: [{ at: 0, value: -10, ease: 'easeOut' }] },
        },
      },
      { op: 'clip.add', clip: videoClip(base.project, 'clip_b', 30, 40) },
      { op: 'clip.add', clip: videoClip(base.project, 'clip_c', 80, 30) },
      {
        op: 'transition.set',
        transition: {
          id: 'trn_ab',
          left: 'clip_a',
          right: 'clip_b',
          frames: 10,
          kind: 'wipe',
          options: { direction: 'left', edge: 'soft' },
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cap',
          trackId: captionId,
          kind: 'caption',
          start: 0,
          length: 30,
          in: 0,
          values: {},
          keys: {},
          text: 'Hello',
        },
      },
    ]);

    const commands = buildDuplicateTrackCommands(withContent.project, videoId, makeIdFactory());
    expect(commands[0]).toEqual({
      op: 'track.add',
      id: 'trk_copy1',
      kind: 'video',
      name: 'Video Copy',
      index: 1,
    });
    expect(commands.filter((c) => c.op === 'clip.add')).toHaveLength(3);
    expect(commands.filter((c) => c.op === 'transition.set')).toHaveLength(1);

    const duplicated = commitCommands(withContent, commands);
    expect(duplicated.project.tracks.map((t) => t.id)).toEqual([
      videoId,
      'trk_copy1',
      overlayId,
      trackId(base.project, 'audio'),
      captionId,
    ]);
    expect(duplicated.project.tracks[1]?.name).toBe('Video Copy');

    const clonedClips = Object.values(duplicated.project.clips).filter((c) => c.trackId === 'trk_copy1');
    expect(clonedClips.map((c) => c.id)).toEqual(['clip_copy2', 'clip_copy3', 'clip_copy4']);
    expect(duplicated.project.clips.clip_copy2?.values).toEqual({ opacity: 0.8 });
    expect(duplicated.project.clips.clip_copy2?.keys.x).toEqual([{ at: 0, value: -10, ease: 'easeOut' }]);
    // Ensure deep clone: mutating the original clip in a separate object check won't share references.
    expect(duplicated.project.clips.clip_copy2?.keys).not.toBe(withContent.project.clips.clip_a?.keys);

    const clonedTransition = duplicated.project.transitions.trn_copy5;
    expect(clonedTransition).toEqual({
      id: 'trn_copy5',
      left: 'clip_copy2',
      right: 'clip_copy3',
      frames: 10,
      kind: 'wipe',
      options: { direction: 'left', edge: 'soft' },
    });
    // Original clip and transition stay intact.
    expect(duplicated.project.transitions.trn_ab).toEqual(withContent.project.transitions.trn_ab);

    const undone = undoLast(duplicated);
    expect(undone.project.tracks).toEqual(withContent.project.tracks);
    expect(undone.project.clips).toEqual(withContent.project.clips);
    expect(undone.project.transitions).toEqual(withContent.project.transitions);

    const redone = redoLast(undone);
    expect(redone.project.tracks.map((t) => t.id)).toEqual(duplicated.project.tracks.map((t) => t.id));
    expect(redone.project.transitions.trn_copy5).toEqual(clonedTransition);
  });

  it('duplicates a locked track into a new unlocked track and truncates long track names', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const longName = 'V'.repeat(64);
    const locked = apply(base, [
      { op: 'clip.add', clip: videoClip(base.project, 'clip_a', 0, 30) },
      { op: 'track.update', id: videoId, locked: true, name: longName },
    ]);

    const commands = buildDuplicateTrackCommands(locked.project, videoId, makeIdFactory());
    const after = commitCommands(locked, commands);
    const dup = after.project.tracks[1];
    expect(dup?.name.length).toBeLessThanOrEqual(64);
    expect(dup?.name.endsWith(' Copy')).toBe(true);
    expect(dup?.locked).toBe(false);
    expect(after.project.clips.clip_copy2?.trackId).toBe('trk_copy1');
  });

  it('returns [] for unknown track ids or when already at the 32-track cap', () => {
    const base = projectWithVideo();
    expect(buildDuplicateTrackCommands(base.project, 'trk_missing', makeIdFactory())).toEqual([]);

    const addCommands = Array.from({ length: 32 - base.project.tracks.length }, (_, i) => ({
      op: 'track.add' as const,
      id: `trk_extra${i}`,
      kind: 'overlay' as const,
      name: `Extra ${i}`,
    }));
    const full = apply(base, addCommands);
    expect(full.project.tracks).toHaveLength(32);
    expect(
      buildDuplicateTrackCommands(full.project, trackId(full.project, 'video'), makeIdFactory()),
    ).toEqual([]);
  });
});

describe('buildIsolateTrackVisibilityCommands', () => {
  it('hides other visual tracks, ignores audio tracks, toggles back, and supports undo', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const overlayId = trackId(base.project, 'overlay');
    const audioId = trackId(base.project, 'audio');
    const captionId = trackId(base.project, 'caption');

    expect(isTrackVisibilityIsolated(base.project, overlayId)).toBe(false);
    const soloCommands = buildIsolateTrackVisibilityCommands(base.project, overlayId);
    expect(soloCommands).toEqual([
      { op: 'track.update', id: videoId, hidden: true },
      { op: 'track.update', id: captionId, hidden: true },
    ]);

    const soloed = commitCommands(base, soloCommands);
    expect(soloed.project.tracks.find((t) => t.id === videoId)?.hidden).toBe(true);
    expect(soloed.project.tracks.find((t) => t.id === overlayId)?.hidden).toBe(false);
    expect(soloed.project.tracks.find((t) => t.id === audioId)?.hidden).toBe(false);
    expect(soloed.project.tracks.find((t) => t.id === captionId)?.hidden).toBe(true);
    expect(isTrackVisibilityIsolated(soloed.project, overlayId)).toBe(true);

    // Calling again restores all visual tracks to hidden: false.
    const restoreCommands = buildIsolateTrackVisibilityCommands(soloed.project, overlayId);
    expect(restoreCommands).toEqual([
      { op: 'track.update', id: videoId, hidden: false },
      { op: 'track.update', id: captionId, hidden: false },
    ]);
    const restored = commitCommands(soloed, restoreCommands);
    expect(restored.project.tracks.every((t) => !t.hidden)).toBe(true);

    // Undo brings back solo state cleanly.
    const backToSolo = undoLast(restored);
    expect(isTrackVisibilityIsolated(backToSolo.project, overlayId)).toBe(true);
    // Undo again brings back original state.
    const backToInitial = undoLast(backToSolo);
    expect(backToInitial.project.tracks.every((t) => !t.hidden)).toBe(true);
  });

  it('unhides a hidden target track when isolating it, and returns [] for audio or unknown tracks', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const audioId = trackId(base.project, 'audio');
    const hiddenVideo = apply(base, [{ op: 'track.update', id: videoId, hidden: true }]);

    const cmds = buildIsolateTrackVisibilityCommands(hiddenVideo.project, videoId);
    const soloed = commitCommands(hiddenVideo, cmds);
    expect(isTrackVisibilityIsolated(soloed.project, videoId)).toBe(true);
    expect(soloed.project.tracks.find((t) => t.id === videoId)?.hidden).toBe(false);

    expect(buildIsolateTrackVisibilityCommands(base.project, audioId)).toEqual([]);
    expect(buildIsolateTrackVisibilityCommands(base.project, 'trk_missing')).toEqual([]);
  });
});

describe('buildLockOtherTracksCommands', () => {
  it('locks all other tracks, unlocks all on toggle, and supports undo', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const overlayId = trackId(base.project, 'overlay');
    const audioId = trackId(base.project, 'audio');
    const captionId = trackId(base.project, 'caption');

    const lockCommands = buildLockOtherTracksCommands(base.project, overlayId);
    expect(lockCommands).toEqual([
      { op: 'track.update', id: videoId, locked: true },
      { op: 'track.update', id: audioId, locked: true },
      { op: 'track.update', id: captionId, locked: true },
    ]);

    const isolated = commitCommands(base, lockCommands);
    expect(isTrackLockIsolated(isolated.project, overlayId)).toBe(true);
    expect(isolated.project.tracks.find((t) => t.id === overlayId)?.locked).toBe(false);
    expect(isolated.project.tracks.find((t) => t.id === audioId)?.locked).toBe(true);

    const unlockCommands = buildLockOtherTracksCommands(isolated.project, overlayId);
    expect(unlockCommands).toEqual([
      { op: 'track.update', id: videoId, locked: false },
      { op: 'track.update', id: audioId, locked: false },
      { op: 'track.update', id: captionId, locked: false },
    ]);

    const unlocked = commitCommands(isolated, unlockCommands);
    expect(unlocked.project.tracks.every((t) => !t.locked)).toBe(true);

    const undone = undoLast(unlocked);
    expect(isTrackLockIsolated(undone.project, overlayId)).toBe(true);
  });

  it('unlocks a locked target track when isolating lock, and returns [] for unknown track', () => {
    const base = projectWithVideo();
    const videoId = trackId(base.project, 'video');
    const locked = apply(base, [{ op: 'track.update', id: videoId, locked: true }]);
    const isolated = commitCommands(locked, buildLockOtherTracksCommands(locked.project, videoId));
    expect(isTrackLockIsolated(isolated.project, videoId)).toBe(true);
    expect(buildLockOtherTracksCommands(base.project, 'trk_missing')).toEqual([]);
  });
});

describe('buildMoveTrackStepCommands', () => {
  it('moves up, down, top, bottom and returns [] at boundaries or for unknown track', () => {
    const base = projectWithVideo();
    const [video, overlay, audio, caption] = base.project.tracks.map((t) => t.id) as [
      string,
      string,
      string,
      string,
    ];

    expect(buildMoveTrackStepCommands(base.project, video, 'down')).toEqual([]);
    expect(buildMoveTrackStepCommands(base.project, video, 'bottom')).toEqual([]);
    expect(buildMoveTrackStepCommands(base.project, caption, 'up')).toEqual([]);
    expect(buildMoveTrackStepCommands(base.project, caption, 'top')).toEqual([]);
    expect(buildMoveTrackStepCommands(base.project, 'trk_missing', 'up')).toEqual([]);

    expect(buildMoveTrackStepCommands(base.project, overlay, 'up')).toEqual([
      { op: 'track.move', id: overlay, index: 2 },
    ]);
    expect(buildMoveTrackStepCommands(base.project, overlay, 'down')).toEqual([
      { op: 'track.move', id: overlay, index: 0 },
    ]);
    expect(buildMoveTrackStepCommands(base.project, video, 'top')).toEqual([
      { op: 'track.move', id: video, index: 3 },
    ]);
    expect(buildMoveTrackStepCommands(base.project, audio, 'bottom')).toEqual([
      { op: 'track.move', id: audio, index: 0 },
    ]);

    const moved = commitCommands(base, buildMoveTrackStepCommands(base.project, video, 'top'));
    expect(moved.project.tracks.map((t) => t.id)).toEqual([overlay, audio, caption, video]);
    const undone = undoLast(moved);
    expect(undone.project.tracks.map((t) => t.id)).toEqual([video, overlay, audio, caption]);
  });
});
