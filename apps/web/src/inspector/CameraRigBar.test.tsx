import {
  BUILTIN_CATALOG,
  type Command,
  CommandSchema,
  commit,
  createProject,
  initialState,
  type MediaClip,
  type MotionClip,
  materializeProps,
  newId,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CameraRigBar } from './CameraRigBar';

const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn<(_commands: Command[], _label?: string) => Promise<{ ok: boolean }>>(async () => ({
    ok: true,
  })),
}));
const project = createProject({ name: 'Rig UI', preset: '16:9' });
const visualClip: MotionClip = {
  id: 'clip_hero',
  trackId: project.tracks[1]?.id ?? '',
  kind: 'motion',
  start: 15,
  in: 0,
  length: 75,
  designDurationInFrames: 75,
  component: { type: 'builtin', id: 'title' },
  props: materializeProps(BUILTIN_CATALOG.title.fields),
  values: {},
  keys: {},
};
const audioClip: MediaClip = {
  id: 'clip_music',
  trackId: project.tracks[2]?.id ?? '',
  kind: 'audio',
  assetId: 'ast_music',
  start: 0,
  in: 0,
  length: 90,
  values: {},
  keys: {},
};
const fixture = { ...project, clips: { [visualClip.id]: visualClip } };
const current = vi.fn(() => fixture);

vi.mock('../state/store', () => {
  const state = () => ({ project: current(), dispatch });
  return {
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

afterEach(() => {
  cleanup();
  current.mockReturnValue(fixture);
  dispatch.mockClear();
});

it('renders nothing for audio clips', () => {
  const { container } = render(<CameraRigBar clip={audioClip} />);
  expect(container.firstChild).toBeNull();
});

it.each([
  ['Focus Zoom', 'easeInOut'],
  ['Ken Burns', 'easeInOut'],
  ['Punch In', 'backOut'],
  ['Subtle Drift', 'easeInOut'],
] as const)('dispatches a valid top-layer camera rig batch on %s click', (label, expectedEase) => {
  render(<CameraRigBar clip={visualClip} />);
  fireEvent.click(screen.getByRole('button', { name: label }));

  expect(dispatch).toHaveBeenCalledTimes(1);
  const call = dispatch.mock.calls[0];
  expect(call).toBeDefined();
  if (!call) return;
  const [commands, summary] = call;
  expect(typeof summary).toBe('string');
  for (const cmd of commands) {
    expect(CommandSchema.safeParse(cmd).success).toBe(true);
  }
  const hasEase = commands.some((c) => c.op === 'key.set' && c.key.ease === expectedEase);
  expect(hasEase).toBe(true);

  const committed = commit(
    initialState(fixture),
    {
      projectId: fixture.id,
      expectedRevision: fixture.revision,
      requestId: newId('req'),
      label: summary,
      commands,
    },
    { kind: 'user' },
  );
  if (!committed.ok) throw new Error(JSON.stringify(committed.error));
  expect(committed.ok).toBe(true);

  const topTrack = committed.value.state.project.tracks.at(-1);
  expect(topTrack?.kind).toBe('overlay');
  const added = Object.values(committed.value.state.project.clips).find((c) => c.trackId === topTrack?.id);
  expect(added?.start).toBe(visualClip.start);
  expect(added?.length).toBe(visualClip.length);
  expect(added?.kind).toBe('motion');
  if (added?.kind === 'motion') {
    expect(added.component).toEqual({ type: 'template', id: 'camera' });
  }
});
