// @vitest-environment jsdom
import type { Transition } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { colorValue, TransitionPanel, withOption } from './TransitionOptions';

const dispatch = vi.fn(async () => ({ ok: true }));
vi.mock('../state/store', () => ({
  useEditor: { getState: () => ({ dispatch, project: undefined }) },
  playhead: { frame: 0 },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const wave: Transition = { id: 'trn_a', left: 'clip_a', right: 'clip_b', frames: 12, kind: 'wave' };

it('sets and clears single options, dropping an empty options object', () => {
  const next = withOption(wave, 'direction', 'left');
  expect(next).toEqual({ ...wave, options: { direction: 'left' } });
  expect(withOption(next as Transition, 'direction', undefined)).toEqual(wave);
});

it('normalises colours for the picker', () => {
  expect(colorValue('#ABC', '#000000')).toBe('#aabbcc');
  expect(colorValue('#11223344', '#000000')).toBe('#112233');
  expect(colorValue(undefined, '#ffffff')).toBe('#ffffff');
});

it('shows labelled options for a wave and edits each through one transition.set', () => {
  render(<TransitionPanel edge={wave} locked={false} onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Direction'), { target: { value: 'left' } });
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'transition.set', transition: { ...wave, options: { direction: 'left' } } }],
    'Set transition direction',
  );
  fireEvent.change(screen.getByLabelText('Edge'), { target: { value: 'halftone' } });
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'transition.set', transition: { ...wave, options: { edge: 'halftone' } } }],
    'Set transition edge',
  );
  expect(screen.getByLabelText('Easing')).toBeTruthy();
  expect(screen.getByLabelText(/Waves/)).toBeTruthy();
  expect(screen.getByLabelText(/Amplitude/)).toBeTruthy();
});

it('shows colour and width only for band edges and validates input', () => {
  const edge: Transition = { ...wave, options: { edge: 'halftone' } };
  render(<TransitionPanel edge={edge} locked={false} onClose={() => {}} />);
  const color = screen.getByLabelText('Edge colour', { selector: 'input[type=text]' });
  fireEvent.change(color, { target: { value: 'blue' } });
  fireEvent.blur(color);
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.change(color, { target: { value: '#9fd8ff' } });
  fireEvent.blur(color);
  expect(dispatch).toHaveBeenCalledWith(
    [
      {
        op: 'transition.set',
        transition: { ...wave, options: { edge: 'halftone', edgeColor: '#9fd8ff' } },
      },
    ],
    'Set transition edge colour',
  );
  const width = screen.getByLabelText(/Edge width/);
  fireEvent.change(width, { target: { value: '999' } });
  fireEvent.blur(width);
  expect(dispatch).toHaveBeenCalledTimes(1);
});

it('has nothing to edit for a fade and disables controls when locked', () => {
  render(<TransitionPanel edge={{ ...wave, kind: 'fade' }} locked onClose={() => {}} />);
  expect(screen.queryByLabelText('Direction')).toBeNull();
  expect(screen.getByText(/no extra options/)).toBeTruthy();
});

it('shows tailored controls for the v2 transitions', () => {
  const { rerender } = render(
    <TransitionPanel edge={{ ...wave, kind: 'whipPan' }} locked={false} onClose={() => {}} />,
  );
  expect(screen.getByLabelText('Direction')).toBeTruthy();
  expect(screen.getByLabelText('Easing')).toBeTruthy();

  rerender(<TransitionPanel edge={{ ...wave, kind: 'filmBurn' }} locked={false} onClose={() => {}} />);
  expect(screen.getByLabelText('Edge colour', { selector: 'input[type=text]' })).toBeTruthy();
  expect(screen.getByLabelText('Edge colour 2', { selector: 'input[type=text]' })).toBeTruthy();
  expect(screen.getByLabelText(/Centre X/)).toBeTruthy();

  rerender(<TransitionPanel edge={{ ...wave, kind: 'gridWipe' }} locked={false} onClose={() => {}} />);
  expect(screen.getByLabelText('Direction')).toBeTruthy();
  expect(screen.getByLabelText(/Grid density/)).toBeTruthy();

  rerender(<TransitionPanel edge={{ ...wave, kind: 'zoomBlur' }} locked={false} onClose={() => {}} />);
  expect(screen.getByLabelText('Easing')).toBeTruthy();
  expect(screen.queryByLabelText('Direction')).toBeNull();

  rerender(<TransitionPanel edge={{ ...wave, kind: 'halftoneSpiral' }} locked={false} onClose={() => {}} />);
  expect(screen.getByLabelText(/Spiral arms/)).toBeTruthy();
  expect(screen.getByLabelText(/Centre Y/)).toBeTruthy();
});
