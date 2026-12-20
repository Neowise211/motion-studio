import {
  BUILTIN_CATALOG,
  createProject,
  type MotionClip,
  materializeProps,
  type Project,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Inspector } from './Inspector';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));

const base = createProject({ name: 'Multi', preset: '16:9', id: 'prj_multi' });
const trackA = base.tracks[0];
const trackB = base.tracks[1];
const trackC = {
  id: 'trk_c',
  kind: 'overlay' as const,
  name: 'Overlay 2',
  locked: false,
  muted: false,
  hidden: false,
};
if (!trackA || !trackB) throw new Error('Expected default tracks');

function motionClip(
  id: string,
  trackId: string,
  start: number,
  length: number,
  values: MotionClip['values'],
): MotionClip {
  return {
    id,
    trackId,
    kind: 'motion',
    start,
    in: 0,
    length,
    designDurationInFrames: 180,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values,
    keys: {},
  };
}

const project: Project = {
  ...base,
  tracks: [trackA, trackB, trackC],
  clips: {
    clip_1: motionClip('clip_1', trackA.id, 10, 60, { x: -100, y: 0, opacity: 1, scale: 1 }),
    clip_2: motionClip('clip_2', trackB.id, 10, 90, { x: 20, y: 50, opacity: 1, scale: 1 }),
    clip_3: motionClip('clip_3', trackC.id, 40, 80, { x: 100, y: 100, opacity: 1, scale: 1 }),
  },
};

const currentProject = vi.fn(() => project);
const currentSelection = vi.fn(() => ['clip_1', 'clip_2', 'clip_3']);

vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  const state = () => ({ project: currentProject(), selection: currentSelection(), dispatch });
  return {
    playhead,
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

afterEach(() => {
  cleanup();
  currentProject.mockReturnValue(project);
  currentSelection.mockReturnValue(['clip_1', 'clip_2', 'clip_3']);
  dispatch.mockClear();
});

it('shows multi-clip badge and total span when multiple clips are selected', () => {
  render(<Inspector />);
  expect(screen.getByText('3 clips')).toBeTruthy();
  expect(screen.getByText('10–120 f')).toBeTruthy();
  expect(screen.getByText('110 f (3.7 s)')).toBeTruthy();
});

it('dispatches spatial alignment and distribution commands through Inspector', () => {
  render(<Inspector />);
  fireEvent.click(screen.getByRole('button', { name: 'Left' }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.value', id: 'clip_2', channel: 'x', value: -100 },
      { op: 'clip.value', id: 'clip_3', channel: 'x', value: -100 },
    ],
    'Align left',
  );

  dispatch.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Distribute H' }));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.value', id: 'clip_2', channel: 'x', value: 0 }],
    'Distribute horizontally',
  );

  dispatch.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Reset Origin' }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.value', id: 'clip_1', channel: 'x', value: 0 },
      { op: 'clip.value', id: 'clip_2', channel: 'x', value: 0 },
      { op: 'clip.value', id: 'clip_2', channel: 'y', value: 0 },
      { op: 'clip.value', id: 'clip_3', channel: 'x', value: 0 },
      { op: 'clip.value', id: 'clip_3', channel: 'y', value: 0 },
    ],
    'Reset origin',
  );
});

it('disables Distribute H/V when only 2 visual clips are selected', () => {
  currentSelection.mockReturnValue(['clip_1', 'clip_2']);
  render(<Inspector />);
  expect(screen.getByText('2 clips')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Distribute H' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Distribute V' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Left' }) as HTMLButtonElement).disabled).toBe(false);
});

it('applies stagger presets and dispatches clip.move commands', () => {
  render(<Inspector />);
  fireEvent.click(screen.getByRole('button', { name: '+15f' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stagger Starts' }));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.move', id: 'clip_2', trackId: trackB.id, start: 25 }],
    'Stagger clip starts',
  );
});

it('applies batch opacity and scale values cleanly', () => {
  render(<Inspector />);
  fireEvent.change(screen.getByLabelText('Opacity'), { target: { value: '0.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply opacity' }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.value', id: 'clip_1', channel: 'opacity', value: 0.5 },
      { op: 'clip.value', id: 'clip_2', channel: 'opacity', value: 0.5 },
      { op: 'clip.value', id: 'clip_3', channel: 'opacity', value: 0.5 },
    ],
    'Set batch opacity',
  );

  dispatch.mockClear();
  fireEvent.change(screen.getByLabelText('Scale'), { target: { value: '1.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply scale' }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.value', id: 'clip_1', channel: 'scale', value: 1.5 },
      { op: 'clip.value', id: 'clip_2', channel: 'scale', value: 1.5 },
      { op: 'clip.value', id: 'clip_3', channel: 'scale', value: 1.5 },
    ],
    'Set batch scale',
  );
});

it('shows locked track notice and skips locked clips in actions', () => {
  currentProject.mockReturnValue({
    ...project,
    tracks: project.tracks.map((t) => (t.id === trackC.id ? { ...t, locked: true } : t)),
  });
  render(<Inspector />);
  expect(screen.getByText('1 on locked track (skipped)')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Distribute H' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Right' }));
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.value', id: 'clip_1', channel: 'x', value: 20 }],
    'Align right',
  );
});
