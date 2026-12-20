// @vitest-environment jsdom
import { createProject } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditorState } from '../state/store';
import { Timeline, trackIndexAt } from './Timeline';

const dispatch = vi.fn(async () => ({ ok: true }));
const project = createProject({ name: 'Tracks', preset: '16:9' });
const ids = project.tracks.map((t) => t.id);

vi.mock('../state/store', async (importOriginal) => {
  const store = await importOriginal<typeof import('../state/store')>();
  const getState = () => ({ ...store.useEditor.getInitialState(), project, dispatch });
  return {
    ...store,
    useEditor: Object.assign((select: (state: EditorState) => unknown) => select(getState()), { getState }),
  };
});

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const header = (name: string) => screen.getByLabelText(new RegExp(`^Track ${name}\\.`));

it('lists the front-most track in the top row', () => {
  render(<Timeline />);
  const rows = [...document.querySelectorAll<HTMLElement>('.tl-row[data-track]')].map((r) => r.dataset.track);
  expect(rows).toEqual([...ids].reverse());
});

it('moves a track toward the front with Alt+Up and back with Alt+Down', () => {
  render(<Timeline />);
  fireEvent.keyDown(header('Video'), { key: 'ArrowUp', altKey: true });
  expect(dispatch).toHaveBeenLastCalledWith([{ op: 'track.move', id: ids[0], index: 1 }], 'Move track');
  fireEvent.keyDown(header('Audio'), { key: 'ArrowDown', altKey: true });
  expect(dispatch).toHaveBeenLastCalledWith([{ op: 'track.move', id: ids[2], index: 1 }], 'Move track');
});

it('does not dispatch past the ends or without Alt', () => {
  render(<Timeline />);
  fireEvent.keyDown(header('Video'), { key: 'ArrowDown', altKey: true });
  fireEvent.keyDown(header('Captions'), { key: 'ArrowUp', altKey: true });
  fireEvent.keyDown(header('Audio'), { key: 'ArrowUp' });
  expect(dispatch).not.toHaveBeenCalled();
});

it('maps a drop position to a project index', () => {
  const rows = [...ids].reverse().map((id, i) => ({ id, top: i * 54, bottom: (i + 1) * 54 }));
  expect(trackIndexAt(rows, ids, 10)).toBe(3);
  expect(trackIndexAt(rows, ids, 120)).toBe(1);
  expect(trackIndexAt(rows, ids, -20)).toBe(3);
  expect(trackIndexAt(rows, ids, 999)).toBe(0);
  expect(trackIndexAt(rows, ids, 216)).toBe(0);
  expect(trackIndexAt([], ids, 0)).toBe(-1);
});

it('ignores a gap between Audio and Overlay instead of moving to Video', () => {
  const rows = [...ids].reverse().map((id, i) => {
    const top = i * 54 + (i >= 2 ? 30 : 0);
    return { id, top, bottom: top + 54 };
  });
  expect(trackIndexAt(rows, ids, 120)).toBe(-1);
});

it('dispatches track.move when a header is dragged onto another row', () => {
  render(<Timeline />);
  const els = [...document.querySelectorAll<HTMLElement>('[data-track-group]')];
  els.forEach((el, i) => {
    el.getBoundingClientRect = () => ({ top: i * 54, bottom: (i + 1) * 54 }) as DOMRect;
  });
  const video = header('Video');
  fireEvent.pointerDown(video, { pointerId: 1, clientY: 190 });
  fireEvent.pointerUp(video, { pointerId: 1, clientY: 10 });
  expect(dispatch).toHaveBeenCalledWith([{ op: 'track.move', id: ids[0], index: 3 }], 'Move track');
});
