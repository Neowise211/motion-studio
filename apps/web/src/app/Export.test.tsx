import { createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Export } from './Export';

const { exportVideo, clearExports, listExportsMock, playheadMock } = vi.hoisted(() => ({
  exportVideo: vi.fn(async () => ({ ok: true })),
  clearExports: vi.fn(),
  listExportsMock: vi.fn(async () => ({
    exports: [
      {
        filename: 'job_abc.webm',
        format: 'webm' as const,
        quality: 'high' as const,
        sizeBytes: 2 * 1024 * 1024,
        revision: 3,
        createdAt: '2026-12-20T12:00:00.000Z',
        fromFrame: 10,
        toFrame: 59,
      },
      {
        filename: 'job_gif.gif',
        format: 'gif' as const,
        sizeBytes: 512 * 1024,
        revision: 2,
        createdAt: '2026-12-19T12:00:00.000Z',
      },
    ],
  })),
  playheadMock: { frame: 15 },
}));

let mockProject: Project;
let mockJob: unknown = null;

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    listExports: listExportsMock,
  };
});

vi.mock('../state/store', () => {
  const state = () => ({
    project: mockProject,
    previewProposal: null,
  });
  return {
    playhead: playheadMock,
    editor: {
      exportVideo,
      exports: {
        useJob: (selector: (s: { job: unknown }) => unknown) => selector({ job: mockJob }),
        clear: clearExports,
      },
    },
    useEditor: (selector: (s: ReturnType<typeof state>) => unknown) => selector(state()),
  };
});

beforeEach(() => {
  const base = createProject({ name: 'Demo', preset: '16:9' });
  const track = base.tracks.find((t) => t.kind === 'overlay');
  if (!track) throw new Error('Expected overlay track');
  mockProject = {
    ...base,
    revision: 4,
    clips: {
      clip_demo: {
        id: 'clip_demo',
        kind: 'motion',
        trackId: track.id,
        start: 0,
        length: 120,
        in: 0,
        values: {},
        keys: {},
        component: { type: 'builtin', id: 'title' },
        props: { text: 'Demo' },
        designDurationInFrames: 120,
      },
    },
  };
  mockJob = null;
  playheadMock.frame = 15;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('keeps 1-click export working with default mp4 standard options', () => {
  render(<Export />);
  fireEvent.click(screen.getByRole('button', { name: /^Export$/ }));
  expect(exportVideo).toHaveBeenCalledWith({ format: 'mp4', quality: 'standard' });
});

it('opens Export Studio popover, picks preset and custom range from playhead, and displays history', async () => {
  render(<Export />);
  fireEvent.click(screen.getByRole('button', { name: 'Export settings' }));

  expect(screen.getByRole('dialog', { name: 'Export Studio' })).toBeTruthy();
  await waitFor(() => expect(listExportsMock).toHaveBeenCalledWith(mockProject.id));

  // Recent exports render with format badges and file sizes.
  expect(await screen.findByText('job_abc.webm')).toBeTruthy();
  expect(screen.getByText('webm')).toBeTruthy();
  expect(screen.getByText('gif')).toBeTruthy();
  expect(screen.getByText(/2\.0 MB · Rev 3 · f10–59/)).toBeTruthy();
  expect(screen.getByText(/512\.0 KB · Rev 2/)).toBeTruthy();

  // Select WebM (VP9) and High quality.
  fireEvent.click(screen.getByRole('button', { name: 'WebM (VP9)' }));
  fireEvent.click(screen.getByRole('button', { name: 'High' }));

  // Switch to Custom Range and pin In/Out to playhead.
  fireEvent.click(screen.getByRole('button', { name: 'Custom Range' }));
  playheadMock.frame = 22;
  fireEvent.click(screen.getByRole('button', { name: 'Set In to Playhead' }));
  playheadMock.frame = 75;
  fireEvent.click(screen.getByRole('button', { name: 'Set Out to Playhead' }));

  fireEvent.click(screen.getByRole('button', { name: 'Export WEBM' }));
  expect(exportVideo).toHaveBeenCalledWith({
    format: 'webm',
    quality: 'high',
    fromFrame: 22,
    toFrame: 75,
  });
});

it('supports Animated GIF and Draft (Fast) preset selection', () => {
  render(<Export />);
  fireEvent.click(screen.getByRole('button', { name: 'Export settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Animated GIF' }));
  fireEvent.click(screen.getByRole('button', { name: 'Draft (Fast)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export GIF' }));
  expect(exportVideo).toHaveBeenCalledWith({ format: 'gif', quality: 'draft' });
});
