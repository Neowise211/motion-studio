// @vitest-environment jsdom
import { commit, createProject, initialState, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorState } from '../state/store';
import { ProActions } from './ProActions';

const dispatch = vi.fn(async () => ({ ok: true }));
let mockProject: Project | null = null;
let mockSelection: string[] = [];

vi.mock('../state/store', async (importOriginal) => {
  const store = await importOriginal<typeof import('../state/store')>();
  const getState = () => ({
    ...store.useEditor.getInitialState(),
    project: mockProject,
    selection: mockSelection,
    dispatch,
  });
  return {
    ...store,
    useEditor: Object.assign((select: (state: EditorState) => unknown) => select(getState()), { getState }),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockProject = null;
  mockSelection = [];
});

function buildSampleProject(options?: { locked?: boolean; withMarker?: boolean; withGap?: boolean }) {
  const base = createProject({ name: 'Sample', preset: '16:9' });
  const vTrack = base.tracks.find((t) => t.kind === 'video')?.id ?? '';
  const startA = options?.withGap ? 15 : 0;
  const startB = options?.withGap ? 90 : 60;
  const cmds = [
    {
      op: 'clip.add' as const,
      clip: {
        id: 'clip_a',
        trackId: vTrack,
        kind: 'motion' as const,
        component: { type: 'builtin' as const, id: 'title' as const },
        props: { text: 'One' },
        start: startA,
        length: 60,
        in: 0,
        designDurationInFrames: 90,
        values: {},
        keys: {},
      },
    },
    {
      op: 'clip.add' as const,
      clip: {
        id: 'clip_b',
        trackId: vTrack,
        kind: 'motion' as const,
        component: { type: 'builtin' as const, id: 'title' as const },
        props: { text: 'Two' },
        start: startB,
        length: 30,
        in: 0,
        designDurationInFrames: 60,
        values: {},
        keys: {},
      },
    },
    ...(options?.withMarker
      ? [{ op: 'marker.set' as const, id: 'mrk_1', at: startA + 30, label: 'Beat 1' }]
      : []),
    ...(options?.locked ? [{ op: 'track.update' as const, id: vTrack, locked: true }] : []),
  ];
  const res = commit(
    initialState(base),
    {
      projectId: base.id,
      expectedRevision: 0,
      requestId: 'req_init',
      commands: cmds,
    },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(res.error.message);
  return { project: res.value.state.project, vTrack };
}

it('renders nothing when no project is open', () => {
  const { container } = render(<ProActions />);
  expect(container.firstChild).toBeNull();
});

it('disables all buttons when nothing is selected', () => {
  mockProject = buildSampleProject().project;
  mockSelection = [];
  render(<ProActions />);
  for (const name of ['Duplicate', 'Ripple Delete', 'Split at Markers', 'Close Track Gaps']) {
    expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
  }
});

it('dispatches Duplicate, Ripple Delete, Split at Markers, and Close Track Gaps', () => {
  const { project, vTrack } = buildSampleProject({ withMarker: true, withGap: true });
  mockProject = project;
  mockSelection = ['clip_a'];
  render(<ProActions />);

  fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [expect.objectContaining({ op: 'clip.add', clip: expect.objectContaining({ start: 120, length: 60 }) })],
    'Duplicate clip',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Ripple Delete' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'clip.remove', id: 'clip_a' },
      { op: 'clip.move', id: 'clip_b', trackId: vTrack, start: 30 },
    ],
    'Ripple delete clip',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Split at Markers' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [expect.objectContaining({ op: 'clip.split', id: 'clip_a', at: 45 })],
    'Split clip at markers',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Close Track Gaps' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'clips.concat', trackId: vTrack, start: 0, ids: ['clip_a', 'clip_b'] }],
    'Close track gaps',
  );
});

it('disables Split at Markers and Close Track Gaps when not applicable', () => {
  mockProject = buildSampleProject({ withMarker: false, withGap: false }).project;
  mockSelection = ['clip_a'];
  render(<ProActions />);
  expect((screen.getByRole('button', { name: 'Duplicate' }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', { name: 'Ripple Delete' }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', { name: 'Split at Markers' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Close Track Gaps' }) as HTMLButtonElement).disabled).toBe(true);
});

it('disables all buttons on a locked track', () => {
  mockProject = buildSampleProject({ locked: true, withMarker: true, withGap: true }).project;
  mockSelection = ['clip_a'];
  render(<ProActions />);
  for (const name of ['Duplicate', 'Ripple Delete', 'Split at Markers', 'Close Track Gaps']) {
    expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
  }
});
