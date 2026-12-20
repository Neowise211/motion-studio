// @vitest-environment jsdom
import { createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorState } from '../state/store';
import { TrackOpsBar } from './TrackOpsBar';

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
  mockProject = null;
  mockSelection = [];
  vi.clearAllMocks();
});

function setupProject() {
  const project = createProject({ name: 'Track Ops', preset: '16:9' });
  const [video, overlay, audio, caption] = project.tracks.map((t) => t.id) as [
    string,
    string,
    string,
    string,
  ];
  project.clips.clip_ov = {
    id: 'clip_ov',
    trackId: overlay,
    kind: 'motion',
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: { text: 'Hi' },
    designDurationInFrames: 60,
  };
  project.clips.clip_au = {
    id: 'clip_au',
    trackId: audio,
    kind: 'audio',
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    assetId: 'ast_audio',
  };
  return { project, video, overlay, audio, caption };
}

it('disables all buttons when no clip is selected', () => {
  const { project } = setupProject();
  mockProject = project;
  mockSelection = [];
  render(<TrackOpsBar />);
  for (const name of ['Duplicate Track', 'Solo Visible', 'Isolate Lock', 'Bring to Top', 'Send to Bottom']) {
    expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
  }
});

it('dispatches duplicate, solo visible, isolate lock, top, and bottom commands for the selected clip track', () => {
  const { project, video, overlay, audio, caption } = setupProject();
  mockProject = project;
  mockSelection = ['clip_ov'];
  render(<TrackOpsBar />);

  fireEvent.click(screen.getByRole('button', { name: 'Duplicate Track' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      expect.objectContaining({ op: 'track.add', kind: 'overlay', name: 'Overlay Copy', index: 2 }),
      expect.objectContaining({ op: 'clip.add', clip: expect.objectContaining({ start: 0, length: 60 }) }),
    ],
    'Duplicate track',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Solo Visible' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'track.update', id: video, hidden: true },
      { op: 'track.update', id: caption, hidden: true },
    ],
    'Solo track visibility',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Isolate Lock' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'track.update', id: video, locked: true },
      { op: 'track.update', id: audio, locked: true },
      { op: 'track.update', id: caption, locked: true },
    ],
    'Isolate track lock',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Bring to Top' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'track.move', id: overlay, index: 3 }],
    'Bring track to top',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Send to Bottom' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [{ op: 'track.move', id: overlay, index: 0 }],
    'Send track to bottom',
  );
});

it('disables Solo Visible for audio tracks and marks isolated states as pressed', () => {
  const { project, video, overlay, audio, caption } = setupProject();
  mockProject = project;
  mockSelection = ['clip_au'];
  render(<TrackOpsBar />);
  expect((screen.getByRole('button', { name: 'Solo Visible' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Isolate Lock' }) as HTMLButtonElement).disabled).toBe(false);

  cleanup();
  mockSelection = ['clip_ov'];
  for (const t of project.tracks) {
    if (t.id === video || t.id === caption) t.hidden = true;
    if (t.id !== overlay) t.locked = true;
  }
  render(<TrackOpsBar />);
  expect(screen.getByRole('button', { name: 'Solo Visible' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Isolate Lock' }).getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: 'Solo Visible' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'track.update', id: video, hidden: false },
      { op: 'track.update', id: caption, hidden: false },
    ],
    'Show all tracks',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Isolate Lock' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'track.update', id: video, locked: false },
      { op: 'track.update', id: audio, locked: false },
      { op: 'track.update', id: caption, locked: false },
    ],
    'Unlock all tracks',
  );
});
