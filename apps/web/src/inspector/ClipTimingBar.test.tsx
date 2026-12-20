import {
  BUILTIN_CATALOG,
  type CaptionClip,
  type Command,
  createProject,
  type MotionClip,
  materializeProps,
} from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { ClipTimingBar } from './ClipTimingBar';

const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: Command[], _label?: string) => ({ ok: true })),
}));
vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  return {
    playhead,
    useEditor: Object.assign(() => undefined, {
      getState: () => ({ dispatch }),
    }),
  };
});

const baseProject = createProject({ name: 'Timing Bar', preset: '9:16' });
const overlayTrack = baseProject.tracks[1]?.id ?? '';
const captionTrack = baseProject.tracks[3]?.id ?? '';

const motionClip: MotionClip = {
  id: 'clip_m1',
  trackId: overlayTrack,
  kind: 'motion',
  start: 10,
  in: 5,
  length: 60,
  designDurationInFrames: 90,
  component: { type: 'builtin', id: 'title' },
  props: materializeProps(BUILTIN_CATALOG.title.fields),
  values: {},
  keys: {},
};

const laterClip: MotionClip = {
  ...motionClip,
  id: 'clip_m2',
  start: 160,
  in: 0,
  length: 30,
  designDurationInFrames: 30,
};

const fixture = {
  ...baseProject,
  clips: {
    [motionClip.id]: motionClip,
    [laterClip.id]: laterClip,
  },
};

afterEach(() => {
  cleanup();
  playhead.set(0);
  dispatch.mockClear();
});

it('dispatches trim in and trim out commands strictly inside clip bounds', () => {
  playhead.set(0);
  render(<ClipTimingBar project={fixture} clip={motionClip} />);
  const trimIn = screen.getByRole('button', { name: 'Trim in to playhead' }) as HTMLButtonElement;
  const trimOut = screen.getByRole('button', { name: 'Trim out to playhead' }) as HTMLButtonElement;
  expect(trimIn.disabled).toBe(true);
  expect(trimOut.disabled).toBe(true);

  act(() => playhead.set(30));
  expect(trimIn.disabled).toBe(false);
  expect(trimOut.disabled).toBe(false);

  fireEvent.click(trimIn);
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'clip.trim', id: motionClip.id, start: 30, length: 40 }],
    'Trim in to playhead',
  );

  fireEvent.click(trimOut);
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'clip.trim', id: motionClip.id, start: 10, length: 20 }],
    'Trim out to playhead',
  );
});

it('dispatches extend to next clip with retime before trim when needed', () => {
  render(<ClipTimingBar project={fixture} clip={motionClip} />);
  fireEvent.click(screen.getByRole('button', { name: 'Extend to next clip' }));
  // clip_m1 ends at 70, clip_m2 starts at 160 => length 150, in 5 => designDurationInFrames 155
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.retime', id: motionClip.id, designDurationInFrames: 155 },
      { op: 'clip.trim', id: motionClip.id, start: 10, length: 150 },
    ],
    'Extend to next clip',
  );
});

it('dispatches Loop ×2 and disables Loop ×3 when only one copy fits before the next clip', () => {
  render(<ClipTimingBar project={fixture} clip={motionClip} />);
  const loop2 = screen.getByRole('button', { name: 'Loop ×2' }) as HTMLButtonElement;
  const loop3 = screen.getByRole('button', { name: 'Loop ×3' }) as HTMLButtonElement;
  // clip_m1 ends at 70, length 60: 1 copy [70, 130) fits before 160; 2nd copy [130, 190) does not.
  expect(loop2.disabled).toBe(false);
  expect(loop3.disabled).toBe(true);

  fireEvent.click(loop2);
  expect(dispatch).toHaveBeenCalledOnce();
  const call = dispatch.mock.calls[0];
  expect(call).toBeDefined();
  const [commands, label] = call ?? [[], ''];
  expect(label).toBe('Loop ×2');
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({
    op: 'clip.add',
    clip: {
      start: 70,
      length: 60,
      in: 5,
      designDurationInFrames: 90,
      trackId: overlayTrack,
    },
  });
});

it('shows duration presets for motion clips only and dispatches ordered fit commands', () => {
  const { rerender } = render(<ClipTimingBar project={fixture} clip={motionClip} />);
  expect(screen.getByRole('button', { name: 'Set duration to 2s' }).getAttribute('aria-pressed')).toBe(
    'true',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Set duration to 5s' }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      { op: 'clip.retime', id: motionClip.id, designDurationInFrames: 155 },
      { op: 'clip.trim', id: motionClip.id, start: 10, length: 150 },
    ],
    'Fit duration 5s',
  );

  const captionClip: CaptionClip = {
    id: 'clip_cap',
    trackId: captionTrack,
    kind: 'caption',
    start: 0,
    in: 0,
    length: 30,
    text: 'Caption',
    values: {},
    keys: {},
  };
  rerender(
    <ClipTimingBar
      project={{ ...baseProject, clips: { [captionClip.id]: captionClip } }}
      clip={captionClip}
    />,
  );
  expect(screen.queryByRole('group', { name: 'Duration presets' })).toBeNull();
  expect((screen.getByRole('button', { name: 'Extend to next clip' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

it('dispatches Loop ×3 with two back-to-back copies when space allows', () => {
  const spacious = { ...baseProject, clips: { [motionClip.id]: motionClip } };
  render(<ClipTimingBar project={spacious} clip={motionClip} />);
  fireEvent.click(screen.getByRole('button', { name: 'Loop ×3' }));
  const call = dispatch.mock.calls[0];
  expect(call).toBeDefined();
  const [commands, label] = call ?? [[], ''];
  expect(label).toBe('Loop ×3');
  expect(commands).toHaveLength(2);
  const [first, second] = commands;
  expect(first?.op === 'clip.add' && first.clip.start).toBe(70);
  expect(second?.op === 'clip.add' && second.clip.start).toBe(130);
  expect(first?.op === 'clip.add' && second?.op === 'clip.add' && first.clip.id !== second.clip.id).toBe(
    true,
  );
});
