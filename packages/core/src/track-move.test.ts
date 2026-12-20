import { expect, it } from 'vitest';
import { apply, projectWithVideo, trackId, tryApply, videoClip } from '../../../tests/acceptance/helpers';
import { CommandSchema } from './commands';
import { ProposeInputSchema } from './proposals';
import { commit, redo, undo } from './writer';

const order = (s: ReturnType<typeof projectWithVideo>) => s.project.tracks.map((t) => t.id);

it('moves a track to an index, clamping past the end, and rejects unknown ids', () => {
  const s = projectWithVideo();
  const [a, b, c, d] = order(s) as [string, string, string, string];
  expect(order(apply(s, [{ op: 'track.move', id: a, index: 2 }]))).toEqual([b, c, a, d]);
  expect(order(apply(s, [{ op: 'track.move', id: d, index: 0 }]))).toEqual([d, a, b, c]);
  expect(order(apply(s, [{ op: 'track.move', id: a, index: 99 }]))).toEqual([b, c, d, a]);
  expect(tryApply(s, [{ op: 'track.move', id: 'trk_none', index: 0 }])).toMatchObject({
    error: { code: 'NOT_FOUND', path: ['id'] },
  });
});

it('keeps clips on their track and allows moving locked tracks', () => {
  const s = projectWithVideo();
  const video = trackId(s.project, 'video');
  const withClip = apply(s, [
    { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
    { op: 'track.update', id: video, locked: true },
  ]);
  const top = (withClip.project.tracks.length - 1) as number;
  const moved = apply(withClip, [{ op: 'track.move', id: video, index: top }]);
  expect(order(moved).at(-1)).toBe(video);
  expect(moved.project.clips.clip_a).toBe(withClip.project.clips.clip_a);
  expect(moved.project.tracks.at(-1)?.locked).toBe(true);
});

it('undoes and redoes a move in one step', () => {
  const s = projectWithVideo();
  const id = order(s)[0] as string;
  const done = commit(
    s,
    {
      projectId: s.project.id,
      requestId: 'req_move',
      expectedRevision: s.project.revision,
      commands: [{ op: 'track.move', id, index: 3 }],
    },
    { kind: 'user' },
  );
  if (!done.ok) throw Error(done.error.message);
  const moved = done.value.state;
  expect(order(moved).at(-1)).toBe(id);
  const base = { projectId: s.project.id, expectedRevision: moved.project.revision };
  const back = undo(moved, { ...base, requestId: 'req_undo' });
  if (!back.ok) throw Error(back.error.message);
  expect(order(back.value.state)).toEqual(order(s));
  const again = redo(back.value.state, {
    projectId: s.project.id,
    expectedRevision: back.value.state.project.revision,
    requestId: 'req_redo',
  });
  if (!again.ok) throw Error(again.error.message);
  expect(order(again.value.state)).toEqual(order(moved));
});

it('is accepted by the command and agent proposal schemas', () => {
  const command = { op: 'track.move', id: 'trk_a', index: 1 };
  expect(CommandSchema.safeParse(command).success).toBe(true);
  expect(CommandSchema.safeParse({ ...command, index: -1 }).success).toBe(false);
  expect(
    ProposeInputSchema.safeParse({
      projectId: 'prj_a',
      expectedRevision: 0,
      requestId: 'req_a',
      commands: [command],
      rationale: 'Bring the overlay to the front.',
    }).success,
  ).toBe(true);
});
