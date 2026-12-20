import { expect, it } from 'vitest';
import { apply, projectWithVideo, trackId, tryApply, videoClip } from '../../../tests/acceptance/helpers';
import { validate } from './reducer/validate';
import { redo, undo } from './writer';

const fade = {
  op: 'transition.set',
  transition: { id: 'trn_fade', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 6 },
} as const;
function setup() {
  const state = projectWithVideo();
  return apply(state, [
    { op: 'clip.add', clip: videoClip(state.project, 'clip_a', 0, 30) },
    { op: 'clip.add', clip: videoClip(state.project, 'clip_b', 24, 30) },
    fade,
  ]);
}

it('reports overlap on a plain project without calling original on a non-draft', () => {
  const { project } = setup();
  expect(validate({ ...project, transitions: {} }, [])).toMatchObject({ code: 'OVERLAP' });
});

it('resizes an attached edge with a move and replays both changes in one history step', () => {
  const s = setup();
  const next = apply(s, [{ op: 'clip.move', id: 'clip_b', trackId: trackId(s.project, 'video'), start: 28 }]);
  expect(next.project.transitions.trn_fade).toEqual({ ...fade.transition, frames: 2 });
  expect(next.past).toHaveLength(s.past.length + 1);
  const restored = undo(next, {
    projectId: s.project.id,
    expectedRevision: next.project.revision,
    requestId: 'req_back',
  });
  if (!restored.ok) throw Error(restored.error.message);
  expect(restored.value.receipt.changedIds.sort()).toEqual(['clip_b', 'trn_fade']);
  expect(restored.value.state.project).toMatchObject({
    clips: s.project.clips,
    transitions: s.project.transitions,
  });
  const replay = redo(restored.value.state, {
    projectId: s.project.id,
    expectedRevision: restored.value.receipt.revision,
    requestId: 'req_again',
  });
  expect(replay).toMatchObject({
    value: { state: { project: { clips: next.project.clips, transitions: next.project.transitions } } },
  });
});

it('grows a transition on trim and removes it on a hard cut or change of track', () => {
  const s = setup();
  const trim = { op: 'clip.trim', id: 'clip_a', start: 0, length: 34 } as const;
  expect(apply(s, [trim]).project.transitions.trn_fade?.frames).toBe(10);
  expect(apply(s, [{ ...trim, length: 24 }]).project.transitions).toEqual({});
  expect(
    apply(s, [{ op: 'clip.move', id: 'clip_b', start: 24, trackId: trackId(s.project, 'overlay') }]).project
      .transitions,
  ).toEqual({});
  expect(tryApply(s, [{ ...trim, length: 25 }])).toMatchObject({ error: { code: 'OVERLAP' } });
});

it('uses final positions across a group move and honors explicit declarations', () => {
  const s = setup();
  const move = { op: 'clip.move', id: 'clip_b', trackId: trackId(s.project, 'video'), start: 64 } as const;
  const next = apply(s, [move, { ...move, id: 'clip_a', start: 42 }]);
  expect(next.project.transitions.trn_fade?.frames).toBe(8);
  expect(tryApply(s, [fade, { ...move, start: 25 }])).toMatchObject({ error: { code: 'OVERLAP' } });
});

it('checks a split against the resized window and follows the outgoing edge', () => {
  const s = setup();
  const trim = { op: 'clip.trim', id: 'clip_a', start: 0, length: 34 } as const;
  const split = { op: 'clip.split', id: 'clip_a', rightId: 'clip_c', at: 26 } as const;
  expect(tryApply(s, [trim, split])).toMatchObject({ error: { code: 'OUT_OF_RANGE' } });
  expect(apply(s, [trim, { ...split, at: 20 }]).project.transitions.trn_fade).toMatchObject({
    left: 'clip_c',
    frames: 10,
  });
});

it('rejects nested, duplicate, dangling and reversed transition declarations', () => {
  const s = setup();
  const edge = fade.transition;
  expect(tryApply(s, [{ op: 'clip.trim', id: edge.right, start: 24, length: 6 }])).toMatchObject({
    error: { code: 'OVERLAP' },
  });
  expect(tryApply(s, [{ ...fade, transition: { ...edge, id: 'trn_copy' } }])).toMatchObject({
    error: { code: 'OVERLAP' },
  });
  expect(tryApply(s, [{ ...fade, transition: { ...edge, right: 'clip_missing' } }])).toMatchObject({
    error: { code: 'NOT_FOUND', path: ['transition', 'right'] },
  });
  expect(
    tryApply(s, [{ ...fade, transition: { ...edge, left: edge.right, right: edge.left } }]),
  ).toMatchObject({ error: { code: 'OVERLAP' } });
});

it('requires removing the overlap with its edge, and restores both from history', () => {
  const s = setup();
  const remove = { op: 'transition.remove', id: 'trn_fade' } as const;
  expect(tryApply(s, [{ op: 'project.rename', name: 'New' }, remove])).toMatchObject({
    error: { code: 'OVERLAP', commandIndex: 1, path: ['id'] },
  });
  const next = apply(s, [remove, { op: 'clip.trim', id: 'clip_a', start: 0, length: 24 }]);
  const result = undo(next, {
    projectId: s.project.id,
    expectedRevision: next.project.revision,
    requestId: 'req_restore',
  });
  expect(result).toMatchObject({
    ok: true,
    value: { state: { project: { clips: s.project.clips, transitions: s.project.transitions } } },
  });
});

it('protects incoming transitions and refuses edits on locked tracks', () => {
  const s = setup();
  expect(tryApply(s, [{ op: 'clip.split', id: 'clip_b', rightId: 'clip_c', at: 26 }])).toMatchObject({
    error: { code: 'OUT_OF_RANGE' },
  });
  const track = s.project.clips.clip_a?.trackId;
  if (!track) throw Error('Missing track');
  const locked = apply(s, [{ op: 'track.update', id: track, locked: true }]);
  expect(tryApply(locked, [fade])).toMatchObject({ error: { code: 'TRACK_LOCKED' } });
});

it('keeps edited keys independent on split and falls back to static values', () => {
  const s = setup();
  const key = {
    op: 'key.set',
    channel: 'x',
    id: 'clip_a',
    key: { at: 7, value: 3, ease: 'linear' },
  } as const;
  const next = apply(s, [
    key,
    { op: 'clip.split', id: 'clip_a', at: 12, rightId: 'clip_c' },
    { op: 'key.remove', channel: 'x', id: 'clip_c', at: 7 },
    { op: 'clip.value', channel: 'x', id: 'clip_c', value: 1 },
  ]);
  expect(next.project.clips.clip_a?.keys.x).toEqual([key.key]);
  expect(next.project.clips.clip_c).toMatchObject({ keys: { x: [] }, values: { x: 1 } });
});

it.each(['whipPan', 'filmBurn', 'gridWipe', 'zoomBlur', 'halftoneSpiral'] as const)(
  'accepts %s via transition.set',
  (kind) => {
    const s = setup();
    const next = apply(s, [
      {
        op: 'transition.set',
        transition: { id: 'trn_fade', kind, left: 'clip_a', right: 'clip_b', frames: 6 },
      },
    ]);
    expect(next.project.transitions.trn_fade?.kind).toBe(kind);
  },
);
