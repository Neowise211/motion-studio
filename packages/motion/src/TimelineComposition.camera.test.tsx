// @vitest-environment jsdom
import { type Command, createProject, type Project, simulate } from '@motion-studio/core';
import { cleanup, render, screen } from '@testing-library/react';
import type { Context, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimelineComposition, waveClipPath } from './TimelineComposition';
import { FONT_FAMILIES } from './templates';

const { state, offset } = vi.hoisted(() => ({
  state: { frame: 0 },
  offset: {} as { context: Context<number> },
}));
vi.mock('remotion', async () => {
  const react = await import('react');
  offset.context = react.createContext(0);
  return {
    // Like Remotion, a Sequence makes the frame local to its start.
    useCurrentFrame: () => state.frame - react.useContext(offset.context),
    AbsoluteFill: ({ children, style }: { children?: ReactNode; style?: object }) => (
      <div style={style}>{children}</div>
    ),
    Sequence: ({ children, from }: { children?: ReactNode; from: number }) => (
      <offset.context.Provider value={from}>{children}</offset.context.Provider>
    ),
    Audio: () => null,
    Img: () => null,
    OffthreadVideo: () => null,
  };
});
afterEach(cleanup);

const key = (
  id: string,
  channel:
    | 'x'
    | 'y'
    | 'scale'
    | 'opacity'
    | 'rotate'
    | 'rotateX'
    | 'rotateY'
    | 'prop:originX'
    | 'prop:originY',
  at: number,
  value: number,
): Command => ({
  op: 'key.set',
  id,
  channel,
  key: { at, value, ease: 'linear' },
});

const caption = (id: string, trackId: string, text: string): Command => ({
  op: 'clip.add',
  clip: { id, kind: 'caption', trackId, text, start: 0, in: 0, length: 100, values: {}, keys: {} },
});

const templateClip = (
  id: string,
  trackId: string,
  start: number,
  length: number,
  props: Record<string, string | number | boolean> = {},
  template = 'camera',
): Command => ({
  op: 'clip.add',
  clip: {
    id,
    kind: 'motion',
    trackId,
    component: { type: 'template', id: template },
    props,
    designDurationInFrames: length,
    start,
    in: 0,
    length,
    values: {},
    keys: {},
  },
});

const camera = templateClip;

function build(commands: Command[]): Project {
  const result = simulate(createProject({ name: 'Camera', preset: '16:9' }), [
    { op: 'track.add', id: 'trk_below', kind: 'caption', name: 'Below' },
    { op: 'track.add', id: 'trk_cam', kind: 'overlay', name: 'Camera' },
    { op: 'track.add', id: 'trk_above', kind: 'caption', name: 'Above' },
    ...commands,
  ]);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

/** Transforms from the clip text up to the root, innermost first, skipping empty ones. */
function chain(text: string) {
  const out: string[] = [];
  for (let el = screen.getByText(text).parentElement; el; el = el.parentElement) {
    if (el.style.transform) out.push(el.style.transform.replace(', 0px)', ')'));
  }
  return out;
}

function at(project: Project, frame: number) {
  state.frame = frame;
  cleanup();
  render(<TimelineComposition project={project} assetUrls={{}} />);
}

/** Camera on trk_cam sits between a layer below it and a layer above it. */
function basic(extra: Command[] = [], props: Record<string, string | number | boolean> = {}) {
  return build([
    caption('clip_below', 'trk_below', 'below'),
    camera('cam_1', 'trk_cam', 0, 100, props),
    caption('clip_above', 'trk_above', 'above'),
    key('cam_1', 'x', 0, 0),
    key('cam_1', 'x', 100, 100),
    key('cam_1', 'y', 0, 0),
    key('cam_1', 'y', 100, -50),
    key('cam_1', 'scale', 0, 1),
    key('cam_1', 'scale', 100, 2),
    ...extra,
  ]);
}

const own = 'translate(0px) scale(1) rotate(0deg)';

describe('camera composition', () => {
  it('moves the layer below at two frames and leaves the layer above alone', () => {
    const project = basic();
    at(project, 0);
    expect(chain('below')).toEqual([own, own]);
    at(project, 50);
    expect(chain('below')).toEqual([own, 'translate(50px, -25px) scale(1.5) rotate(0deg)']);
    expect(chain('above')).toEqual([own]);
    at(project, 99);
    expect(chain('below')[1]).toBe('translate(99px, -49.5px) scale(1.99) rotate(0deg)');
    expect(chain('above')).toEqual([own]);
  });

  it('renders keyed camera pivot props (prop:originX, prop:originY) at the keyed frames', () => {
    const project = build([
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_1', 'trk_cam', 0, 100),
      key('cam_1', 'scale', 0, 2),
      key('cam_1', 'prop:originX', 0, 0),
      key('cam_1', 'prop:originX', 100, 100),
      key('cam_1', 'prop:originY', 0, 0),
      key('cam_1', 'prop:originY', 100, -40),
    ]);
    // translate = origin - scale * origin (no rotation): -origin for scale 2.
    at(project, 0);
    expect(chain('below')[1]).toBe('translate(0px) scale(2) rotate(0deg)');
    at(project, 50);
    expect(chain('below')[1]).toBe('translate(-50px, 20px) scale(2) rotate(0deg)');
    at(project, 99);
    expect(chain('below')[1]).toBe('translate(-99px, 39.6px) scale(2) rotate(0deg)');
  });

  it('nests lower cameras inside higher ones', () => {
    const project = build([
      { op: 'track.add', id: 'trk_cam2', kind: 'overlay', name: 'Camera 2' },
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_1', 'trk_cam', 0, 100),
      camera('cam_2', 'trk_cam2', 0, 100),
      key('cam_1', 'x', 0, 10),
      key('cam_2', 'x', 0, 70),
    ]);
    at(project, 10);
    const [, inner, outer] = chain('below');
    expect(inner).toContain('translate(10px');
    expect(outer).toContain('translate(70px');
  });

  it('ignores a hidden camera track', () => {
    const project = basic([{ op: 'track.update', id: 'trk_cam', hidden: true }]);
    at(project, 50);
    expect(chain('below')).toEqual([own]);
  });

  it('has no effect outside the camera span', () => {
    const project = build([
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_1', 'trk_cam', 20, 30),
      key('cam_1', 'x', 0, 40),
    ]);
    at(project, 10);
    expect(chain('below')).toEqual([own]);
    at(project, 25);
    expect(chain('below')[1]).toContain('translate(40px');
    at(project, 60);
    expect(chain('below')).toEqual([own]);
  });

  it('keeps the origin point fixed while scaling', () => {
    const project = basic([], { originX: 200, originY: 100 });
    at(project, 100 - 1);
    const scale = 1.99;
    const [, transform] = chain('below');
    const match = /translate\((.+)px, (.+)px\) scale\((.+)\) rotate/.exec(transform ?? '');
    expect(Number(match?.[3])).toBeCloseTo(scale);
    // The origin maps to itself apart from the keyed x/y pan: p' = t + s * p must equal p + pan.
    const tx = Number(match?.[1]);
    const ty = Number(match?.[2]);
    expect(tx + scale * 200).toBeCloseTo(200 + 99);
    expect(ty + scale * 100).toBeCloseTo(100 - 49.5);
  });

  it('rotates around an offset pivot even at unit scale', () => {
    at(
      build([
        caption('clip_below', 'trk_below', 'below'),
        camera('cam_1', 'trk_cam', 0, 100, { originX: 40, originY: 20 }),
        key('cam_1', 'rotate', 0, 90),
      ]),
      1,
    );
    expect(chain('below')[1]).toBe('translate(60px, -20px) scale(1) rotate(90deg)');
  });

  it('blends pivot offsets continuously and blurs by consecutive blended positions', () => {
    const project = build([
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_a', 'trk_cam', 0, 51, { originX: 10, originY: 20, motionBlur: true }),
      camera('cam_b', 'trk_cam', 40, 60, { originX: 70, originY: 100, motionBlur: true }),
      key('cam_a', 'scale', 0, 2),
      key('cam_b', 'scale', 0, 2),
      {
        op: 'transition.set',
        transition: { id: 'tr_1', left: 'cam_a', right: 'cam_b', frames: 11, kind: 'fade' },
      },
    ]);
    for (const [frame, x, y, blur] of [
      [39, 10, 20, 0],
      [40, 10, 20, 0],
      [45, 40, 60, 5],
      [50, 70, 100, 5],
      [51, 70, 100, 0],
    ] as const) {
      at(project, frame);
      expect(chain('below')).toEqual([own, `translate(-${x}px, -${y}px) scale(2) rotate(0deg)`]);
      expect(document.querySelector<HTMLElement>('[style*="blur"]')?.style.filter).toBe(`blur(${blur}px)`);
    }
  });

  it('renders existing typeText and waveform clips together under a camera', () => {
    const project = build([
      { op: 'track.add', id: 'trk_wave', kind: 'overlay', name: 'Wave' },
      { op: 'track.add', id: 'trk_top', kind: 'overlay', name: 'Top' },
      templateClip('clip_text', 'trk_cam', 0, 100, { text: 'Existing', mode: 'none' }, 'typeText'),
      templateClip('clip_wave', 'trk_wave', 0, 100, { count: 3, barWidth: 17 }, 'waveform'),
      camera('cam_top', 'trk_top', 0, 100),
    ]);
    at(project, 10);
    expect(FONT_FAMILIES.Figtree).toBeTruthy();
    expect(screen.getByText('Existing')).toBeTruthy();
    expect(document.querySelectorAll('[style*="width: 17px"]')).toHaveLength(3);
  });

  it('applies opacity and blur once to the composite of overlapping opaque fills', () => {
    const project = build([
      { op: 'track.add', id: 'trk_blue', kind: 'overlay', name: 'Blue' },
      { op: 'track.add', id: 'trk_top', kind: 'overlay', name: 'Top' },
      templateClip('clip_red', 'trk_cam', 0, 100, { color: '#ff0000' }, 'background'),
      templateClip('clip_blue', 'trk_blue', 0, 100, { color: '#0000ff' }, 'background'),
      camera('cam_top', 'trk_top', 0, 100, { motionBlur: true }),
      key('cam_top', 'opacity', 0, 0.5),
      key('cam_top', 'x', 0, 0),
      key('cam_top', 'x', 10, 40),
    ]);
    at(project, 5);
    const groups = document.querySelectorAll<HTMLElement>('[style*="opacity: 0.5"]');
    expect(groups).toHaveLength(1);
    expect(groups[0]?.style.filter).toBe('blur(2px)');
    expect(
      Array.from(
        groups[0]?.querySelectorAll<HTMLElement>('[style*="background"]') ?? [],
        (el) => el.style.background,
      ),
    ).toEqual(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']);
  });

  it('applies only the incoming camera, blended by progress, during a camera-to-camera transition', () => {
    const project = build([
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_a', 'trk_cam', 0, 50),
      camera('cam_b', 'trk_cam', 40, 60),
      key('cam_a', 'x', 0, 0),
      key('cam_b', 'x', 0, 90),
      {
        op: 'transition.set',
        transition: { id: 'tr_1', left: 'cam_a', right: 'cam_b', frames: 10, kind: 'fade' },
      },
    ]);
    // Constant x per camera: a = 0, b = 90. The overlap is frames 40..49, progress (frame - 40) / 9.
    at(project, 40);
    expect(chain('below')).toHaveLength(2);
    expect(chain('below')[1]).toContain('translate(0px');
    at(project, 45);
    expect(chain('below')).toHaveLength(2);
    expect(chain('below')[1]).toContain('translate(50px');
    at(project, 49);
    expect(chain('below')[1]).toContain('translate(90px');
  });

  it('keeps the clip mounted when a camera starts', () => {
    const project = build([
      caption('clip_below', 'trk_below', 'below'),
      camera('cam_1', 'trk_cam', 20, 30),
      key('cam_1', 'x', 0, 40),
    ]);
    state.frame = 10;
    const view = render(<TimelineComposition project={project} assetUrls={{}} />);
    const node = screen.getByText('below');
    state.frame = 25;
    view.rerender(<TimelineComposition project={project} assetUrls={{}} />);
    expect(screen.getByText('below')).toBe(node);
    expect(chain('below')[1]).toContain('translate(40px');
  });
});

describe('transition clip paths', () => {
  it('builds the wave polygon at progress 0, 0.5 and 1', () => {
    for (const progress of [0, 0.5, 1]) {
      const path = waveClipPath(progress);
      expect(path.startsWith('polygon(0% 100%,100% 100%,')).toBe(true);
      expect(path.endsWith(',0% 0%)')).toBe(true);
      expect(path.split(',')).toHaveLength(51);
    }
    // Progress 0: wave sits on the bottom edge (nothing revealed); progress 1: on the top edge (all revealed).
    for (const [local, expected] of [
      [0, 100],
      [10, 0],
    ] as const) {
      const samples = transitionStyle('wave', local).split(',').slice(2, -1);
      expect(samples).toHaveLength(48);
      for (const point of samples) expect(point.trim().split(/\s+/)[1]).toBe(`${expected}%`);
    }
    const mid = waveClipPath(0.5)
      .replace(/^polygon\(|\)$/g, '')
      .split(',');
    expect(mid.slice(0, 2)).toEqual(['0% 100%', '100% 100%']);
    expect(mid.at(-1)).toBe('0% 0%');
    // At the midpoint the wave front sits around half height, rippling within 6%.
    const ys = mid.slice(2, -1).map((point) => Number(point.split(' ')[1]?.replace('%', '')));
    expect(Math.min(...ys)).toBeCloseTo(44, 1);
    expect(Math.max(...ys)).toBeCloseTo(56, 1);
  });
});

function transitionStyle(kind: 'wave' | 'iris', local: number) {
  const project = build([
    caption('clip_a', 'trk_below', 'a'),
    {
      op: 'clip.add',
      clip: {
        id: 'clip_b',
        kind: 'caption',
        trackId: 'trk_below',
        text: 'b',
        start: 89,
        in: 0,
        length: 100,
        values: {},
        keys: {},
      },
    },
    { op: 'transition.set', transition: { id: 'tr_1', left: 'clip_a', right: 'clip_b', frames: 11, kind } },
  ]);
  at(project, 89 + local);
  for (let el = screen.getByText('b').parentElement; el; el = el.parentElement) {
    if (el.style.clipPath) return el.style.clipPath;
  }
  return '';
}

// jsdom reserializes numbers with fewer digits, so compare rounded coordinates.
const rounded = (path: string) =>
  path.replace(/-?\d+(\.\d+)?/g, (n) => String(Number(Number(n).toFixed(2)))).replace(/, /g, ',');

describe('transition rendering', () => {
  it('renders iris circles at progress 0, 0.5 and 1', () => {
    expect(transitionStyle('iris', 0)).toBe('circle(0% at 50% 50%)');
    expect(transitionStyle('iris', 5)).toBe('circle(71% at 50% 50%)');
    expect(transitionStyle('iris', 10)).toBe('circle(100% at 50% 50%)');
  });
  it('renders wave polygons at progress 0, 0.5 and 1', () => {
    expect(rounded(transitionStyle('wave', 0))).toBe(rounded(waveClipPath(0)));
    expect(rounded(transitionStyle('wave', 5))).toBe(rounded(waveClipPath(0.5)));
    expect(rounded(transitionStyle('wave', 10))).toBe(rounded(waveClipPath(1)));
  });
});

it('interpolates both 3D axes on the source clock and leaves flat clips unchanged', () => {
  const project = build([
    caption('clip_a', 'trk_below', 'card'),
    key('clip_a', 'rotateX', 0, 0),
    key('clip_a', 'rotateX', 98, 30),
    key('clip_a', 'rotateY', 0, 0),
    key('clip_a', 'rotateY', 98, -90),
  ]);
  at(project, 0);
  expect(chain('card')).toEqual([own]);
  at(project, 49);
  expect(chain('card')).toEqual([`${own} perspective(3200px) rotateX(15deg) rotateY(-45deg)`]);
  at(project, 99);
  expect(chain('card')).toEqual([`${own} perspective(3200px) rotateX(30deg) rotateY(-90deg)`]);
});
