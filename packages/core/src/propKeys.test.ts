import { expect, it } from 'vitest';
import {
  apply,
  projectWithVideo,
  titleClip,
  trackId,
  tryApply,
  videoClip,
} from '../../../tests/acceptance/helpers';
import { fieldsFor } from './catalog';
import { CommandSchema } from './commands';
import { ClipSchema, type MotionClip, propChannelField } from './model';
import { propsAt } from './time';
import { redo, undo } from './writer';

function setup() {
  const s = projectWithVideo();
  const overlay = trackId(s.project, 'overlay');
  const wave: MotionClip = {
    id: 'clip_w',
    kind: 'motion',
    trackId: overlay,
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'template', id: 'waveform' },
    props: {},
    designDurationInFrames: 60,
  };
  return apply(s, [
    { op: 'clip.add', clip: wave },
    { op: 'clip.add', clip: videoClip(s.project, 'clip_v', 100, 30) },
    { op: 'clip.add', clip: titleClip(s.project, 'clip_t', 200) },
  ]);
}
const key = (at: number, value: number, ease: 'linear' | 'hold' = 'linear') => ({ at, value, ease });
const set = (id: string, channel: string, k: ReturnType<typeof key>) =>
  ({ op: 'key.set', id, channel, key: k }) as const;

it('parses prop channels and rejects malformed ones', () => {
  expect(propChannelField('prop:amplitude')).toBe('amplitude');
  expect(propChannelField('x')).toBeUndefined();
  for (const channel of ['prop:amplitude', 'x'])
    expect(CommandSchema.safeParse(set('clip_w', channel, key(0, 1))).success).toBe(true);
  for (const channel of ['prop:', 'prop:1a', 'prop:a-b', 'amplitude', 'prop:' + 'a'.repeat(33)])
    expect(CommandSchema.safeParse(set('clip_w', channel, key(0, 1))).success).toBe(false);
  // Old clips without prop keys parse unchanged.
  const old = { ...setup().project.clips.clip_v, keys: { x: [key(0, 1)] } };
  expect(ClipSchema.safeParse(old).success).toBe(true);
});

it('accepts a prop key within range and sorts keys', () => {
  const s = apply(setup(), [
    set('clip_w', 'prop:amplitude', key(30, 1)),
    set('clip_w', 'prop:amplitude', key(0, 0)),
  ]);
  expect(s.project.clips.clip_w?.keys['prop:amplitude']?.map((k) => k.at)).toEqual([0, 30]);
});

it('rejects wrong clip kind, unknown field, non-number field and out-of-range values', () => {
  const s = setup();
  const wrongKind = tryApply(s, [set('clip_v', 'prop:amplitude', key(0, 1))]);
  expect(wrongKind).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  expect(JSON.stringify(wrongKind)).toContain('clip_v');
  const unknown = tryApply(s, [set('clip_w', 'prop:nope', key(0, 1))]);
  expect(unknown).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  expect(JSON.stringify(unknown)).toMatch(/clip_w.*nope.*amplitude/);
  const notNumber = tryApply(s, [set('clip_w', 'prop:mirror', key(0, 1))]);
  expect(notNumber).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  const text = tryApply(s, [set('clip_t', 'prop:text', key(0, 1))]);
  expect(text).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  const range = tryApply(s, [set('clip_w', 'prop:amplitude', key(0, 1.5))]);
  expect(range).toMatchObject({ error: { code: 'OUT_OF_RANGE' } });
  expect(JSON.stringify(range)).toContain('0 to 1');
});

it('keeps prop keys through split, trim and duplicate-style clones, and undoes', () => {
  const s0 = setup();
  const s = apply(s0, [
    set('clip_w', 'prop:amplitude', key(10, 0)),
    set('clip_w', 'prop:amplitude', key(40, 1)),
  ]);
  const split = apply(s, [{ op: 'clip.split', id: 'clip_w', at: 30, rightId: 'clip_w2' }]);
  expect(split.project.clips.clip_w?.keys['prop:amplitude']).toHaveLength(2);
  expect(split.project.clips.clip_w2).toMatchObject({
    in: 30,
    keys: { 'prop:amplitude': [key(10, 0), key(40, 1)] },
  });
  const trimmed = apply(s, [{ op: 'clip.trim', id: 'clip_w', start: 5, length: 50 }]);
  expect(trimmed.project.clips.clip_w?.in).toBe(5);
  expect(trimmed.project.clips.clip_w?.keys['prop:amplitude']).toHaveLength(2);
  const next = apply(s0, [set('clip_w', 'prop:amplitude', key(0, 0.5))]);
  const back = undo(next, {
    projectId: next.project.id,
    expectedRevision: next.project.revision,
    requestId: 'req_u',
  });
  if (!back.ok) throw Error(back.error.message);
  expect(back.value.state.project.clips.clip_w?.keys).toEqual({});
  const again = redo(back.value.state, {
    projectId: next.project.id,
    expectedRevision: back.value.receipt.revision,
    requestId: 'req_r',
  });
  expect(again).toMatchObject({ ok: true });
});

it('samples keyed props with easing, clamping and holds unkeyed ones', () => {
  const s = apply(setup(), [
    set('clip_w', 'prop:amplitude', key(0, 0)),
    set('clip_w', 'prop:amplitude', key(30, 1)),
    set('clip_w', 'prop:amplitude', key(60, 0)),
    set('clip_w', 'prop:speed', key(0, 2, 'hold')),
    set('clip_w', 'prop:speed', key(20, 8)),
  ]);
  const clip = s.project.clips.clip_w as MotionClip;
  const fields = fieldsFor(s.project, clip.component);
  const at = (u: number) => propsAt(clip, fields, u);
  expect(at(0).amplitude).toBe(0);
  expect(at(15).amplitude).toBeCloseTo(0.5);
  expect(at(30).amplitude).toBe(1);
  expect(at(45).amplitude).toBeCloseTo(0.5);
  expect(at(60).amplitude).toBe(0);
  expect(at(10).speed).toBe(2);
  expect(at(25).speed).toBe(8);
  expect(at(0).taper).toBe(clip.props.taper);
  // Unkeyed clips return the stored props object untouched.
  expect(propsAt({ props: clip.props, keys: {} }, fields, 5)).toBe(clip.props);
  // Hand-edited out-of-range keys are clamped on render.
  const bad = { props: clip.props, keys: { 'prop:amplitude': [key(0, 5)] } };
  expect(propsAt(bad, fields, 0).amplitude).toBe(1);
});
