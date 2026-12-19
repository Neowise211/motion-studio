import { BUILTIN_CATALOG, createProject, type MotionClip, materializeProps } from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Inspector } from './Inspector';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));
vi.mock('../state/store', () => {
  const state = () => ({ project: current(), selection: [clip.id], dispatch });
  return {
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
  expect(screen.getByLabelText('body').tagName).toBe('TEXTAREA');
  await act(async () => {
    fireEvent.click(screen.getByLabelText('active'));
  });
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.props', id: clip.id, patch: { active: true } }],
    'Edit props',
  );
});
