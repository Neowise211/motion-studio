import { createProject, newId, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HistoryDrawer, type SnapshotSummary } from './HistoryDrawer';

const { undo, redo } = vi.hoisted(() => ({
  undo: vi.fn(async () => {}),
  redo: vi.fn(async () => {}),
}));

let mockState: {
  project: Project | null;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
};

vi.mock('../state/store', () => ({
  useEditor: (selector: (state: typeof mockState) => unknown) => selector(mockState),
}));

function buildProjectWithClips(): Project {
  const base = createProject({ name: 'Launch Video', preset: '16:9' });
  const clipA = newId('clip');
  const clipB = newId('clip');
  const trackId = base.tracks[1]?.id ?? '';
  return {
    ...base,
    revision: 4,
    tracks: [
      ...base.tracks,
      { id: newId('trk'), kind: 'overlay', name: 'FX', locked: false, muted: false, hidden: false },
    ],
    clips: {
      [clipA]: {
        id: clipA,
        kind: 'motion',
        trackId,
        start: 0,
        length: 90,
        designDurationInFrames: 90,
        in: 0,
        values: {},
        keys: {},
        component: { type: 'builtin', id: 'title' },
        props: {},
      },
      [clipB]: {
        id: clipB,
        kind: 'motion',
        trackId,
        start: 90,
        length: 60,
        designDurationInFrames: 60,
        in: 0,
        values: {},
        keys: {},
        component: { type: 'builtin', id: 'endCard' },
        props: {},
      },
    },
  };
}

let project: Project;
let existing: SnapshotSummary;

beforeEach(() => {
  project = buildProjectWithClips();
  existing = {
    id: 'snp_initial-001',
    name: 'Rough Cut',
    revision: 1,
    createdAt: '2026-12-20T12:00:00.000Z',
    clipCount: 0,
    trackCount: 4,
    durationFrames: 60,
  };
  mockState = {
    project,
    canUndo: true,
    canRedo: false,
    undo,
    redo,
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('disables the Snapshots trigger when no project is loaded', () => {
  mockState = { ...mockState, project: null };
  render(<HistoryDrawer />);
  expect((screen.getByRole('button', { name: 'Snapshots' }) as HTMLButtonElement).disabled).toBe(true);
});

it('opens the drawer, shows current revision and undo/redo buttons, and renders snapshot diffs', async () => {
  const fetchMock = vi.fn(async () => Response.json({ snapshots: [existing] }));
  vi.stubGlobal('fetch', fetchMock);

  render(<HistoryDrawer />);
  fireEvent.click(screen.getByRole('button', { name: 'Snapshots' }));

  expect(await screen.findByRole('dialog', { name: 'History & Snapshots' })).toBeTruthy();
  expect(screen.getByTestId('current-revision-badge').textContent).toBe('r4');

  const undoBtn = screen.getByRole('button', { name: /Undo/ }) as HTMLButtonElement;
  const redoBtn = screen.getByRole('button', { name: /Redo/ }) as HTMLButtonElement;
  expect(undoBtn.disabled).toBe(false);
  expect(redoBtn.disabled).toBe(true);
  fireEvent.click(undoBtn);
  expect(undo).toHaveBeenCalledOnce();

  await waitFor(() => expect(screen.getByText('Rough Cut')).toBeTruthy());
  expect(screen.getByText('r1')).toBeTruthy();
  expect(screen.getByText('+2 clips')).toBeTruthy();
  expect(screen.getByText('+1 track')).toBeTruthy();
  expect(screen.getByText('+90f')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${encodeURIComponent(project.id)}/snapshots`);
});

it('saves a named snapshot, inspects its detailed diff, and deletes it', async () => {
  const saved: SnapshotSummary = {
    id: 'snp_polish-002',
    name: 'After Polish Pass 1',
    revision: 4,
    createdAt: '2026-12-21T01:00:00.000Z',
    clipCount: 2,
    trackCount: 5,
    durationFrames: 150,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url.endsWith('/snapshots')) {
      return Response.json({ snapshots: [] });
    }
    if (method === 'POST' && url.endsWith('/snapshots')) {
      expect(JSON.parse(String(init?.body))).toEqual({ name: 'After Polish Pass 1' });
      return Response.json({ snapshot: saved }, { status: 201 });
    }
    if (method === 'GET' && url.endsWith(`/snapshots/${saved.id}`)) {
      return Response.json({
        snapshot: { ...saved, project },
        diff: {
          addedClips: 1,
          removedClips: 0,
          addedTracks: 0,
          removedTracks: 0,
          clipDelta: 1,
          trackDelta: 0,
          durationDeltaFrames: 30,
          currentDurationFrames: 150,
          snapshotDurationFrames: 120,
          revisionDelta: 0,
        },
      });
    }
    if (method === 'DELETE' && url.endsWith(`/snapshots/${saved.id}`)) {
      return Response.json({ ok: true, id: saved.id });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<HistoryDrawer />);
  fireEvent.click(screen.getByRole('button', { name: 'Snapshots' }));

  expect(await screen.findByText(/No snapshots saved yet/)).toBeTruthy();

  const input = screen.getByLabelText('Snapshot name');
  fireEvent.change(input, { target: { value: '  After Polish Pass 1  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Snapshot' }));

  expect(await screen.findByText('After Polish Pass 1')).toBeTruthy();
  expect(screen.getByText('Matches current')).toBeTruthy();
  expect((input as HTMLInputElement).value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));
  const detail = await screen.findByTestId('snapshot-detail');
  expect(detail.textContent).toContain('+1 clips added');
  expect(detail.textContent).toContain('120f → 150f');

  fireEvent.click(screen.getByRole('button', { name: 'Hide diff' }));
  expect(screen.queryByTestId('snapshot-detail')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('After Polish Pass 1')).toBeNull());
});

it('shows API errors and closes via Escape, backdrop click, or close button', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ error: { code: 'INVALID_INPUT', message: 'Snapshots unavailable.' } }, { status: 500 }),
    ),
  );

  render(<HistoryDrawer />);
  fireEvent.click(screen.getByRole('button', { name: 'Snapshots' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Snapshots unavailable.');

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Snapshots' }));
  fireEvent.click(screen.getByTestId('snapshots-backdrop'));
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Snapshots' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close snapshots drawer' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
