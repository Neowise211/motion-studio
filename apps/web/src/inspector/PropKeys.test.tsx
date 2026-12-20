import { createProject, type MotionClip, materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { Inspector } from './Inspector';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));
vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  const state = () => ({ project: current(), selection: ['clip_w'], dispatch });
  return {
    playhead,
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});
const project = createProject({ name: 'Prop keys', preset: '16:9' });
const wave: MotionClip = {
  id: 'clip_w',
  trackId: project.tracks[1]?.id ?? '',
  kind: 'motion',
  start: 10,
  in: 0,
  length: 60,
  designDurationInFrames: 60,
  component: { type: 'template', id: 'waveform' },
  props: materializeProps(TEMPLATE_CATALOG.waveform?.fields ?? {}),
  values: {},
  keys: {},
};
const withKeys = (keys: MotionClip['keys']) => ({ ...project, clips: { clip_w: { ...wave, keys } } });
const current = vi.fn(() => withKeys({}));
afterEach(() => {
  cleanup();
  playhead.set(0);
  dispatch.mockClear();
});
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

it('adds a first prop key from the stored value as one command', () => {
  playhead.set(25);
  render(<Inspector />);
  expect(button('Add Amplitude keyframe').getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button('Add Amplitude keyframe'));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'key.set', id: 'clip_w', channel: 'prop:amplitude', key: { at: 15, value: 0.8, ease: 'linear' } }],
    'Add keyframe',
  );
});

it('an unkeyed number edit is still a plain prop patch', () => {
  render(<Inspector />);
  fireEvent.change(field('Amplitude'), { target: { value: '0.3' } });
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.props', id: 'clip_w', patch: { amplitude: 0.3 } }],
    'Edit props',
  );
});

it('shows the sampled value, edits a keyed field as a key, and seeks and removes keys', () => {
  current.mockReturnValue(
    withKeys({
      'prop:amplitude': [
        { at: 0, value: 0, ease: 'linear' },
        { at: 30, value: 1, ease: 'easeOut' },
      ],
    }),
  );
  playhead.set(25);
  render(<Inspector />);
  expect(field('Amplitude').value).toBe('0.5');
  const input = field('Amplitude');
  fireEvent.change(input, { target: { value: '0.25' } });
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenCalledWith(
    [
      {
        op: 'key.set',
        id: 'clip_w',
        channel: 'prop:amplitude',
        key: { at: 15, value: 0.25, ease: 'linear' },
      },
    ],
    'Add keyframe',
  );
  const seek = vi.spyOn(playhead, 'seek');
  fireEvent.click(button('Next Amplitude keyframe'));
  expect(seek).toHaveBeenCalledWith(40);
  act(() => playhead.set(40));
  expect(field('Amplitude').value).toBe('1');
  fireEvent.click(button('Remove Amplitude keyframe'));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'key.remove', id: 'clip_w', channel: 'prop:amplitude', at: 30 }],
    'Remove keyframe',
  );
});
