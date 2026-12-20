// @vitest-environment jsdom
import { createProject, type Project } from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EditorState, playhead } from '../state/store';
import { TimelineMinimap } from './TimelineMinimap';

let mockSelection: string[] = [];
const mockSeek = vi.fn();
const originalSeek = playhead.seek;

vi.mock('../state/store', async (importOriginal) => {
  const store = await importOriginal<typeof import('../state/store')>();
  return {
    ...store,
    useEditor: Object.assign(
      (select: (state: EditorState) => unknown) =>
        select({ ...store.useEditor.getInitialState(), selection: mockSelection }),
      {
        getState: () => ({ ...store.useEditor.getInitialState(), selection: mockSelection }),
      },
    ),
  };
});

function buildSampleProject(): Project {
  const base = createProject({ name: 'Overview', preset: '16:9' });
  const [video, overlay, audio, caption] = base.tracks;
  if (!video || !overlay || !audio || !caption) throw new Error('Expected 4 default tracks');

  return {
    ...base,
    clips: {
      clip_v1: {
        id: 'clip_v1',
        kind: 'video',
        assetId: 'ast_v1',
        trackId: video.id,
        start: 0,
        in: 0,
        length: 120,
        keys: {},
        values: {},
      },
      clip_m1: {
        id: 'clip_m1',
        kind: 'motion',
        component: { type: 'builtin', id: 'title' },
        props: {},
        designDurationInFrames: 90,
        trackId: overlay.id,
        start: 30,
        in: 0,
        length: 90,
        keys: {},
        values: {},
      },
      clip_a1: {
        id: 'clip_a1',
        kind: 'audio',
        assetId: 'ast_a1',
        trackId: audio.id,
        start: 0,
        in: 0,
        length: 300,
        keys: {},
        values: {},
      },
      clip_c1: {
        id: 'clip_c1',
        kind: 'caption',
        text: 'Intro',
        trackId: caption.id,
        start: 150,
        in: 0,
        length: 60,
        keys: {},
        values: {},
      },
    },
    markers: {
      mrk_1: { id: 'mrk_1', at: 150, label: 'Drop' },
    },
  };
}

function mockBounds(el: HTMLElement, left = 0, width = 300) {
  el.getBoundingClientRect = () =>
    ({ left, width, top: 0, bottom: 44, right: left + width, height: 44 }) as DOMRect;
}

beforeEach(() => {
  mockSelection = [];
  mockSeek.mockReset();
  playhead.seek = mockSeek;
  playhead.set(0);
});

afterEach(() => {
  cleanup();
  playhead.seek = originalSeek;
  playhead.set(0);
});

describe('TimelineMinimap', () => {
  it('renders track lanes, color-coded clips, selected highlight, and marker ticks', () => {
    mockSelection = ['clip_m1'];
    const project = buildSampleProject();
    render(<TimelineMinimap project={project} />);

    expect(document.querySelectorAll('[data-minimap-track]')).toHaveLength(4);
    expect(document.querySelectorAll('[data-minimap-clip]')).toHaveLength(4);
    expect(document.querySelector('[data-minimap-clip="clip_m1"]')?.getAttribute('data-selected')).toBe(
      'true',
    );
    expect(document.querySelector('[data-minimap-clip="clip_v1"]')?.getAttribute('data-selected')).toBeNull();

    const marker = document.querySelector<HTMLElement>('[data-minimap-marker="mrk_1"]');
    expect(marker).not.toBeNull();
    expect(marker?.style.left).toBe('50%');
  });

  it('syncs the live playhead hairline with playhead store updates', () => {
    const project = buildSampleProject();
    render(<TimelineMinimap project={project} />);

    const head = document.querySelector<HTMLElement>('[data-minimap-playhead]');
    expect(head?.style.left).toBe('0%');

    act(() => {
      playhead.set(150);
    });
    expect(head?.style.left).toBe('50%');
    expect(
      screen.getByRole('slider', { name: 'Timeline overview minimap' }).getAttribute('aria-valuenow'),
    ).toBe('150');
  });

  it('seeks on click and smooth pointer drag, and displays hover timecode tooltip', () => {
    const project = buildSampleProject();
    render(<TimelineMinimap project={project} />);

    const minimap = screen.getByRole('slider', { name: 'Timeline overview minimap' });
    mockBounds(minimap, 100, 300);

    fireEvent.pointerMove(minimap, { clientX: 250 });
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toBe('00:05:00 · 150f');

    fireEvent.pointerDown(minimap, { button: 0, pointerId: 1, clientX: 190 });
    expect(mockSeek).toHaveBeenLastCalledWith(90);

    fireEvent.pointerMove(minimap, { pointerId: 1, clientX: 400 });
    expect(mockSeek).toHaveBeenLastCalledWith(299);

    fireEvent.pointerUp(minimap, { pointerId: 1, clientX: 400 });
    mockSeek.mockClear();

    fireEvent.pointerMove(minimap, { pointerId: 1, clientX: 100 });
    expect(mockSeek).not.toHaveBeenCalled();

    fireEvent.pointerLeave(minimap);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('supports keyboard stepping without propagating to global timeline shortcuts', () => {
    const project = buildSampleProject();
    const onParentKeyDown = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: test wrapper verifying stopPropagation
      <div onKeyDown={onParentKeyDown}>
        <TimelineMinimap project={project} />
      </div>,
    );

    const minimap = screen.getByRole('slider', { name: 'Timeline overview minimap' });
    act(() => {
      playhead.set(50);
    });

    fireEvent.keyDown(minimap, { key: 'ArrowRight' });
    expect(mockSeek).toHaveBeenLastCalledWith(51);

    fireEvent.keyDown(minimap, { key: 'ArrowLeft', shiftKey: true });
    expect(mockSeek).toHaveBeenLastCalledWith(40);

    fireEvent.keyDown(minimap, { key: 'End' });
    expect(mockSeek).toHaveBeenLastCalledWith(299);

    fireEvent.keyDown(minimap, { key: 'Home' });
    expect(mockSeek).toHaveBeenLastCalledWith(0);

    expect(onParentKeyDown).not.toHaveBeenCalled();
  });
});
