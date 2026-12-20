import {
  BUILTIN_CATALOG,
  createProject,
  type MotionClip,
  materializeProps,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { Inspector } from './Inspector';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));
vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  const state = () => ({ project: current(), selection: [clip.id], dispatch });
  return {
    playhead,
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});
const project = createProject({ name: 'Inspector', preset: '9:16' });
const clip: MotionClip = {
  id: 'clip_title',
  trackId: project.tracks[1]?.id ?? '',
  kind: 'motion',
  start: 10,
  in: 0,
  length: 90,
  designDurationInFrames: 90,
  component: { type: 'builtin', id: 'title' },
  props: materializeProps(BUILTIN_CATALOG.title.fields),
  values: {},
  keys: {},
};
const fixture = { ...project, clips: { [clip.id]: clip } };
const current = vi.fn(() => fixture);
afterEach(() => {
  current.mockReturnValue(fixture);
  cleanup();
  playhead.set(0);
  vi.restoreAllMocks();
  vi.useRealTimers();
  dispatch.mockClear();
});

it('dispatches one patch after 300ms idle, preserving text through immediate colour edits', async () => {
  vi.useFakeTimers();
  render(<Inspector />);
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'A' } });
  act(() => vi.advanceTimersByTime(250));
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Ab' } });
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Text colour'), { target: { value: '#ff3366' } });
  });
  act(() => vi.advanceTimersByTime(299));
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.props', id: clip.id, patch: { color: '#ff3366' } }],
    'Edit props',
  );
  expect((screen.getByLabelText('Text') as HTMLInputElement).value).toBe('Ab');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'clip.props', id: clip.id, patch: { text: 'Ab' } }],
    'Edit props',
  );
});
it('edits static channels and flushes pending text on deselection', () => {
  const view = render(<Inspector />);
  fireEvent.change(screen.getByLabelText('x'), { target: { value: '-15' } });
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.value', id: clip.id, channel: 'x', value: -15 }],
    'Edit transform',
  );
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'New title' } });
  view.unmount();
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'clip.props', id: clip.id, patch: { text: 'New title' } }],
    'Edit props',
  );
});

it('uses generated fields without executing the definition', async () => {
  const fields = {
    active: { type: 'boolean' as const, default: false },
    body: { type: 'text' as const, multiline: true, default: '', maxLength: 30 },
  };
  const generated = {
    ...clip,
    component: { type: 'generated' as const, id: 'cmp_test' },
    props: materializeProps(fields),
  };
  const state = {
    ...fixture,
    components: { cmp_test: { id: 'cmp_test', name: 'Card', source: '', compiled: '', fields } },
    clips: { [clip.id]: generated },
  };
  current.mockReturnValue(state);
  render(<Inspector />);
  expect(screen.getByLabelText('Body').tagName).toBe('TEXTAREA');
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Active'));
  });
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.props', id: clip.id, patch: { active: true } }],
    'Edit props',
  );
});

function renderTrimmed() {
  const trimmed: MotionClip = {
    ...clip,
    start: 100,
    in: 20,
    length: 40,
    values: { rotate: 12 },
    keys: {
      x: [
        { at: 10, value: 0, ease: 'linear' },
        { at: 20, value: 10, ease: 'linear' },
        { at: 40, value: 50, ease: 'easeOut' },
        { at: 60, value: 80, ease: 'linear' },
      ],
    },
  };
  current.mockReturnValue({ ...project, clips: { [clip.id]: trimmed } });
  playhead.set(110);
  render(<Inspector />);
}
function button(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

it('adds a first key from the static value and inserts interpolated keys on the source clock', () => {
  renderTrimmed();
  for (const name of ['x', 'y', 'scale', 'rotation', 'opacity'])
    expect(button(`Add ${name} keyframe`).getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(button('Add rotation keyframe'));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'key.set', id: clip.id, channel: 'rotate', key: { at: 30, value: 12, ease: 'linear' } }],
    'Add keyframe',
  );
  expect((screen.getByLabelText('x') as HTMLInputElement).value).toBe('30');
  fireEvent.click(button('Add x keyframe'));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'key.set', id: clip.id, channel: 'x', key: { at: 30, value: 30, ease: 'linear' } }],
    'Add keyframe',
  );
  const x = screen.getByLabelText('x');
  dispatch.mockClear();
  fireEvent.change(x, { target: { value: '1' } });
  fireEvent.change(x, { target: { value: '17' } });
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.blur(x);
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'key.set', id: clip.id, channel: 'x', key: { at: 30, value: 17, ease: 'linear' } }],
    'Add keyframe',
  );
});

it('updates the indicator on seek and preserves the current key easing during editing', () => {
  renderTrimmed();
  act(() => playhead.set(120));
  expect(button('Remove x keyframe').getAttribute('aria-pressed')).toBe('true');
  const x = screen.getByLabelText('x');
  fireEvent.change(x, { target: { value: '6' } });
  fireEvent.change(x, { target: { value: '63' } });
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.keyDown(x, { key: 'Enter' });
  fireEvent.blur(x);
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'key.set', id: clip.id, channel: 'x', key: { at: 40, value: 63, ease: 'easeOut' } }],
    'Edit keyframe',
  );
  fireEvent.click(button('Remove x keyframe'));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'key.remove', id: clip.id, channel: 'x', at: 40 }],
    'Remove keyframe',
  );
});

it('seeks visible keys only and disables edits past the exclusive end', () => {
  const seek = vi.spyOn(playhead, 'seek');
  renderTrimmed();
  fireEvent.click(button('Previous x keyframe'));
  fireEvent.click(button('Next x keyframe'));
  expect(seek.mock.calls).toEqual([[100], [120]]);
  act(() => playhead.set(100));
  expect(button('Previous x keyframe').disabled).toBe(true);
  act(() => playhead.set(120));
  expect(button('Next x keyframe').disabled).toBe(true);
  act(() => playhead.set(140));
  expect(button('Add x keyframe').disabled).toBe(true);
  expect((screen.getByLabelText('x') as HTMLInputElement).disabled).toBe(true);
  expect(dispatch).not.toHaveBeenCalled();
});

it('keeps the exact sample when adding a key from a rounded display', () => {
  const keys: MotionClip['keys'] = {
    scale: [
      { at: 0, value: 1, ease: 'linear' },
      { at: 3, value: 2, ease: 'linear' },
    ],
  };
  current.mockReturnValue({ ...project, clips: { [clip.id]: { ...clip, keys } } });
  playhead.set(clip.start + 1);
  render(<Inspector />);
  expect((screen.getByLabelText('scale') as HTMLInputElement).value).toBe('1.3333');
  fireEvent.click(button('Add scale keyframe'));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'key.set', id: clip.id, channel: 'scale', key: { at: 1, value: 1 + 1 / 3, ease: 'linear' } }],
    'Add keyframe',
  );
});

it('keeps the focused input across seeks and discards stale drafts even on returning to the same frame', () => {
  renderTrimmed();
  const x = screen.getByLabelText('x') as HTMLInputElement;
  x.focus();
  fireEvent.change(x, { target: { value: '99' } });
  act(() => playhead.set(120));
  expect(screen.getByLabelText('x')).toBe(x);
  expect(document.activeElement).toBe(x);
  expect(x.value).toBe('50');
  act(() => playhead.set(110));
  expect(x.value).toBe('30');
  fireEvent.blur(x);
  expect(dispatch).not.toHaveBeenCalled();
});

it('ignores an empty or unchanged keyed value', () => {
  renderTrimmed();
  const x = screen.getByLabelText('x');
  fireEvent.change(x, { target: { value: '' } });
  fireEvent.keyDown(x, { key: 'Enter' });
  fireEvent.change(x, { target: { value: '30.0' } });
  fireEvent.blur(x);
  expect(dispatch).not.toHaveBeenCalled();
});

it('shows a humanized name and a described-by help line for fields', () => {
  const typeText = {
    ...clip,
    component: { type: 'template' as const, id: 'typeText' },
    props: materializeProps(TEMPLATE_CATALOG.typeText?.fields ?? {}),
  };
  current.mockReturnValue({ ...project, clips: { [clip.id]: typeText } });
  render(<Inspector />);
  const speed = screen.getByLabelText('Chars per second');
  const help = document.getElementById(speed.getAttribute('aria-describedby') ?? '');
  expect(help?.textContent).toMatch(/characters per second/i);
  expect(screen.queryByText('charsPerSecond')).toBeNull();
});

it('falls back to a humanized name when a field has no label', () => {
  const generated = {
    ...clip,
    component: { type: 'generated' as const, id: 'cmp_x' },
    props: { barWidth: 4 },
  };
  current.mockReturnValue({
    ...project,
    clips: { [clip.id]: generated },
    components: {
      cmp_x: {
        id: 'cmp_x',
        name: 'X',
        fields: { barWidth: { type: 'number', min: 0, max: 10, default: 4 } },
      },
    },
  } as never);
  render(<Inspector />);
  expect(screen.getByLabelText('Bar width')).toBeTruthy();
});
