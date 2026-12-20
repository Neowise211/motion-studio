import { type Command, createProject, type Project, simulate } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Library } from './Library';

const { dispatch, select, subscribe } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: Command[], _label: string) => ({ ok: true })),
  select: vi.fn(),
  subscribe: vi.fn((_listener: () => void) => vi.fn()),
}));
vi.mock('../state/store', () => {
  const state = () => ({ project: current(), dispatch, select });
  return {
    playhead: { frame: 37 },
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
      subscribe,
    }),
  };
});
const project = createProject({ name: 'Library', preset: '16:9' });
const current = vi.fn<() => Project>(() => project);
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  current.mockReturnValue(project);
});
it('adds the catalog duration at the playhead and selects the confirmed clip', async () => {
  render(<Library />);
  fireEvent.click(screen.getByRole('button', { name: /Lower third/ }));
  expect(dispatch).toHaveBeenCalledWith(
    [
      {
        op: 'clip.add',
        clip: expect.objectContaining({
          kind: 'motion',
          id: expect.stringMatching(/^clip_/),
          component: { type: 'builtin', id: 'lowerThird' },
          props: {},
          trackId: project.tracks[1]?.id,
          start: 37,
          length: 120,
          designDurationInFrames: 120,
        }),
      },
    ],
    'Add clip',
  );
  await waitFor(() => expect(select).toHaveBeenCalledOnce());
});
it('uploads raw bytes and waits for the registered asset before placing it', async () => {
  const file = new File(['data'], 'a & b.png', { type: 'image/png' });
  const asset = {
    id: 'ast_image',
    name: file.name,
    kind: 'image' as const,
    length: null,
    mime: file.type,
    sha256: 'a'.repeat(64),
  };
  const upload = vi.fn(async () => Response.json({ asset, revision: 1 }));
  vi.stubGlobal('fetch', upload);
  const { container } = render(<Library />);
  fireEvent.change(container.querySelector('input') as HTMLInputElement, { target: { files: [file] } });
  await waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
  expect(upload).toHaveBeenCalledWith(
    `/api/projects/${project.id}/assets?name=a%20%26%20b.png`,
    expect.objectContaining({ body: file, method: 'POST' }),
  );
  expect(dispatch).not.toHaveBeenCalled();
  current.mockReturnValue({ ...project, revision: 1, assets: { [asset.id]: asset } });
  subscribe.mock.calls[0]?.[0]();
  await waitFor(() =>
    expect(dispatch).toHaveBeenCalledWith(
      [
        {
          op: 'clip.add',
          clip: expect.objectContaining({
            assetId: asset.id,
            start: 37,
            trackId: project.tracks[0]?.id,
            length: 150,
          }),
        },
      ],
      'Add clip',
    ),
  );
});

it('only adds on an accepted drop, once at the playhead', () => {
  render(
    <>
      <Library />
      <section className="app-timeline">Timeline</section>
    </>,
  );
  const button = screen.getByRole('button', { name: /Title/ });
  const dataTransfer = { setData: vi.fn(), types: ['application/x-motion-template'] };
  fireEvent.dragStart(button, { dataTransfer });
  fireEvent.dragEnd(button, { dataTransfer });
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.dragStart(button, { dataTransfer });
  fireEvent.drop(screen.getByText('Timeline'), { dataTransfer });
  fireEvent.dragEnd(button, { dataTransfer });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenCalledWith(
    [
      {
        op: 'clip.add',
        clip: expect.objectContaining({ start: 37, component: { type: 'builtin', id: 'title' } }),
      },
    ],
    'Add clip',
  );
});

function apply(base: Project, commands: Command[]) {
  const result = simulate(base, commands);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

function addTitle(base: Project) {
  current.mockReturnValue(base);
  render(<Library />);
  fireEvent.click(screen.getByRole('button', { name: /Title/ }));
  expect(dispatch).toHaveBeenCalledOnce();
  const commands = dispatch.mock.calls[0]?.[0] ?? [];
  const next = apply(base, commands);
  return Object.values(next.clips).find((c) => !base.clips[c.id]);
}

const overlay = project.tracks.find((t) => t.kind === 'overlay');
if (!overlay) throw new Error('Missing overlay');
const occupied = apply(
  project,
  [180, 0, 65].map((start) => ({
    op: 'clip.add',
    clip: {
      id: `clip_${start}`,
      kind: 'motion',
      component: { type: 'builtin', id: 'title' },
      designDurationInFrames: 90,
      props: {},
      trackId: overlay.id,
      start,
      length: start === 65 ? 25 : 50,
      in: 0,
      keys: {},
      values: {},
    },
  })),
);

it('skips short gaps and fits exactly between two clips in timeline order', () => {
  expect(addTitle(occupied)).toMatchObject({ trackId: overlay.id, start: 90, length: 90 });
});

it('uses another free overlay at the playhead before advancing', () => {
  const base = apply(occupied, [{ op: 'track.add', id: 'trk_extra', kind: 'overlay', name: 'Extra' }]);
  expect(addTitle(base)).toMatchObject({ trackId: 'trk_extra', start: 37 });
});

it('creates an overlay in the same batch when the only overlay is locked', () => {
  const base = apply(occupied, [{ op: 'track.update', id: overlay.id, locked: true }]);
  const added = addTitle(base);
  expect(added?.start).toBe(37);
  expect(dispatch.mock.calls[0]?.[0][0]).toMatchObject({
    op: 'track.add',
    kind: 'overlay',
    id: added?.trackId,
  });
});

it('searches names and descriptions across categories without losing collapsed preferences', () => {
  const { unmount } = render(<Library />);
  fireEvent.click(screen.getByRole('button', { name: /^Text$/ }));
  unmount();
  render(<Library />);
  const search = screen.getByRole('searchbox', { name: 'Search templates' });
  const filter = (value: string) => fireEvent.change(search, { target: { value } });
  expect(screen.queryByText('Type Text')).toBeNull();
  filter('  HIGHLIGHTS ');
  expect(screen.getByText('Type Text')).toBeTruthy();
  expect(screen.queryByText('Title')).toBeNull();
  filter('lower third');
  expect(screen.getByText('Lower third')).toBeTruthy();
  expect(screen.queryByText('Type Text')).toBeNull();
  filter('nonexistent template');
  expect(screen.getByRole('status').textContent).toContain('No matching');
  filter('');
  expect(screen.queryByText('Type Text')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Text$/ }));
  expect(screen.getByText('Type Text')).toBeTruthy();
});
