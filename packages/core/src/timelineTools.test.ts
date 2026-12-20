import { describe, expect, it } from 'vitest';
import { apply, projectWithVideo, titleClip, trackId, videoClip } from '../../../tests/acceptance/helpers';
import { type Command, CommandSchema } from './commands';
import type { ProjectState } from './history';
import { MAX_FRAMES } from './model';
import { clipEnd } from './time';
import {
  buildCloseGapsCommands,
  buildDuplicateClipCommands,
  buildNudgeClipsCommands,
  buildRippleDeleteCommands,
  buildSplitAtMarkersCommands,
} from './timelineTools';
import { commit, undo } from './writer';

function commitAndVerifyUndo(state: ProjectState, commands: Command[], label: string): ProjectState {
  expect(commands.length).toBeGreaterThan(0);
  for (const cmd of commands) {
    expect(CommandSchema.safeParse(cmd).success, `invalid command: ${JSON.stringify(cmd)}`).toBe(true);
  }
  const before = structuredClone(state.project);
  const res = commit(
    state,
    {
      projectId: state.project.id,
      expectedRevision: state.project.revision,
      requestId: `req_do-${state.project.revision}`,
      commands,
      label,
    },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(`commit failed: ${res.error.code} ${res.error.message}`);
  const after = res.value.state;
  const undone = undo(after, {
    projectId: after.project.id,
    expectedRevision: after.project.revision,
    requestId: `req_undo-${after.project.revision}`,
  });
  if (!undone.ok) throw new Error(`undo failed: ${undone.error.code} ${undone.error.message}`);
  expect(undone.value.state.project).toEqual({ ...before, revision: after.project.revision + 1 });
  return after;
}

describe('buildRippleDeleteCommands', () => {
  it('removes a clip and shifts later clips on the same track earlier by its length', () => {
    let s = projectWithVideo();
    const vTrack = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 70, 50) },
      {
        op: 'clip.add',
        clip: {
          ...videoClip(s.project, 'clip_other', 40, 20),
          trackId: trackId(s.project, 'overlay'),
        },
      },
    ]);
    const commands = buildRippleDeleteCommands(s.project, 'clip_b');
    const after = commitAndVerifyUndo(s, commands, 'Ripple delete');
    expect(after.project.clips.clip_b).toBeUndefined();
    expect(after.project.clips.clip_a?.start).toBe(0);
    expect(after.project.clips.clip_c?.start).toBe(30);
    expect(after.project.clips.clip_other?.start).toBe(40);
    expect(after.project.clips.clip_c?.trackId).toBe(vTrack);
  });

  it('removes attached transitions and caps shift to avoid overlapping the previous clip', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 50) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 70, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_d', 100, 40) },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
      {
        op: 'transition.set',
        transition: { id: 'trn_bc', kind: 'fade', left: 'clip_b', right: 'clip_c', frames: 10 },
      },
      {
        op: 'transition.set',
        transition: { id: 'trn_cd', kind: 'fade', left: 'clip_c', right: 'clip_d', frames: 10 },
      },
    ]);
    const commands = buildRippleDeleteCommands(s.project, 'clip_b');
    expect(
      commands
        .filter((c) => c.op === 'transition.remove')
        .map((c) => c.id)
        .sort(),
    ).toEqual(['trn_ab', 'trn_bc']);
    const after = commitAndVerifyUndo(s, commands, 'Ripple delete with transitions');
    expect(after.project.clips.clip_b).toBeUndefined();
    expect(after.project.transitions.trn_ab).toBeUndefined();
    expect(after.project.transitions.trn_bc).toBeUndefined();
    expect(after.project.clips.clip_c?.start).toBe(40);
    expect(after.project.clips.clip_d?.start).toBe(70);
    expect(after.project.transitions.trn_cd?.frames).toBe(10);
  });

  it('caps shift to frame 0 when deleting the first clip with an outgoing transition', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 20, 40) },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
    ]);
    const commands = buildRippleDeleteCommands(s.project, 'clip_a');
    const after = commitAndVerifyUndo(s, commands, 'Ripple delete first');
    expect(after.project.clips.clip_b?.start).toBe(0);
    expect(after.project.transitions.trn_ab).toBeUndefined();
  });

  it('preserves an upstream gap before the deleted clip', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 50, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 80, 25) },
    ]);
    const commands = buildRippleDeleteCommands(s.project, 'clip_b');
    const after = commitAndVerifyUndo(s, commands, 'Ripple delete after gap');
    expect(after.project.clips.clip_c?.start).toBe(50);
  });

  it('returns empty for missing clips or locked tracks', () => {
    let s = projectWithVideo();
    expect(buildRippleDeleteCommands(s.project, 'clip_missing')).toEqual([]);
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'track.update', id: trackId(s.project, 'video'), locked: true },
    ]);
    expect(buildRippleDeleteCommands(s.project, 'clip_a')).toEqual([]);
  });
});

describe('buildDuplicateClipCommands', () => {
  it('duplicates a motion clip immediately after itself preserving props, values, keys, and designDurationInFrames', () => {
    let s = projectWithVideo();
    const base = titleClip(s.project, 'clip_t', 10, 45);
    if (base.kind !== 'motion') throw new Error('expected motion clip');
    s = apply(s, [
      {
        op: 'clip.add',
        clip: {
          ...base,
          values: { opacity: 0.75, x: 42 },
          keys: {
            opacity: [
              { at: 0, value: 0, ease: 'easeIn' },
              { at: 20, value: 1, ease: 'linear' },
            ],
          },
          designDurationInFrames: 90,
        },
      },
    ]);
    const commands = buildDuplicateClipCommands(s.project, 'clip_t', 'clip_t2');
    const after = commitAndVerifyUndo(s, commands, 'Duplicate clip');
    const orig = after.project.clips.clip_t;
    const copy = after.project.clips.clip_t2;
    expect(orig && copy).toBeTruthy();
    if (!orig || !copy || orig.kind !== 'motion' || copy.kind !== 'motion') return;
    expect(copy.start).toBe(clipEnd(orig));
    expect(copy.length).toBe(orig.length);
    expect(copy.props).toEqual(orig.props);
    expect(copy.values).toEqual(orig.values);
    expect(copy.keys).toEqual(orig.keys);
    expect(copy.designDurationInFrames).toBe(90);
    // Ensure deep clone independence
    expect(copy.keys.opacity).not.toBe(orig.keys.opacity);
  });

  it('places duplicate in the next free slot when immediately after is occupied', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 70, 25) },
    ]);
    // Gap [50, 70) is only 20f, too short for clip_a (30f), so duplicate must go after clip_c at 95
    const commands = buildDuplicateClipCommands(s.project, 'clip_a', 'clip_a2');
    const after = commitAndVerifyUndo(s, commands, 'Duplicate to free gap');
    expect(after.project.clips.clip_a2?.start).toBe(95);
  });

  it('returns empty on locked track, missing clip, duplicate id, or timeline overflow', () => {
    let s = projectWithVideo();
    expect(buildDuplicateClipCommands(s.project, 'clip_missing', 'clip_dup')).toEqual([]);
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_edge', MAX_FRAMES - 30, 30) },
    ]);
    expect(buildDuplicateClipCommands(s.project, 'clip_a', 'clip_a')).toEqual([]);
    expect(buildDuplicateClipCommands(s.project, 'clip_edge', 'clip_edge2')).toEqual([]);
    s = apply(s, [{ op: 'track.update', id: trackId(s.project, 'video'), locked: true }]);
    expect(buildDuplicateClipCommands(s.project, 'clip_a', 'clip_a2')).toEqual([]);
  });
});

describe('buildCloseGapsCommands', () => {
  it('packs clips from frame 0 using clips.concat', () => {
    let s = projectWithVideo();
    const vTrack = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 15, 25) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 60, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 120, 20) },
    ]);
    const commands = buildCloseGapsCommands(s.project, vTrack);
    expect(commands).toEqual([
      { op: 'clips.concat', trackId: vTrack, start: 0, ids: ['clip_a', 'clip_b', 'clip_c'] },
    ]);
    const after = commitAndVerifyUndo(s, commands, 'Close gaps');
    expect(after.project.clips.clip_a?.start).toBe(0);
    expect(after.project.clips.clip_b?.start).toBe(25);
    expect(after.project.clips.clip_c?.start).toBe(55);
  });

  it('returns empty when track is already packed or locked', () => {
    let s = projectWithVideo();
    const vTrack = trackId(s.project, 'video');
    expect(buildCloseGapsCommands(s.project, vTrack)).toEqual([]);
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 25) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 25, 30) },
    ]);
    expect(buildCloseGapsCommands(s.project, vTrack)).toEqual([]);
    s = apply(s, [{ op: 'track.update', id: vTrack, locked: true }]);
    expect(buildCloseGapsCommands(s.project, vTrack)).toEqual([]);
  });

  it('preserves transitions when preserveTransitions is true', () => {
    let s = projectWithVideo();
    const vTrack = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 40, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 120, 30) },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
    ]);
    const commands = buildCloseGapsCommands(s.project, vTrack, { preserveTransitions: true });
    expect(commands.every((c) => c.op === 'clip.move')).toBe(true);
    const after = commitAndVerifyUndo(s, commands, 'Close gaps preserving transitions');
    expect(after.project.clips.clip_a?.start).toBe(0);
    expect(after.project.clips.clip_b?.start).toBe(30);
    expect(after.project.clips.clip_c?.start).toBe(70);
    expect(after.project.transitions.trn_ab?.frames).toBe(10);
  });

  it('supports starting from a custom frame offset', () => {
    let s = projectWithVideo();
    const vTrack = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 50, 20) },
    ]);
    const commands = buildCloseGapsCommands(s.project, vTrack, { from: 10 });
    const after = commitAndVerifyUndo(s, commands, 'Close gaps from 10');
    expect(after.project.clips.clip_a?.start).toBe(10);
    expect(after.project.clips.clip_b?.start).toBe(30);
  });
});

describe('buildSplitAtMarkersCommands', () => {
  it('splits a clip at every unique marker strictly inside its span', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_long', 10, 90) },
      { op: 'marker.set', id: 'mrk_before', at: 5, label: 'before' },
      { op: 'marker.set', id: 'mrk_start', at: 10, label: 'start edge' },
      { op: 'marker.set', id: 'mrk_1', at: 30, label: 'b1' },
      { op: 'marker.set', id: 'mrk_1dup', at: 30, label: 'b1 dup' },
      { op: 'marker.set', id: 'mrk_2', at: 65, label: 'b2' },
      { op: 'marker.set', id: 'mrk_end', at: 100, label: 'end edge' },
      { op: 'marker.set', id: 'mrk_after', at: 120, label: 'after' },
    ]);
    let seq = 0;
    const commands = buildSplitAtMarkersCommands(s.project, 'clip_long', () => `clip_cut${++seq}`);
    expect(commands).toEqual([
      { op: 'clip.split', id: 'clip_long', at: 30, rightId: 'clip_cut1' },
      { op: 'clip.split', id: 'clip_cut1', at: 65, rightId: 'clip_cut2' },
    ]);
    const after = commitAndVerifyUndo(s, commands, 'Split at markers');
    expect(after.project.clips.clip_long).toMatchObject({ start: 10, length: 20, in: 0 });
    expect(after.project.clips.clip_cut1).toMatchObject({ start: 30, length: 35, in: 20 });
    expect(after.project.clips.clip_cut2).toMatchObject({ start: 65, length: 35, in: 55 });
  });

  it('skips markers inside attached transition overlaps', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 20, 60) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 70, 30) },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
      {
        op: 'transition.set',
        transition: { id: 'trn_bc', kind: 'fade', left: 'clip_b', right: 'clip_c', frames: 10 },
      },
      { op: 'marker.set', id: 'mrk_in', at: 25, label: 'in overlap' },
      { op: 'marker.set', id: 'mrk_ok', at: 50, label: 'middle' },
      { op: 'marker.set', id: 'mrk_out', at: 75, label: 'out overlap' },
    ]);
    let seq = 0;
    const commands = buildSplitAtMarkersCommands(s.project, 'clip_b', () => `clip_mid${++seq}`);
    expect(commands).toEqual([{ op: 'clip.split', id: 'clip_b', at: 50, rightId: 'clip_mid1' }]);
    const after = commitAndVerifyUndo(s, commands, 'Split respecting transitions');
    expect(after.project.transitions.trn_ab).toMatchObject({ left: 'clip_a', right: 'clip_b', frames: 10 });
    expect(after.project.transitions.trn_bc).toMatchObject({
      left: 'clip_mid1',
      right: 'clip_c',
      frames: 10,
    });
  });

  it('returns empty when no markers fall inside clip or track is locked', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 30) }]);
    expect(buildSplitAtMarkersCommands(s.project, 'clip_a')).toEqual([]);
    s = apply(s, [
      { op: 'marker.set', id: 'mrk_1', at: 20, label: 'cut' },
      { op: 'track.update', id: trackId(s.project, 'video'), locked: true },
    ]);
    expect(buildSplitAtMarkersCommands(s.project, 'clip_a')).toEqual([]);
  });
});

describe('buildNudgeClipsCommands', () => {
  it('shifts one or more clips forward and backward cleanly', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 20) },
    ]);
    const right = buildNudgeClipsCommands(s.project, ['clip_a', 'clip_b'], 15);
    const afterRight = commitAndVerifyUndo(s, right, 'Nudge right');
    expect(afterRight.project.clips.clip_a?.start).toBe(25);
    expect(afterRight.project.clips.clip_b?.start).toBe(45);

    const left = buildNudgeClipsCommands(afterRight.project, ['clip_a', 'clip_b'], -25);
    const afterLeft = commitAndVerifyUndo(afterRight, left, 'Nudge left');
    expect(afterLeft.project.clips.clip_a?.start).toBe(0);
    expect(afterLeft.project.clips.clip_b?.start).toBe(20);
  });

  it('shifts transitioned clip pairs together while preserving their transition', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 30) },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
    ]);
    const commands = buildNudgeClipsCommands(s.project, ['clip_a', 'clip_b'], 12);
    const after = commitAndVerifyUndo(s, commands, 'Nudge pair');
    expect(after.project.clips.clip_a?.start).toBe(22);
    expect(after.project.clips.clip_b?.start).toBe(42);
    expect(after.project.transitions.trn_ab?.frames).toBe(10);
  });

  it('rejects negative starts, collisions, invalid deltas, locked tracks, and broken transitions', () => {
    let s = projectWithVideo();
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 5, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 20) },
    ]);
    expect(buildNudgeClipsCommands(s.project, ['clip_a'], 0)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, ['clip_a'], 1.5)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, [], 5)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, ['clip_missing'], 5)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, ['clip_a'], -6)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, ['clip_a'], 10)).toEqual([]);
    expect(buildNudgeClipsCommands(s.project, ['clip_b'], MAX_FRAMES)).toEqual([]);
    const transitioned = apply(s, [
      { op: 'clip.move', id: 'clip_b', trackId: trackId(s.project, 'video'), start: 19 },
      {
        op: 'transition.set',
        transition: { id: 'trn_ab', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 6 },
      },
    ]);
    expect(buildNudgeClipsCommands(transitioned.project, ['clip_b'], 2)).toEqual([]);
    s = apply(s, [{ op: 'track.update', id: trackId(s.project, 'video'), locked: true }]);
    expect(buildNudgeClipsCommands(s.project, ['clip_a'], 2)).toEqual([]);
  });
});
