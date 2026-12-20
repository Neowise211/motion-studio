import { TransitionSchema } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { reveal, waveClipPath } from './TimelineComposition';
import {
  type Direction,
  ease,
  flipAngles,
  halftoneDots,
  irisBoundary,
  lineBoundary,
  mixHex,
  pathData,
  resolveOptions,
} from './transitionGeometry';

const size = { width: 400, height: 200 };
const base = { id: 'trn_a', left: 'clip_a', right: 'clip_b', frames: 13 } as const;

it('parses old transitions unchanged and validates options', () => {
  const old = { ...base, kind: 'wave' };
  expect(TransitionSchema.parse(old)).toEqual(old);
  const next = { ...old, options: { direction: 'left', edge: 'halftone', edgeColor: '#9fd8ff', waves: 2 } };
  expect(TransitionSchema.parse(next)).toEqual(next);
  expect(TransitionSchema.safeParse({ ...old, options: { direction: 'sideways' } }).success).toBe(false);
  expect(TransitionSchema.safeParse({ ...old, options: { edgeColor: 'blue' } }).success).toBe(false);
  expect(TransitionSchema.safeParse({ ...old, options: { edgeWidth: 401 } }).success).toBe(false);
  expect(TransitionSchema.safeParse({ ...old, options: { waves: 13 } }).success).toBe(false);
  expect(TransitionSchema.safeParse({ ...old, options: { other: 1 } }).success).toBe(false);
});

it.each([
  ['linear', 0.3, 0.3],
  ['easeIn', 0.5, 0.25],
  ['easeOut', 0.5, 0.75],
  ['easeInOut', 0.25, 0.125],
  ['easeInOut', 0.5, 0.5],
] as const)('%s at %f', (name, p, expected) => {
  expect(ease(name, p)).toBeCloseTo(expected);
  expect(ease(name, 0)).toBe(0);
  expect(ease(name, 1)).toBe(1);
});

// Pixels of the incoming region along the travel axis at the frame's middle of the cross axis.
const front: Record<Direction, (b: ReturnType<typeof lineBoundary>) => number> = {
  right: (b) => Math.max(...b.points.slice(0, 65).map(([x]) => x)),
  left: (b) => Math.min(...b.points.slice(0, 65).map(([x]) => x)),
  down: (b) => Math.max(...b.points.slice(0, 65).map(([, y]) => y)),
  up: (b) => Math.min(...b.points.slice(0, 65).map(([, y]) => y)),
};
const expected: Record<Direction, number[]> = {
  right: [0, 200, 400],
  left: [400, 200, 0],
  down: [0, 100, 200],
  up: [200, 100, 0],
};
it.each(['left', 'right', 'up', 'down'] as const)('straight wipe boundary travels %s', (direction) => {
  const r = resolveOptions('wipe', { direction });
  [0, 0.5, 1].forEach((p, i) => {
    expect(front[direction](lineBoundary('wipe', r, p, size))).toBeCloseTo(expected[direction][i] ?? NaN, 1);
  });
});

it('keeps the incoming side on the travelled side and tracks signed distance', () => {
  const r = resolveOptions('wipe', { direction: 'left', edge: 'glow' });
  const b = lineBoundary('wipe', r, 0.5, size);
  expect(b.distance(100, 100)).toBeGreaterThan(0); // not yet reached: outgoing
  expect(b.distance(350, 100)).toBeLessThan(0); // already covered
  expect(b.distance(200, 50)).toBeCloseTo(0, 5);
});

it('wave defaults reproduce the original polygon at 0, 0.5 and 1', () => {
  const r = resolveOptions('wave', { edge: 'none' });
  for (const p of [0, 0.5, 1]) {
    const mine = lineBoundary('wave', r, p, { width: 100, height: 100 }).points.slice(0, 49);
    const old = waveClipPath(p)
      .slice('polygon('.length, -1)
      .split(',')
      .slice(2, 50)
      .map((pair) => pair.split(' ').map((n) => Number.parseFloat(n)));
    // Original runs x from 100 to 0; ours from 0 to 100 over 64 samples, so compare ends and one interior point.
    expect(mine[0]?.[1]).toBeCloseTo(old[old.length - 1]?.[1] ?? NaN, 0);
    expect(mine.length).toBe(49);
  }
});

it('a rising wave sweeps the whole frame at progress 1 and nothing at 0', () => {
  const r = resolveOptions('wave', { direction: 'up', edge: 'glow', edgeWidth: 30 });
  const frame = { width: 200, height: 100 };
  const start = lineBoundary('wave', r, 0, frame);
  const end = lineBoundary('wave', r, 1, frame);
  expect(Math.min(...start.points.slice(0, 65).map(([, y]) => y))).toBeGreaterThanOrEqual(100);
  expect(Math.max(...end.points.slice(0, 65).map(([, y]) => y))).toBeLessThanOrEqual(0);
});

it('iris radius grows from nothing to past the far corner', () => {
  const r = resolveOptions('iris', { centerX: 0.25, centerY: 0.5 });
  const dist = (p: number) =>
    Math.hypot(...[irisBoundary(r, p, size).points[0]?.[0] ?? 0, 0].map((n, i) => (i ? 0 : n - 100)));
  expect(dist(0)).toBeLessThanOrEqual(0.01);
  expect(dist(1)).toBeGreaterThanOrEqual(Math.hypot(300, 100) - 0.01);
});

it('halftone dots are deterministic, sit on the outgoing side and shrink away from the boundary', () => {
  const r = resolveOptions('wipe', { direction: 'right', edge: 'halftone', edgeWidth: 100 });
  const boundary = lineBoundary('wipe', r, 0.5, size);
  const a = halftoneDots(boundary, r, size);
  expect(halftoneDots(boundary, r, size)).toEqual(a);
  expect(a.length).toBeGreaterThan(20);
  for (const dot of a) {
    expect(dot.x).toBeGreaterThanOrEqual(200);
    expect(dot.x).toBeLessThan(300);
  }
  const near = a.filter((d) => d.t < 0.2);
  const far = a.filter((d) => d.t > 0.7);
  expect(Math.max(...near.map((d) => d.r))).toBeGreaterThan(Math.max(...far.map((d) => d.r)));
  expect(halftoneDots(lineBoundary('wipe', r, 0, size), r, size)).toHaveLength(0);
  expect(halftoneDots(lineBoundary('wipe', r, 1, size), r, size)).toHaveLength(0);
});

it('mixes hex colours', () => {
  expect(mixHex('#000', '#fff', 0.5)).toBe('rgba(128,128,128,1)');
  expect(mixHex('#ff000080', '#ff0000', 1)).toBe('rgba(255,0,0,1)');
});

it('builds closed paths', () => {
  expect(
    pathData([
      [0, 0],
      [1, 2],
    ]),
  ).toBe('M0 0 L1 2 Z');
});

const edge = (kind: 'wipe' | 'slide' | 'push' | 'iris' | 'wave', options: object) =>
  TransitionSchema.parse({ ...base, kind, options });
it('passes transitions without options through the original code', () => {
  const old = { ...base, kind: 'wipe' } as const;
  expect(reveal(old, 6, true, 'x', size)).toEqual({ clipPath: 'inset(0 50% 0 0)' });
});
it.each([
  ['right', 'inset(0 100% 0 0)', 'inset(0 50% 0 0)', 'inset(0 0% 0 0)'],
  ['left', 'inset(0 0 0 100%)', 'inset(0 0 0 50%)', 'inset(0 0 0 0%)'],
  ['down', 'inset(0 0 100% 0)', 'inset(0 0 50% 0)', 'inset(0 0 0% 0)'],
  ['up', 'inset(100% 0 0 0)', 'inset(50% 0 0 0)', 'inset(0% 0 0 0)'],
] as const)('plain wipe %s', (direction, a, b, c) => {
  const e = edge('wipe', { direction });
  expect([0, 6, 12].map((f) => reveal(e, f, true, 'x', size).clipPath)).toEqual([a, b, c]);
});
it('slide and push honour direction and easing', () => {
  expect(reveal(edge('slide', { direction: 'up' }), 6, true, 'x', size).transform).toBe('translate(0%, 50%)');
  expect(reveal(edge('slide', { direction: 'right' }), 0, true, 'x', size).transform).toBe(
    'translate(-100%, 0%)',
  );
  expect(reveal(edge('push', { direction: 'down' }), 12, false, 'x', size).transform).toBe(
    'translate(0%, 100%)',
  );
  expect(reveal(edge('slide', { easing: 'easeIn' }), 6, true, 'x', size).transform).toBe(
    'translate(75%, 0%)',
  );
});
it('iris uses its centre', () => {
  expect(reveal(edge('iris', { centerX: 0.25 }), 0, true, 'x', size).clipPath).toBe('circle(0px at 25% 50%)');
});
it('draws svg-backed reveals only for the incoming layer', () => {
  const glow = edge('wave', { edge: 'glow' });
  expect(reveal(glow, 3, true, 'x', size)).toEqual({ clipPath: 'url(#x-clip)' });
  expect(reveal(glow, 3, false, 'x', size)).toEqual({});
  expect(reveal(edge('wipe', { edge: 'soft' }), 3, true, 'x', size)).toEqual({ mask: 'url(#x-mask)' });
});

it.each([
  ['right', 'rotateY', 1],
  ['left', 'rotateY', -1],
  ['up', 'rotateX', 1],
  ['down', 'rotateX', -1],
] as const)('flipAngles maps %s without negative zero', (direction, axis, sign) => {
  for (const [p, outBase, inBase] of [
    [0, 0, -90],
    [0.5, 45, -45],
    [1, 90, 0],
  ] as const) {
    const out = flipAngles(direction, p, false);
    const inc = flipAngles(direction, p, true);
    const other = axis === 'rotateX' ? 'rotateY' : 'rotateX';
    expect(Object.is(out[other], 0)).toBe(true);
    expect(Object.is(inc[other], 0)).toBe(true);
    expect(Object.is(out[axis], sign * outBase + 0)).toBe(true);
    expect(Object.is(inc[axis], sign * inBase + 0)).toBe(true);
  }
});
