// @vitest-environment jsdom
import { createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarkerStudio } from './MarkerStudio';

const { dispatch, seek } = vi.hoisted(() => ({
  dispatch: vi.fn(async () => ({ ok: true })),
  seek: vi.fn(),
}));

vi.mock('../state/store', () => ({
  useEditor: { getState: () => ({ dispatch, project: undefined }) },
  playhead: { frame: 45, seek },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function sampleProject(): Project {
  const project = createProject({ name: 'Chapter Test', preset: '16:9' });
  const videoTrack = project.tracks[0];
  if (!videoTrack) throw new Error('missing video track');
  return {
    ...project,
    clips: {
      clip_1: {
        id: 'clip_1',
        kind: 'video',
        trackId: videoTrack.id,
        assetId: 'ast_1',
        start: 0,
        length: 120,
        in: 0,
        values: {},
        keys: {},
      },
      clip_2: {
        id: 'clip_2',
        kind: 'video',
        trackId: videoTrack.id,
        assetId: 'ast_2',
        start: 120,
        length: 90,
        in: 0,
        values: {},
        keys: {},
      },
    },
    assets: {
      ast_1: {
        id: 'ast_1',
        name: 'Opening.mp4',
        sha256: '0'.repeat(64),
        mime: 'video/mp4',
        kind: 'video',
        length: 120,
      },
      ast_2: {
        id: 'ast_2',
        name: 'Demo.mp4',
        sha256: '1'.repeat(64),
        mime: 'video/mp4',
        kind: 'video',
        length: 90,
      },
    },
    markers: {
      mrk_b: { id: 'mrk_b', at: 150, label: 'Demo Part' },
      mrk_a: { id: 'mrk_a', at: 30, label: 'Intro Hook' },
    },
  };
}

function expandStudio(project: Project) {
  render(<MarkerStudio project={project} />);
  fireEvent.click(screen.getByRole('button', { name: /Markers & Chapters/ }));
}

it('starts collapsed and displays sorted markers with click-to-seek, rename, and delete', () => {
  const project = sampleProject();
  render(<MarkerStudio project={project} />);
  expect(screen.queryByRole('button', { name: 'Add at Playhead' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /Markers & Chapters/ }));
  const rows = [...document.querySelectorAll<HTMLElement>('[data-marker-row]')].map(
    (el) => el.dataset.markerRow,
  );
  expect(rows).toEqual(['mrk_a', 'mrk_b']);

  fireEvent.click(screen.getByRole('button', { name: 'Seek to 00:05' }));
  expect(seek).toHaveBeenCalledWith(150);

  const renameInput = screen.getByLabelText('Rename marker at 00:01');
  fireEvent.change(renameInput, { target: { value: 'New Hook' } });
  fireEvent.blur(renameInput);
  expect(dispatch).toHaveBeenCalledWith(
    [{ op: 'marker.set', id: 'mrk_a', at: 30, label: 'New Hook' }],
    'Rename marker',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Delete marker Demo Part' }));
  expect(dispatch).toHaveBeenLastCalledWith([{ op: 'marker.remove', id: 'mrk_b' }], 'Remove marker');
});

it('dispatches add at playhead, auto-mark scenes, and clear all through commands', () => {
  expandStudio(sampleProject());

  fireEvent.click(screen.getByRole('button', { name: 'Add at Playhead' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [expect.objectContaining({ op: 'marker.set', at: 45, label: 'Marker 1' })],
    'Add marker',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Auto-Mark Scenes' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      expect.objectContaining({ op: 'marker.set', at: 0, label: 'Opening' }),
      expect.objectContaining({ op: 'marker.set', at: 120, label: 'Demo' }),
    ],
    'Auto-mark scenes',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      { op: 'marker.remove', id: 'mrk_a' },
      { op: 'marker.remove', id: 'mrk_b' },
    ],
    'Clear markers',
  );
});

it('copies YouTube chapters with preview text and imports pasted chapters', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  expandStudio(sampleProject());

  fireEvent.click(screen.getByRole('button', { name: 'Copy YouTube Chapters' }));
  const expected = '00:00 Intro\n00:01 Intro Hook\n00:05 Demo Part';
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(expected));
  expect(screen.getByTestId('chapter-preview').textContent).toBe(expected);

  fireEvent.click(screen.getByRole('button', { name: 'Import Chapters' }));
  fireEvent.change(screen.getByLabelText('Chapter list input'), {
    target: { value: '00:00 Start\n00:10 Feature' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Apply Import' }));
  expect(dispatch).toHaveBeenLastCalledWith(
    [
      expect.objectContaining({ op: 'marker.set', at: 0, label: 'Start' }),
      expect.objectContaining({ op: 'marker.set', at: 300, label: 'Feature' }),
    ],
    'Import chapters',
  );
});
