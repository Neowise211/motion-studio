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

it('shows Direction with readable labels for a flip transition and edits through one transition.set', () => {
  const flip: Transition = { id: 'trn_f', left: 'clip_a', right: 'clip_b', frames: 12, kind: 'flip' };
  const { rerender } = render(<TransitionPanel edge={flip} locked={false} onClose={() => {}} />);
  expect(screen.queryByText(/no extra options/)).toBeNull();
  expect(screen.queryByLabelText('Edge')).toBeNull();
  expect(screen.queryByLabelText('Easing')).toBeNull();
  expect(screen.queryByLabelText(/Waves/)).toBeNull();
  expect(screen.queryByLabelText(/Amplitude/)).toBeNull();
  expect(screen.queryByLabelText(/Centre X/)).toBeNull();

  const select = screen.getByLabelText('Direction') as HTMLSelectElement;
  expect(select.value).toBe('right');
  expect([...select.options].map((option) => ({ value: option.value, text: option.text }))).toEqual([
    { value: 'left', text: 'Left (right to left)' },
    { value: 'right', text: 'Right (left to right)' },
    { value: 'up', text: 'Up (bottom to top)' },
    { value: 'down', text: 'Down (top to bottom)' },
  ]);

  for (const direction of ['up', 'down', 'left', 'right'] as const) {
    fireEvent.change(select, { target: { value: direction } });
    expect(dispatch).toHaveBeenLastCalledWith(
      [{ op: 'transition.set', transition: { ...flip, options: { direction } } }],
      'Set transition direction',
    );
  }
  expect(dispatch).toHaveBeenCalledTimes(4);

  rerender(
    <TransitionPanel edge={{ ...flip, options: { direction: 'up' } }} locked={false} onClose={() => {}} />,
  );
  expect((screen.getByLabelText('Direction') as HTMLSelectElement).value).toBe('up');
  fireEvent.click(screen.getByRole('button', { name: 'Reset options' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'transition.set', transition: flip }],
    'Reset transition options',
  );
});

it('disables flip direction control when locked', () => {
  const flip: Transition = {
    id: 'trn_f',
    left: 'clip_a',
    right: 'clip_b',
    frames: 12,
    kind: 'flip',
    options: { direction: 'down' },
  };
  render(<TransitionPanel edge={flip} locked onClose={() => {}} />);
  expect((screen.getByLabelText('Direction') as HTMLSelectElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Reset options' }) as HTMLButtonElement).disabled).toBe(true);
});
