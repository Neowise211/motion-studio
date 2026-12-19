import { expect, it } from 'vitest';
import {
  apply,
  projectWithVideo,
  titleClip,
  trackId,
  tryApply,
  videoClip,
} from '../../../tests/acceptance/helpers';
import { HISTORY_LIMIT } from './history';
import { MAX_FRAMES } from './model';
import { commit, redo, simulate, undo } from './writer';

it('isolates commands and split pieces even before Immer finalizes a batch', () => {
  const { project } = projectWithVideo();
  const clip = videoClip(project, 'clip_a', 0, 30);
  const result = simulate(project, [
    { op: 'clip.add', clip },
    { op: 'clip.split', id: clip.id, at: 12, rightId: 'clip_b' },
    { op: 'clip.value', id: 'clip_b', channel: 'x', value: 9 },
  ]);
  expect(clip.length).toBe(30);
  expect(project.clips).toEqual({});
  expect(result).toMatchObject({
    ok: true,
    value: {
      changedIds: ['clip_a', 'clip_b'],
      project: { revision: project.revision, clips: { clip_b: { values: { x: 9 } } } },
    },
  });
  if (result.ok) expect(result.value.project.clips.clip_a?.values).toEqual({});
});

it('reports final failures against the responsible command and rejects extra props', () => {
  const { project } = projectWithVideo();
  const clip = titleClip(project, 'clip_t', 0);
  expect(
    simulate(project, [
      { op: 'clip.add', clip },
      { op: 'clip.props', id: clip.id, patch: { unknown: true } },
      { op: 'project.rename', name: 'Other' },
    ]),
  ).toMatchObject({ ok: false, error: { code: 'INVALID_PROPS', commandIndex: 1, path: ['patch'] } });
  expect(simulate(project, [{ op: 'clip.add', clip: { ...clip, start: MAX_FRAMES } }])).toMatchObject({
    ok: false,
    error: { code: 'OUT_OF_RANGE', path: ['clip', 'start'] },
  });
});

it('requires preparation and fills new component fields on replacement', () => {
  const s = projectWithVideo();
  const define = {
    op: 'motion.define',
    id: 'cmp_one',
    name: 'One',
    source: 'example',
    fields: { visible: { type: 'boolean', default: true } },
  } as const;
  const prepared = { cmp_one: { compiled: 'example' } };
  expect(tryApply(s, [define])).toMatchObject({ error: { code: 'COMPILE_ERROR' } });
  const next = apply(
    s,
    [
      define,
      { op: 'clip.add', clip: titleClip(s.project, 'clip_t', 0) },
      { op: 'clip.component', component: { type: 'generated', id: define.id }, id: 'clip_t', props: {} },
    ],
    prepared,
  );
  expect(next.project.clips.clip_t).toMatchObject({ props: { visible: true } });
  expect(tryApply(next, [define], prepared)).toMatchObject({ error: { code: 'DUPLICATE_ID' } });
});

it('fills defaults for forward references and rejects unknown replacement props', () => {
  const state = projectWithVideo();
  const clip = titleClip(state.project, 'clip_title', 0);
  const component = { type: 'generated', id: 'cmp_later' } as const;
  const next = apply(
    state,
    [
      { op: 'clip.add', clip },
      { op: 'clip.component', id: clip.id, component, props: {} },
      {
        op: 'motion.define',
        id: component.id,
        name: 'Later',
        source: 'example',
        fields: { shown: { type: 'boolean', default: false } },
      },
    ],
    { cmp_later: { compiled: 'example' } },
  );
  expect(next.project.clips[clip.id]).toMatchObject({ props: { shown: false } });
  expect(
    tryApply(next, [{ op: 'clip.component', id: clip.id, component, props: { extra: true } }]),
  ).toMatchObject({ error: { code: 'INVALID_PROPS', path: ['props'] } });
});

it('checks both track locks and keeps unchanged clips shared', () => {
  const s = projectWithVideo();
  const clip = videoClip(s.project, 'clip_a', 0, 30);
  const overlay = trackId(s.project, 'overlay');
  const next = apply(s, [
    { op: 'clip.add', clip },
    { op: 'track.update', id: overlay, locked: true },
  ]);
  expect(tryApply(next, [{ op: 'clip.move', id: clip.id, trackId: overlay, start: 0 }])).toMatchObject({
    error: { code: 'TRACK_LOCKED' },
  });
  const locked = apply(next, [{ op: 'track.update', id: clip.trackId, locked: true }]);
  expect(locked.project.clips.clip_a).toBe(next.project.clips.clip_a);
  expect(tryApply(locked, [{ op: 'clip.remove', id: clip.id }])).toMatchObject({
    error: { code: 'TRACK_LOCKED' },
  });
});

it('keeps retries idempotent across storage and later edits, including undo', () => {
  const s = projectWithVideo();
  const req = { projectId: s.project.id, expectedRevision: 1, requestId: 'req_undo' };
  const result = undo(JSON.parse(JSON.stringify(s)), req);
  if (!result.ok) throw Error(result.error.message);
  const { state, receipt } = result.value;
  expect(state.project.assets).toEqual({});
  expect(undo(state, req)).toEqual(result);
  expect(redo(state, req)).toMatchObject({ error: { code: 'REQUEST_ID_REUSED' } });
  const later = apply(state, [{ op: 'project.rename', name: 'Later' }]);
  expect(undo(later, req)).toEqual({ ok: true, value: { state: later, receipt } });
  expect(undo(later, { ...req, requestId: 'req_other' })).toMatchObject({
    error: { code: 'STALE_REVISION' },
  });
});

it('bounds persisted history and receipts independently', () => {
  let s = projectWithVideo();
  for (let i = 0; i < 201; i++) {
    const result = commit(
      s,
      {
        projectId: s.project.id,
        requestId: `req_${i}`,
        expectedRevision: s.project.revision,
        commands: [{ op: 'project.rename', name: String(i) }],
      },
      { kind: 'user' },
    );
    if (!result.ok) throw Error(result.error.message);
    s = result.value.state;
  }
  expect(s.past).toHaveLength(HISTORY_LIMIT);
  expect(Object.keys(s.receipts)).toHaveLength(200);
  expect(s.receipts.req_0).toBeUndefined();
  expect(s.receipts.req_1).toBeDefined();
});
