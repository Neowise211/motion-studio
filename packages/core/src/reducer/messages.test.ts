import { expect, it } from 'vitest';
import { projectWithVideo, trackId, tryApply } from '../../../../tests/acceptance/helpers';
import type { AnyCommand } from '../commands';
import { closeMatches } from './messages';

const state = projectWithVideo();
const add = (props: Record<string, string | number | boolean>, component: object): AnyCommand =>
  ({
    op: 'clip.add',
    clip: {
      id: 'clip_msg',
      kind: 'motion',
      trackId: trackId(state.project, 'overlay'),
      start: 0,
      length: 30,
      designDurationInFrames: 30,
      component,
      props,
    },
  }) as AnyCommand;
const failure = (command: AnyCommand) => {
  const res = tryApply(state, [command]);
  if (res.ok) throw new Error('expected a rejection');
  return res.error;
};
const typeText = { type: 'template', id: 'typeText' };

it('names the clip, the prop, the value and the allowed range for a bad value', () => {
  const error = failure(add({ charsPerSecond: 9999 }, typeText));
  expect(error).toMatchObject({ code: 'INVALID_PROPS', commandIndex: 0 });
  expect(error.message).toContain('clip_msg');
  expect(error.message).toContain('"charsPerSecond" got 9999');
  expect(error.message).toContain('from 0.1 to 120');
  expect(failure(add({ mode: 'spin' }, typeText)).message).toContain('one of "type", "words"');
});

it('suggests the closest prop name for an unknown key', () => {
  const error = failure(add({ charsPerSecon: 10, colour: '#ffffff' }, typeText));
  expect(error.code).toBe('INVALID_PROPS');
  expect(error.message).toContain('unknown prop "charsPerSecon" (did you mean "charsPerSecond"?)');
  expect(error.message).toContain('Known props:');
});

it('lists close template ids for an unknown template', () => {
  const error = failure(add({}, { type: 'template', id: 'typeTxt' }));
  expect(error.code).toBe('NOT_FOUND');
  expect(error.message).toContain('typeText');
  expect(closeMatches('scribbel', ['scribble', 'pointer'])).toEqual(['scribble']);
});
