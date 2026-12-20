import {
  BRAND_THEME_IDS,
  BRAND_THEMES,
  BUILTIN_CATALOG,
  type Command,
  createProject,
  type MotionClip,
  materializeProps,
  type Project,
  simulate,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './CommandPalette';
import { filterPaletteItems } from './paletteActions';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(async (_commands: Command[], _label?: string) => ({ ok: true })),
  undo: vi.fn(async () => {}),
  redo: vi.fn(async () => {}),
  select: vi.fn(),
  exportVideo: vi.fn(async () => ({ ok: true })),
  seek: vi.fn(),
  toggle: vi.fn(),
  playhead: { frame: 45, playing: false },
  state: {
    project: null as Project | null,
    canUndo: true,
    canRedo: true,
    selection: [] as string[],
    previewProposal: null as null,
  },
}));

vi.mock('../state/store', () => {
  const getState = () => ({
    ...mocks.state,
    dispatch: mocks.dispatch,
    undo: mocks.undo,
    redo: mocks.redo,
    select: mocks.select,
  });
  return {
    playhead: {
      get frame() {
        return mocks.playhead.frame;
      },
      set frame(value: number) {
        mocks.playhead.frame = value;
      },
      get playing() {
        return mocks.playhead.playing;
      },
      set playing(value: boolean) {
        mocks.playhead.playing = value;
      },
      seek: (...args: [number]) => mocks.seek(...args),
      toggle: () => mocks.toggle(),
    },
    editor: {
      exportVideo: () => mocks.exportVideo(),
      exports: {
        useJob: {
          getState: () => ({ job: null }),
        },
      },
    },
    useEditor: Object.assign(
      (selector: (s: ReturnType<typeof getState>) => unknown) => selector(getState()),
      {
        getState,
      },
    ),
  };
});

function buildFixtureProject(): Project {
  const base = createProject({ name: 'Palette Demo', preset: '16:9' });
  const overlay = base.tracks.find((track) => track.kind === 'overlay');
  if (!overlay) throw new Error('Missing overlay track');

  const title: MotionClip = {
    id: 'clip_title',
    trackId: overlay.id,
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

  return {
    ...base,
    clips: { [title.id]: title },
    markers: {
      mrk_intro: { id: 'mrk_intro', at: 15, label: 'Intro beat' },
      mrk_outro: { id: 'mrk_outro', at: 75, label: 'Outro cue' },
    },
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.playhead.frame = 45;
  mocks.playhead.playing = false;
  mocks.state.project = null;
  mocks.state.selection = [];
  mocks.state.canUndo = true;
  mocks.state.canRedo = true;
});

describe('CommandPalette', () => {
  it('opens with Cmd/Ctrl+K and closes with Escape', () => {
    mocks.state.project = buildFixtureProject();
    render(<CommandPalette />);
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeTruthy();

    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeTruthy();
  });

  it('supports trigger button open, Arrow navigation and Enter execution for Undo', () => {
    mocks.state.project = buildFixtureProject();
    render(<CommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }));

    const input = screen.getByRole('combobox');
    expect(screen.getByRole('option', { name: /^Undo/ }).getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /^Redo/ }).getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mocks.redo).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists all 6 brand themes with color swatches and dispatches one undoable batch', () => {
    const project = buildFixtureProject();
    mocks.state.project = project;
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    for (const id of BRAND_THEME_IDS) {
      expect(screen.getByRole('option', { name: new RegExp(BRAND_THEMES[id].name) })).toBeTruthy();
    }

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Editorial Cream' } });
    const option = screen.getByRole('option', { name: /Editorial Cream/ });
    expect(option.querySelectorAll('.ms-cmdk-swatch')).toHaveLength(4);

    fireEvent.click(option);
    expect(mocks.dispatch).toHaveBeenCalledOnce();
    const [commands, label] = mocks.dispatch.mock.calls[0] ?? [];
    expect(label).toBe('Apply theme: Editorial Cream');
    const result = simulate(project, commands ?? []);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const updated = result.value.project.clips.clip_title;
      expect(updated?.kind).toBe('motion');
      if (updated?.kind === 'motion') {
        expect(updated.props.background).toBe('#fff9f2');
        expect(updated.props.color).toBe('#2a1230');
      }
    }
  });

  it('inserts any TEMPLATE_CATALOG template at the playhead and selects the new clip', async () => {
    const project = buildFixtureProject();
    mocks.state.project = project;
    mocks.playhead.frame = 120;
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Insert Type Text' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(mocks.dispatch).toHaveBeenCalledOnce());
    const [commands, label] = mocks.dispatch.mock.calls[0] ?? [];
    expect(label).toBe('Add Type Text');
    const result = simulate(project, commands ?? []);
    expect(result.ok).toBe(true);
    const added = commands?.find((cmd) => cmd.op === 'clip.add');
    expect(added).toMatchObject({
      op: 'clip.add',
      clip: {
        kind: 'motion',
        start: 120,
        component: { type: 'template', id: 'typeText' },
        length: TEMPLATE_CATALOG.typeText?.defaultDurationInFrames,
      },
    });
    await waitFor(() => expect(mocks.select).toHaveBeenCalledOnce());
  });

  it('lists markers and seeks the playhead to the chosen marker', () => {
    mocks.state.project = buildFixtureProject();
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Outro' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mocks.seek).toHaveBeenCalledWith(75);
  });

  it('runs split and delete for selected clips, and adds tracks and exports', () => {
    const project = buildFixtureProject();
    mocks.state.project = project;
    mocks.state.selection = ['clip_title'];
    mocks.playhead.frame = 50;

    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByRole('option', { name: /Split selected clip at playhead/ }));
    expect(mocks.dispatch).toHaveBeenCalledWith(
      [{ op: 'clip.split', id: 'clip_title', at: 50, rightId: expect.stringMatching(/^clip_/) }],
      'Split clips',
    );

    mocks.dispatch.mockClear();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByRole('option', { name: /Delete selected clip/ }));
    expect(mocks.dispatch).toHaveBeenCalledWith([{ op: 'clip.remove', id: 'clip_title' }], 'Delete clips');

    mocks.dispatch.mockClear();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByRole('option', { name: /Add Audio Track/ }));
    expect(mocks.dispatch).toHaveBeenCalledWith(
      [{ op: 'track.add', id: expect.stringMatching(/^trk_/), kind: 'audio', name: 'Audio' }],
      'Add track',
    );

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    fireEvent.click(screen.getByRole('option', { name: /Export Video/ }));
    expect(mocks.exportVideo).toHaveBeenCalledOnce();
  });

  it('fuzzy matches multi-word and subsequence queries', () => {
    const items = [
      { id: '1', category: 'Actions' as const, label: 'Split selected clip at playhead', run: () => {} },
      { id: '2', category: 'Brand Theme' as const, label: 'Editorial Cream', run: () => {} },
      { id: '3', category: 'Brand Theme' as const, label: 'Midnight Neon', run: () => {} },
    ];
    expect(filterPaletteItems(items, 'edcrm').map((item) => item.id)).toEqual(['2']);
    expect(filterPaletteItems(items, 'mid neon').map((item) => item.id)).toEqual(['3']);
    expect(filterPaletteItems(items, 'zzzz')).toEqual([]);
  });
});
