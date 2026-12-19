import type { Clip } from '@motion-studio/core';
import { createProject } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { addKey, nextMarkerLabel, transitionBatch } from './animation';
import { validDrop } from './geometry';

const clip: Clip = {
  kind: 'caption',
  text: 'A',
  id: 'clip_a',
  start: 10,
  length: 30,
  in: 5,
  trackId: 'trk_a',
  keys: {
    x: [
      { at: 5, value: 0, ease: 'linear' },
      { at: 25, value: 10, ease: 'linear' },
    ],
  },
  values: {},
};
const b = { ...clip, id: 'clip_b', start: 40 },
  c = { ...clip, id: 'clip_c', start: 80 };
it('keys the interpolated source value within a trimmed clip', () => {
  expect(addKey(clip, 'x', 20)).toMatchObject([{ op: 'key.set', key: { at: 15, value: 5 } }]);
  expect(addKey(clip, 'x', 40)).toEqual([]);
});
it('avoids an empty undo entry when a source key already exists', () => {
  expect(addKey(clip, 'x', 30)).toEqual([]);
  expect(addKey(clip, 'y', 30)).toMatchObject([{ op: 'key.set', key: { at: 25 } }]);
});
it('numbers markers after the highest remaining numbered label', () => {
  expect(nextMarkerLabel(['Intro 12'])).toBe('Marker 1');
  expect(nextMarkerLabel(['Marker 10', 'Marker 3', 'Marker 9', 'Marker 12 end'])).toBe('Marker 11');
});
it('moves the suffix and restores the original gaps on removal', () => {
  const batch = transitionBatch([clip, b, c], 1);
  expect(batch).toMatchObject([
    { op: 'clip.move', start: 32 },
    { op: 'clip.move', start: 72 },
    { op: 'transition.set', transition: { frames: 8 } },
  ]);
  const command = batch.at(-1);
  if (command?.op !== 'transition.set') throw Error('Missing fade');
  expect(
    transitionBatch([clip, { ...b, start: 32 }, { ...c, start: 72 }], 1, command.transition),
  ).toMatchObject([{ start: 40 }, { start: 80 }, { op: 'transition.remove' }]);
});
it('avoids triple overlaps and impossible cuts', () => {
  expect(transitionBatch([clip, b, { ...c, start: 44 }], 1).at(-1)).toMatchObject({
    transition: { frames: 4 },
  });
  expect(transitionBatch([clip, c], 1)).toEqual([]);
  expect(transitionBatch([clip, { ...b, length: 2 }], 1)).toEqual([]);
});

it('accepts move and trim adjustments to attached transitions except one-frame overlaps', () => {
  const right = { ...b, start: 32 };
  const project = {
    ...createProject({ name: 'Test', preset: '16:9' }),
    clips: { [clip.id]: clip, [right.id]: right },
    tracks: [
      { id: 'trk_a', name: 'Captions', kind: 'caption' as const, locked: false, muted: false, hidden: false },
    ],
    transitions: { trn_a: { id: 'trn_a', left: clip.id, right: right.id, frames: 8, kind: 'fade' as const } },
  };
  expect(validDrop(project, { ...right, length: 25 }, 'right')).toBe(true);
  expect(validDrop(project, { ...right, start: 39 })).toBe(false);
  expect(validDrop(project, { ...right, start: 35 })).toBe(true);
  expect(validDrop(project, { ...right, start: 40 })).toBe(true);
  expect(validDrop(project, { ...clip, length: 27 }, 'right')).toBe(true);
});
