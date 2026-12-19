import { expect, it } from 'vitest';
import { apply, projectWithVideo, tryApply, videoClip } from '../../../tests/acceptance/helpers';
import { undo } from './writer';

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
