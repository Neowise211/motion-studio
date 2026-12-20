import { type Clip, type Command, createProject, type Project } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasGizmo } from './CanvasGizmo';

const dispatch = vi.fn<(commands: Command[], label?: string) => Promise<{ ok: boolean }>>(async () => ({
  ok: true,
}));
const storeState = vi.hoisted(() => ({
  selection: [] as string[],
}));
const playheadMock = vi.hoisted(() => ({
  frame: 10,
  subscribe: () => () => {},
}));

vi.mock('../state/store', () => ({
  useEditor: Object.assign((select: (s: typeof storeState) => unknown) => select(storeState), {
    getState: () => ({ dispatch }),
  }),
  playhead: playheadMock,
}));

function makeProject(clips: Clip[], trackLocked = false): Project {
  const base = createProject({ name: 'Gizmo UI', preset: '16:9' });
  return {
    ...base,
    tracks: [
      {
        id: 'trk_main',
        kind: 'video',
        name: 'Main',
        locked: trackLocked,
        muted: false,
        hidden: false,
      },
    ],
    clips: Object.fromEntries(clips.map((c) => [c.id, c])),
  };
}

function makeClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip_1',
    trackId: 'trk_main',
    kind: 'motion',
    component: { type: 'builtin', id: 'title' },
    props: {},
    start: 0,
    length: 60,
    in: 0,
    designDurationInFrames: 60,
    values: { x: 0, y: 0, scale: 1, rotate: 0 },
    keys: {},
    ...overrides,
  } as Clip;
}

function mockStageRects(width = 960, height = 540) {
  const rect = {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  };
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
}

describe('CanvasGizmo', () => {
  beforeEach(() => {
    dispatch.mockClear();
    storeState.selection = ['clip_1'];
    playheadMock.frame = 10;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('hides while playing, disabled, locked, or when no visual clip is selected', () => {
    mockStageRects();
    const project = makeProject([makeClip()]);

    const { rerender, container } = render(<CanvasGizmo project={project} playing />);
    expect(container.innerHTML).toBe('');

    rerender(<CanvasGizmo project={project} disabled />);
    expect(container.innerHTML).toBe('');

    rerender(<CanvasGizmo project={makeProject([makeClip()], true)} />);
    expect(container.innerHTML).toBe('');

    storeState.selection = [];
    rerender(<CanvasGizmo project={project} />);
    expect(container.innerHTML).toBe('');
  });

  it('drags to move, shows live HUD & snap guides without spamming dispatch, and commits one batch on pointerup', () => {
    mockStageRects(960, 540);
    const project = makeProject([makeClip({ values: { x: 100, y: 0, scale: 1, rotate: 0 } })]);
    render(<CanvasGizmo project={project} />);

    const moveBox = screen.getByRole('button', { name: 'Move clip' });
    fireEvent.pointerDown(moveBox, { button: 0, pointerId: 1, clientX: 480, clientY: 270 });
    // Move by (-48px client, -20px client) => (-96px comp, -40px comp) => x: 4 (snaps to 0!), y: -40
    fireEvent.pointerMove(moveBox, { pointerId: 1, clientX: 432, clientY: 250 });

    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByTestId('gizmo-hud').textContent).toBe('x: 0, y: -40');
    const guides = screen.getAllByTestId('gizmo-guide');
    expect(guides.map((g) => g.getAttribute('data-label'))).toContain('Center');

    fireEvent.pointerUp(moveBox, { pointerId: 1, clientX: 432, clientY: 250 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      [
        { op: 'clip.value', id: 'clip_1', channel: 'x', value: 0 },
        { op: 'clip.value', id: 'clip_1', channel: 'y', value: -40 },
      ],
      'Move clip',
    );
  });

  it('bypasses snapping when Alt is held during move drag', () => {
    mockStageRects(960, 540);
    const project = makeProject([makeClip({ values: { x: 0, y: 0, scale: 1, rotate: 0 } })]);
    render(<CanvasGizmo project={project} />);

    const moveBox = screen.getByRole('button', { name: 'Move clip' });
    fireEvent.pointerDown(moveBox, { button: 0, pointerId: 2, clientX: 480, clientY: 270 });
    fireEvent.pointerMove(moveBox, { pointerId: 2, clientX: 485, clientY: 270, altKey: true });

    expect(screen.queryAllByTestId('gizmo-guide')).toHaveLength(0);
    expect(screen.getByTestId('gizmo-hud').textContent).toBe('x: 10, y: 0');

    fireEvent.pointerUp(moveBox, { pointerId: 2, clientX: 485, clientY: 270, altKey: true });
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'clip.value', id: 'clip_1', channel: 'x', value: 10 }],
      'Move clip',
    );
  });

  it('commits key.set at the current source frame for already-keyed channels', () => {
    mockStageRects(960, 540);
    playheadMock.frame = 20;
    const project = makeProject([
      makeClip({
        start: 5,
        in: 3,
        values: { x: 0, y: 0, scale: 1, rotate: 0 },
        keys: { x: [{ at: 3, value: 0, ease: 'easeIn' }] },
      }),
    ]);
    render(<CanvasGizmo project={project} />);

    const moveBox = screen.getByRole('button', { name: 'Move clip' });
    fireEvent.pointerDown(moveBox, { button: 0, pointerId: 3, clientX: 480, clientY: 270 });
    fireEvent.pointerMove(moveBox, { pointerId: 3, clientX: 540, clientY: 270 });
    fireEvent.pointerUp(moveBox, { pointerId: 3, clientX: 540, clientY: 270 });

    // Source frame = in (3) + (playhead (20) - start (5)) = 18
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'key.set', id: 'clip_1', channel: 'x', key: { at: 18, value: 120, ease: 'linear' } }],
      'Move clip',
    );
  });

  it('rotates with Shift snapping to 15° increments', () => {
    mockStageRects(960, 540);
    const project = makeProject([makeClip()]);
    render(<CanvasGizmo project={project} />);

    const rotateHandle = screen.getByRole('button', { name: 'Rotate clip' });
    // Center in client coords is (480, 270). Start above center at (480, 100), drag right-ish to (525, 105).
    fireEvent.pointerDown(rotateHandle, { button: 0, pointerId: 4, clientX: 480, clientY: 100 });
    fireEvent.pointerMove(rotateHandle, { pointerId: 4, clientX: 525, clientY: 105, shiftKey: true });

    expect(screen.getByTestId('gizmo-hud').textContent).toBe('15°');
    fireEvent.pointerUp(rotateHandle, { pointerId: 4, clientX: 525, clientY: 105, shiftKey: true });
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'clip.value', id: 'clip_1', channel: 'rotate', value: 15 }],
      'Rotate clip',
    );
  });

  it('scales proportionally from a corner handle and allows toggling off', () => {
    mockStageRects(960, 540);
    const project = makeProject([makeClip()]);
    render(<CanvasGizmo project={project} />);

    const corner = screen.getByRole('button', { name: 'Scale clip (bottom-right)' });
    // Start 100px diagonally away from center (480, 270), move to 150px diagonally away => 1.5x
    fireEvent.pointerDown(corner, { button: 0, pointerId: 5, clientX: 580, clientY: 370 });
    fireEvent.pointerMove(corner, { pointerId: 5, clientX: 630, clientY: 420 });
    expect(screen.getByTestId('gizmo-hud').textContent).toBe('1.50×');
    fireEvent.pointerUp(corner, { pointerId: 5, clientX: 630, clientY: 420 });

    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'clip.value', id: 'clip_1', channel: 'scale', value: 1.5 }],
      'Scale clip',
    );

    const toggle = screen.getByRole('button', { name: 'Toggle canvas transform gizmo' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Move clip' })).toBeNull();
  });

  it('cancels an active drag on Escape without dispatching', () => {
    mockStageRects(960, 540);
    const project = makeProject([makeClip()]);
    render(<CanvasGizmo project={project} />);

    const moveBox = screen.getByRole('button', { name: 'Move clip' });
    fireEvent.pointerDown(moveBox, { button: 0, pointerId: 6, clientX: 480, clientY: 270 });
    fireEvent.pointerMove(moveBox, { pointerId: 6, clientX: 580, clientY: 320 });
    expect(screen.getByTestId('gizmo-hud')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('gizmo-hud')).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
