// @vitest-environment jsdom
import { CommandSchema, createProject, PresetSchema, type Project, simulate } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import launch from '../../../../samples/launch.json';
import type { EditorState } from '../state/store';
import { StoryboardView } from './StoryboardView';

const dispatch = vi.fn(async () => ({ ok: true }));
const select = vi.fn();
const framePreviewMock = vi.fn<(id: string, body: { frame: number; scale?: number }) => Promise<Blob>>();

let activeProject: Project | null = null;
let activeSelection: string[] = [];

function buildLaunch(): Project {
  const base = createProject({ name: launch.name, preset: PresetSchema.parse(launch.preset) });
  const result = simulate(base, CommandSchema.array().parse(launch.commands));
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

vi.mock('../api/client', () => ({
  framePreview: (id: string, body: { frame: number; scale?: number }) => framePreviewMock(id, body),
}));

vi.mock('../state/store', async (importOriginal) => {
  const store = await importOriginal<typeof import('../state/store')>();
  const getState = () => ({
    ...store.useEditor.getInitialState(),
    project: activeProject,
    selection: activeSelection,
    dispatch,
    select,
  });
  return {
    ...store,
    useEditor: Object.assign((selector: (state: EditorState) => unknown) => selector(getState()), {
      getState,
    }),
  };
});

beforeEach(() => {
  activeProject = buildLaunch();
  activeSelection = [];
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: vi.fn(() => 'blob:mock-frame'),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('renders empty state when no project is open', () => {
  activeProject = null;
  render(<StoryboardView />);
  expect(screen.getByText(/Open a project to view its storyboard/i)).toBeTruthy();
});

it('renders scene cards and pacing summary for the launch sample', () => {
  render(<StoryboardView />);
  const cards = screen.getAllByTestId('storyboard-card');
  expect(cards).toHaveLength(3);
  expect(screen.getByTestId('storyboard-summary').textContent).toContain('3 scenes');
  expect(screen.getByTestId('storyboard-summary').textContent).toContain('8.5s total');
  expect(screen.getByTestId('storyboard-summary').textContent).toContain('avg 2.8s');
  expect(screen.getByText('#01')).toBeTruthy();
  expect(screen.getByText('First light')).toBeTruthy();
  expect(screen.getByText('Call to action')).toBeTruthy();
});

it('seeks playhead and selects the primary clip when a scene card is clicked', async () => {
  const { playhead } = await import('../state/store');
  const seekSpy = vi.spyOn(playhead, 'seek');

  render(<StoryboardView />);
  fireEvent.click(screen.getByLabelText(/Jump to scene #02 Aurora/i));

  expect(seekSpy).toHaveBeenCalledWith(127);
  expect(select).toHaveBeenCalledWith(['clip_launch2']);
});

it('dispatches clips.concat when moving a scene left or right', () => {
  render(<StoryboardView />);

  const moveLeftFirst = screen.getByLabelText('Move scene #01 left') as HTMLButtonElement;
  expect(moveLeftFirst.disabled).toBe(true);

  fireEvent.click(screen.getByLabelText('Move scene #01 right'));
  expect(dispatch).toHaveBeenCalledWith(
    [
      {
        op: 'clips.concat',
        ids: ['clip_launch2', 'clip_launch1', 'clip_launch3'],
        trackId: 'trk_motion',
        start: 0,
      },
    ],
    'Reorder scenes',
  );
});

it('caps concurrent thumbnail preview requests at 2', async () => {
  let active = 0;
  let maxActive = 0;
  const resolvers: Array<() => void> = [];

  framePreviewMock.mockImplementation(() => {
    active++;
    maxActive = Math.max(maxActive, active);
    return new Promise<Blob>((resolve) => {
      resolvers.push(() => {
        active--;
        resolve(new Blob(['png'], { type: 'image/png' }));
      });
    });
  });

  render(<StoryboardView />);
  fireEvent.click(screen.getByRole('button', { name: 'Load thumbnails' }));

  await waitFor(() => {
    expect(framePreviewMock).toHaveBeenCalledTimes(2);
  });
  expect(maxActive).toBe(2);

  // Resolve the first request and confirm the 3rd starts.
  resolvers.shift()?.();
  await waitFor(() => {
    expect(framePreviewMock).toHaveBeenCalledTimes(3);
  });
  expect(maxActive).toBe(2);

  // Resolve remaining requests and verify all thumbnails render.
  for (const done of resolvers) done();
  await waitFor(() => {
    expect(screen.getAllByRole('img')).toHaveLength(3);
  });
});

it('shows a long static warning badge when a scene exceeds 5s without motion', () => {
  const base = createProject({ name: 'Slow', preset: '16:9' });
  const track = base.tracks[0];
  if (!track) throw new Error('Missing video track');
  const result = simulate(base, [
    {
      op: 'clip.add',
      clip: {
        id: 'clip_slow',
        kind: 'motion',
        trackId: track.id,
        start: 0,
        length: 180,
        in: 0,
        values: {},
        keys: {},
        component: { type: 'builtin', id: 'title' },
        props: { text: 'Hold still' },
        designDurationInFrames: 180,
      },
    },
  ]);
  if (!result.ok) throw new Error(result.error.message);
  activeProject = result.value.project;

  render(<StoryboardView />);
  expect(screen.getByTestId('storyboard-summary').textContent).toContain('1 shot > 5s static');
  expect(screen.getByText('>5s static')).toBeTruthy();
});
