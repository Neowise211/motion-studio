import { createProject, type MotionClip, materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { CurveEditor } from './CurveEditor';
import { KeyframeGraph } from './KeyframeGraph';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));
vi.mock('../state/store', async (importOriginal) => {
  const { playhead } = await importOriginal<typeof import('../state/store')>();
  const state = () => ({ dispatch });
  return {
    playhead,
    useEditor: Object.assign((selector: (s: ReturnType<typeof state>) => unknown) => selector(state()), {
      getState: state,
    }),
  };
});

const project = createProject({ name: 'Graph Test', preset: '16:9' });

function makeClip(overrides?: Partial<MotionClip>): MotionClip {
  return {
    id: 'clip_g',
    trackId: project.tracks[1]?.id ?? 'trk_v',
    kind: 'motion',
    start: 10,
    in: 0,
    length: 60,
    designDurationInFrames: 60,
    component: { type: 'template', id: 'waveform' },
    props: materializeProps(TEMPLATE_CATALOG.waveform?.fields ?? {}),
    values: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
    keys: {},
    ...overrides,
  };
}

function mockSvgRect(svg: Element, rect: Partial<DOMRect>) {
  Object.defineProperty(svg, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      width: 264,
      height: 136,
      right: 264,
      bottom: 136,
      x: 0,
      y: 0,
      toJSON: () => ({}),
      ...rect,
    }),
  });
}

afterEach(() => {
  cleanup();
  playhead.set(0);
  dispatch.mockClear();
  vi.restoreAllMocks();
});

describe('KeyframeGraph', () => {
  it('starts collapsed when clip has no keyframes and expands to add a keyframe at playhead', () => {
    playhead.set(25);
    render(<KeyframeGraph clip={makeClip()} />);
    const toggle = screen.getByRole('button', { name: /Motion Graph/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Add graph keyframe at playhead' }));
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'key.set', id: 'clip_g', channel: 'x', key: { at: 15, value: 0, ease: 'linear' } }],
      'Add keyframe',
    );
  });

  it('auto-opens for keyed clips, shows prop:* pills, selects keyframe, and removes keyframe at playhead', () => {
    const seek = vi.spyOn(playhead, 'seek');
    playhead.set(10);
    const clip = makeClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'easeOut' },
          { at: 30, value: 120, ease: 'backOut' },
        ],
        'prop:amplitude': [
          { at: 5, value: 0.2, ease: 'linear' },
          { at: 25, value: 0.9, ease: 'easeInOut' },
        ],
      },
    });
    render(<KeyframeGraph clip={clip} />);

    // Auto-opened because keys exist
    expect(screen.getByRole('button', { name: /Motion Graph/i }).getAttribute('aria-expanded')).toBe('true');
    // Standard + keyed prop channel pills exist
    expect(screen.getByRole('button', { name: 'Inspect channel Amplitude' })).toBeTruthy();

    // Clicking the second x keyframe selects it and seeks playhead to timeline frame 40 (start 10 + at 30)
    const keyBtn = screen.getByRole('button', { name: /Keyframe at 30f/i });
    fireEvent.pointerDown(keyBtn, { pointerId: 1, clientY: 50 });
    fireEvent.pointerUp(keyBtn, { pointerId: 1, clientY: 50 });
    expect(seek).toHaveBeenCalledWith(40);
    expect(screen.getByText(/Key @ 30f \(X\)/)).toBeTruthy();

    // Removing key at current playhead (at=0 -> timeline frame 10) dispatches key.remove
    fireEvent.click(screen.getByRole('button', { name: 'Remove graph keyframe at playhead' }));
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'key.remove', id: 'clip_g', channel: 'x', at: 0 }],
      'Remove keyframe',
    );
  });

  it('commits vertical keyframe drag via key.set on pointer-up while preserving ease', () => {
    const clip = makeClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'easeOut' },
          { at: 30, value: 100, ease: 'backOut' },
        ],
      },
    });
    playhead.set(10);
    render(<KeyframeGraph clip={clip} />);
    const svg = screen.getByRole('img', { name: 'X keyframe graph' });
    mockSvgRect(svg, { width: 264, height: 136 });

    const keyBtn = screen.getByRole('button', { name: /Keyframe at 0f/i });
    fireEvent.pointerDown(keyBtn, { pointerId: 2, clientY: 100 });
    // Moving upward should increase the value
    fireEvent.pointerMove(keyBtn, { pointerId: 2, clientY: 60 });
    // Nothing dispatched mid-drag (R1)
    expect(dispatch).not.toHaveBeenCalled();

    fireEvent.pointerUp(keyBtn, { pointerId: 2, clientY: 60 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    const [commands, label] = dispatch.mock.calls[0] as unknown as [
      Array<{ op: string; id: string; channel: string; key: { at: number; value: number; ease: string } }>,
      string,
    ];
    expect(label).toBe('Edit keyframe');
    expect(commands[0]?.op).toBe('key.set');
    expect(commands[0]?.channel).toBe('x');
    expect(commands[0]?.key.at).toBe(0);
    expect(commands[0]?.key.ease).toBe('easeOut');
    expect(commands[0]?.key.value).toBeGreaterThan(0);
  });

  it('edits outgoing easing via CurveEditor presets and commits key.set', () => {
    const clip = makeClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'linear' },
          { at: 30, value: 100, ease: 'linear' },
        ],
      },
    });
    playhead.set(10);
    render(<KeyframeGraph clip={clip} />);

    fireEvent.click(screen.getByRole('button', { name: 'Overshoot Back' }));
    expect(dispatch).toHaveBeenCalledWith(
      [{ op: 'key.set', id: 'clip_g', channel: 'x', key: { at: 0, value: 0, ease: 'backOut' } }],
      'Edit easing',
    );
  });
});

describe('CurveEditor', () => {
  it('drags P1 handle with clamped X in [0,1] and overshoot Y in [-0.6, 1.6] and commits on pointer-up', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <CurveEditor value={{ bezier: [0.25, 0.1, 0.75, 0.9] }} onPreview={onPreview} onChange={onChange} />,
    );

    const svg = screen.getByRole('img', { name: /Easing curve editor/i });
    mockSvgRect(svg, { width: 220, height: 148 });

    const p1 = screen.getByRole('slider', { name: 'Control point P1' });
    fireEvent.pointerDown(p1, { pointerId: 1, clientX: 60, clientY: 90 });
    // Drag above the chart and past left edge -> clamps x1 to 0, y1 to 1.6
    fireEvent.pointerMove(p1, { pointerId: 1, clientX: -30, clientY: -20 });
    expect(onPreview).toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(p1, { pointerId: 1, clientX: -30, clientY: -20 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ bezier: [0, 1.6, 0.75, 0.9] });
  });

  it('supports deterministic scrub preview slider without timers', () => {
    render(<CurveEditor value="linear" onChange={vi.fn()} />);
    const slider = screen.getByLabelText('Preview curve progress') as HTMLInputElement;
    act(() => {
      fireEvent.change(slider, { target: { value: '0.25' } });
    });
    expect(screen.getByText('t=0.25 → 0.25')).toBeTruthy();
  });

  it('supports editing bezier coordinates numerically and clicking preset thumbnails', () => {
    const onChange = vi.fn();
    render(<CurveEditor value={{ bezier: [0.25, 0.1, 0.75, 0.9] }} onChange={onChange} />);

    const y1Input = screen.getByLabelText('Bezier y1');
    fireEvent.change(y1Input, { target: { value: '1.45' } });
    fireEvent.keyDown(y1Input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith({ bezier: [0.25, 1.45, 0.75, 0.9] });

    fireEvent.click(screen.getByRole('button', { name: 'Elastic Ring' }));
    expect(onChange).toHaveBeenLastCalledWith('elasticOut');
  });
});
