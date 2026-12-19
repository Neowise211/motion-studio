import { type Clip, createProject } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { draft, frames, pixels, snap, trim, validDrop, visible } from './geometry';

const project = createProject({ name: 'Sample', preset: '16:9' });
const c: Clip = {
  id: 'clip_a',
  kind: 'video',
  assetId: 'ast_a',
  trackId: project.tracks[0]?.id ?? '',
  start: 10,
  in: 3,
  length: 30,
  keys: {},
  values: {},
};
it('rounds to nearest frame at fractional zoom', () => {
  expect(frames(pixels(123, 0.75), 0.75)).toBe(123);
  expect(frames(7, 4)).toBe(2);
});
it('uses the closest edge at most six screen pixels away', () => {
  expect(snap([10, 40], [11.5, 50], 60, 4)).toBe(1.5);
  expect(snap([10, 40], [12, 50], 60, 4)).toBe(0);
  expect(snap([10, 40], [9, 50], 40.5, 4)).toBe(0.5);
  expect(draft(project, c, 'move', c.trackId, 36, 4, [50], 0).start).toBe(20);
});
it('clamps both ends and preserves source alignment', () => {
  expect(trim(c, 'left', -8, 45)).toMatchObject({ start: 7, in: 0, length: 33 });
  expect(trim({ ...c, start: 1 }, 'left', -9, 45).start).toBe(0);
  expect(trim(c, 'left', 99, 45)).toMatchObject({ start: 39, length: 1, in: 32 });
  expect(trim(c, 'right', 99, 45).length).toBe(42);
  expect(trim(c, 'right', -99, 45).length).toBe(1);
});
it('windows half-open spans and rejects collisions and incompatible tracks', () => {
  const row = Array.from({ length: 500 }, (_, i) => ({ ...c, id: `clip_${i}`, start: i * 30 }));
  expect(visible(row, 30, 90)).toEqual(row.slice(1, 3));
  expect(validDrop({ ...project, clips: Object.fromEntries(row.map((item) => [item.id, item])) }, c)).toBe(
    false,
  );
  expect(validDrop(project, { ...c, trackId: project.tracks[2]?.id ?? '' })).toBe(false);
  expect(validDrop({ ...project, clips: { [c.id]: c } }, c)).toBe(true);
});
