import {
  type Clip,
  createProject,
  MAX_FRAMES,
  type Project,
  simulate,
  sourceFrameAt,
} from '@motion-studio/core';
import { expect, it } from 'vitest';
import { copyBatch, snapshot } from './clipboard';

const a: Clip = {
  kind: 'caption',
  text: 'A',
  id: 'clip_a',
  trackId: 'trk_a',
  start: 10,
  length: 30,
  in: 5,
  values: { x: 2 },
  keys: { x: [{ at: 15, value: 4, ease: 'linear' }] },
};
const b = { ...a, id: 'clip_b', trackId: 'trk_b', start: 25 };
function project(...clips: Clip[]): Project {
  return {
    ...createProject({ name: 'Copy', preset: '16:9' }),
    tracks: ['trk_a', 'trk_b'].map((id) => ({
      id,
      kind: 'caption',
      name: id,
      locked: false,
      muted: false,
      hidden: false,
    })),
    clips: Object.fromEntries(clips.map((c) => [c.id, c])),
  };
}
it('duplicates at the first gap large enough for the selection', () => {
  const p = project(a, { ...a, id: 'clip_block', start: 45 }, { ...a, id: 'clip_next', start: 105 });
  const batch = copyBatch(p, snapshot(p, [a]));
  expect(batch).toMatchObject([{ op: 'clip.add', clip: { start: 75, trackId: a.trackId } }]);
  expect(simulate(p, batch).ok).toBe(true);
});
it('pastes with relative timing, source keys and fresh IDs, isolating just the occupied row', () => {
  const p = project(a, b, { ...a, id: 'clip_block', start: 100 });
  const source = snapshot(p, [a, b]);
  const batch = copyBatch(p, source, 100);
  expect(batch).toMatchObject([
    { op: 'clip.add', clip: { trackId: b.trackId, start: 115 } },
    { op: 'track.add', kind: 'caption', index: 1 },
    { op: 'clip.add', clip: { start: 100, in: 5, keys: a.keys, values: a.values } },
  ]);
  expect(simulate(p, batch).ok).toBe(true);
  const copy = batch[2];
  if (copy?.op !== 'clip.add') throw Error('Missing copy');
  expect(copy.clip.id).not.toBe(a.id);
  expect(sourceFrameAt(copy.clip, 110)).toBe(15);
  expect(copyBatch(p, source, 100)).not.toEqual(batch);
  expect(copyBatch(p, source, MAX_FRAMES - 30)).toEqual([]);
});
it('copies internal transitions with remapped endpoints', () => {
  const right = { ...a, id: 'clip_right', start: 32 };
  const p: Project = {
    ...project(a, right),
    transitions: { trn_a: { id: 'trn_a', left: a.id, right: right.id, frames: 8, kind: 'fade' } },
  };
  const batch = copyBatch(p, snapshot(p, [right, a]));
  expect(batch.map((c) => c.op)).toEqual(['clip.add', 'clip.add', 'transition.set']);
  expect(simulate(p, batch).ok).toBe(true);
});
it('reuses a generated component and captures its props without a definition command', () => {
  const clip: Clip = {
    id: 'clip_title',
    trackId: 'trk_a',
    start: 10,
    length: 30,
    in: 5,
    keys: {},
    values: {},
    kind: 'motion',
    component: { type: 'generated', id: 'cmp_title' },
    props: { text: 'Title' },
    designDurationInFrames: 50,
  };
  const base = project(clip);
  const p: Project = { ...base, tracks: base.tracks.map((t) => ({ ...t, kind: 'overlay' })) };
  const source = snapshot(p, [clip]);
  expect(source.clips[0]).not.toBe(clip);
  expect(copyBatch(p, source)).toMatchObject([
    { op: 'clip.add', clip: { component: clip.component, props: clip.props, designDurationInFrames: 50 } },
  ]);
});
