import {
  BUILTIN_CATALOG,
  createProject,
  type MediaClip,
  type MotionClip,
  materializeProps,
  type Project,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BeatSyncPanel } from './BeatSyncPanel';

const { dispatch, audioSyncPlan } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: unknown[], _label?: string) => ({ ok: true })),
  audioSyncPlan: vi.fn(),
}));

vi.mock('../api/client', () => ({ audioSyncPlan }));

let currentProject: Project;
vi.mock('../state/store', () => {
  const state = () => ({ project: currentProject, dispatch });
  return {
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

function baseClip(trackId: string): MotionClip {
  return {
    id: 'clip_visual',
    trackId,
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
}

afterEach(() => {
  cleanup();
  dispatch.mockClear();
  audioSyncPlan.mockReset();
});

it('hides when the project has neither audio clips nor beat markers', () => {
  const project = createProject({ name: 'Empty', preset: '16:9' });
  const clip = baseClip(project.tracks[0]?.id ?? '');
  currentProject = { ...project, clips: { [clip.id]: clip } };

  const { container } = render(<BeatSyncPanel clip={clip} />);
  expect(container.firstChild).toBeNull();
});

it('applies beat pulse from existing beat markers in one undoable dispatch', async () => {
  const project = createProject({ name: 'WithMarkers', preset: '16:9' });
  const clip = baseClip(project.tracks[0]?.id ?? '');
  currentProject = {
    ...project,
    clips: { [clip.id]: clip },
    markers: {
      mrk_1: { id: 'mrk_1', at: 20, label: 'Bar 1' },
      mrk_2: { id: 'mrk_2', at: 50, label: 'Beat 2' },
      mrk_out: { id: 'mrk_out', at: 150, label: 'Beat 3' },
    },
  };

  render(<BeatSyncPanel clip={clip} />);
  expect(screen.getByText('Sync to Beat')).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Preset'), { target: { value: 'bounceY' } });
  fireEvent.change(screen.getByLabelText(/Intensity/), { target: { value: '0.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply Beat Pulse' }));

  await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
  const firstCall = dispatch.mock.calls[0];
  expect(firstCall).toBeDefined();
  const [commands, label] = firstCall as [Array<{ op: string; channel?: string }>, string?];
  expect(label).toBe('Apply beat pulse');
  expect(commands).toHaveLength(6);
  expect(commands.every((c) => c.op === 'key.set' && c.channel === 'y')).toBe(true);
  expect(audioSyncPlan).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('Applied 6 keyframes');
});

it('calls audioSyncPlan when an audio clip exists without beat markers', async () => {
  const project = createProject({ name: 'WithAudio', preset: '16:9' });
  const clip = baseClip(project.tracks[0]?.id ?? '');
  const audioClip: MediaClip = {
    id: 'clip_audio',
    trackId: project.tracks[2]?.id ?? '',
    kind: 'audio',
    assetId: 'ast_music',
    start: 0,
    in: 0,
    length: 120,
    values: {},
    keys: {},
  };
  currentProject = {
    ...project,
    clips: { [clip.id]: clip, [audioClip.id]: audioClip },
  };
  const planned = [
    { op: 'key.set', id: clip.id, channel: 'scale', key: { at: 10, value: 1.12, ease: 'easeOut' } },
  ];
  audioSyncPlan.mockResolvedValue({
    bpm: 120,
    beats: [20],
    beatSeconds: [0.66],
    commands: planned,
    summary: {
      mode: 'pulse',
      audioAssetId: audioClip.assetId,
      bpm: 120,
      beatCount: 1,
      commandCount: 1,
      clipCount: 1,
      exceedsBatchLimit: false,
      description: 'ok',
    },
  });

  render(<BeatSyncPanel clip={clip} />);
  fireEvent.click(screen.getByRole('button', { name: 'Apply Beat Pulse' }));

  await waitFor(() => expect(dispatch).toHaveBeenCalledWith(planned, 'Apply beat pulse'));
  expect(audioSyncPlan).toHaveBeenCalledWith(project.id, {
    audioAssetId: 'ast_music',
    clipIds: [clip.id],
    mode: 'pulse',
    preset: 'scalePop',
    intensity: 0.6,
  });
});

it('shows an error when the clip has no beats inside its range', async () => {
  const project = createProject({ name: 'NoBeats', preset: '16:9' });
  const clip = baseClip(project.tracks[0]?.id ?? '');
  currentProject = {
    ...project,
    clips: { [clip.id]: clip },
    markers: {
      mrk_outside: { id: 'mrk_outside', at: 200, label: 'Beat 1' },
    },
  };

  render(<BeatSyncPanel clip={clip} />);
  fireEvent.click(screen.getByRole('button', { name: 'Apply Beat Pulse' }));

  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('No beats found'));
  expect(dispatch).not.toHaveBeenCalled();
});
