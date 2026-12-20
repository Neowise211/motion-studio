import type { Transition, TransitionOptions } from '@motion-studio/core';

/**
 * Pure maths for transition options. Everything is a function of progress (0..1) and the frame size, so the
 * Player and the exporter draw identical shapes. "u" runs along the travel direction (0 at the start side),
 * "v" runs across it.
 */
export type Direction = NonNullable<TransitionOptions['direction']>;
export type EdgeStyle = NonNullable<TransitionOptions['edge']>;
type Easing = NonNullable<TransitionOptions['easing']>;
export type Point = readonly [number, number];

export type Resolved = {
  direction: Direction;
  edge: EdgeStyle;
  edgeColor: string;
  edgeColor2: string;
  edgeWidth: number;
  waves?: number;
  amplitude?: number;
  centerX: number;
  centerY: number;
  easing: Easing;
};

const DEFAULT_DIRECTION: Record<Transition['kind'], Direction> = {
  wipe: 'right',
  slide: 'left',
  push: 'left',
  wave: 'up',
  iris: 'right',
  fade: 'right',
  zoom: 'right',
  blur: 'right',
  glitch: 'right',
  flip: 'right',
};

export function resolveOptions(kind: Transition['kind'], options: TransitionOptions = {}): Resolved {
  const edgeColor = options.edgeColor ?? '#ffffff';
  return {
    direction: options.direction ?? DEFAULT_DIRECTION[kind],
    edge: options.edge ?? 'none',
    edgeColor,
    edgeColor2: options.edgeColor2 ?? edgeColor,
    edgeWidth: options.edgeWidth ?? 60,
    waves: options.waves,
    amplitude: options.amplitude,
    centerX: options.centerX ?? 0.5,
    centerY: options.centerY ?? 0.5,
    easing: options.easing ?? 'linear',
  };
}

export function ease(easing: Easing, p: number) {
  switch (easing) {
    case 'easeIn':
      return p * p;
    case 'easeOut':
      return 1 - (1 - p) * (1 - p);
    case 'easeInOut':
      return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    default:
      return p;
  }
}

/** Unit vector the edge travels along, in screen coordinates. */
export const TRAVEL: Record<Direction, Point> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

/** Rotation in degrees for a `flip` transition along its travel direction. */
export function flipAngles(direction: Direction, progress: number, incoming: boolean) {
  const angle = 90 * (progress - Number(incoming));
  const [tx, ty] = TRAVEL[direction];
  return {
    rotateX: -ty * angle + 0,
    rotateY: tx * angle + 0,
  };
}

const SAMPLES = 64;
const round = (n: number) => Math.round(n * 100) / 100;

type Frame = { width: number; height: number };

/** Maps (u, v) to pixels: u along the travel direction from its start side, v across it. */
function toPixel(direction: Direction, { width, height }: Frame, u: number, v: number): Point {
  switch (direction) {
    case 'right':
      return [u, v];
    case 'left':
      return [width - u, v];
    case 'down':
      return [v, u];
    case 'up':
      return [v, height - u];
  }
}

const travelLength = (direction: Direction, { width, height }: Frame) =>
  direction === 'left' || direction === 'right' ? width : height;
const crossLength = (direction: Direction, frame: Frame) =>
  travelLength(direction, frame) === frame.width ? frame.height : frame.width;

export type Boundary = {
  /** Closed polygon of the incoming region, in pixels. */
  points: Point[];
  /** Signed distance in pixels from the boundary: positive on the outgoing side. Valid near the boundary. */
  distance: (x: number, y: number) => number;
  /** Extra travel distance so the edge band starts and ends fully off-screen. */
  pad: number;
};

/** True when the edge style draws something that follows the boundary beyond the plain clip. */
export const hasBand = (r: Resolved) => r.edge === 'glow' || r.edge === 'halftone';
export const isWavy = (kind: Transition['kind'], r: Resolved) => kind === 'wave' || r.edge === 'wavy';

/** Defaults: `wave` keeps its original 1.5 crests and 6% amplitude; a `wavy` edge is gentler. */
function waveShape(kind: Transition['kind'], r: Resolved, travel: number, rMax?: number) {
  if (kind === 'wave') return { waves: r.waves ?? 1.5, amplitude: r.amplitude ?? 0.06 * travel };
  if (kind === 'iris') return { waves: r.waves ?? 8, amplitude: r.amplitude ?? 0.03 * (rMax ?? travel) };
  return { waves: r.waves ?? 3, amplitude: r.amplitude ?? 0.05 * travel };
}

/** Linear-travel boundary for `wipe` and `wave`. `progress` is already eased. */
export function lineBoundary(
  kind: Transition['kind'],
  r: Resolved,
  progress: number,
  frame: Frame,
): Boundary {
  const { direction } = r;
  const travel = travelLength(direction, frame);
  const across = crossLength(direction, frame);
  const wavy = isWavy(kind, r);
  const { waves, amplitude } = waveShape(kind, r, travel);
  // The wave kind breathes (zero at both ends, like the original); wavy wipes need room to leave the frame.
  const envelope = kind === 'wave' ? 4 * progress * (1 - progress) : 1;
  const amp = wavy ? amplitude * envelope : 0;
  const pad = r.edge === 'none' || r.edge === 'soft' ? (r.edge === 'soft' ? r.edgeWidth : 0) : r.edgeWidth;
  const margin = pad + (wavy && kind !== 'wave' ? amplitude : 0);
  const position = -margin + progress * (travel + 2 * margin);
  const phase = progress * Math.PI * 2;
  const curve = (v: number) => {
    const u = position - (wavy ? amp * Math.sin((v / across) * waves * Math.PI * 2 + phase) : 0);
    // The original wave clamped to the frame.
    return kind === 'wave' && r.edge === 'none' ? Math.max(0, Math.min(travel, u)) : u;
  };
  const cross = (i: number) => -pad + ((across + 2 * pad) * i) / SAMPLES;
  const far = -2 * (margin + amp) - 10;
  const points: Point[] = [];
  for (let i = 0; i <= SAMPLES; i += 1) {
    const v = cross(i);
    points.push(toPixel(direction, frame, curve(v), v));
  }
  points.push(toPixel(direction, frame, far, cross(SAMPLES)), toPixel(direction, frame, far, cross(0)));
  const distance = (x: number, y: number) => {
    const horizontal = direction === 'left' || direction === 'right';
    const along = horizontal ? x : y;
    const u = direction === 'right' || direction === 'down' ? along : travel - along;
    const v = horizontal ? y : x;
    const h = 0.5;
    const slope = (curve(v + h) - curve(v - h)) / (2 * h);
    return (u - curve(v)) / Math.sqrt(1 + slope * slope);
  };
  return { points: points.map(([x, y]) => [round(x), round(y)] as const), distance, pad };
}

/** Radius the iris needs to cover the frame from its centre. */
export function irisReach(r: Resolved, { width, height }: Frame) {
  const cx = r.centerX * width;
  const cy = r.centerY * height;
  return Math.max(
    Math.hypot(cx, cy),
    Math.hypot(width - cx, cy),
    Math.hypot(cx, height - cy),
    Math.hypot(width - cx, height - cy),
  );
}

/** Circular boundary for `iris`; a `wavy` edge turns the circle into a rosette. */
export function irisBoundary(r: Resolved, progress: number, frame: Frame): Boundary {
  const cx = r.centerX * frame.width;
  const cy = r.centerY * frame.height;
  const reach = irisReach(r, frame);
  const wavy = r.edge === 'wavy';
  const { waves, amplitude } = waveShape('iris', r, reach, reach);
  const pad = r.edge === 'none' ? 0 : r.edgeWidth;
  const margin = pad + (wavy ? amplitude : 0);
  const radius = -margin + progress * (reach + 2 * margin);
  const phase = progress * Math.PI * 2;
  const edgeAt = (angle: number) =>
    Math.max(0, radius + (wavy ? amplitude * Math.sin(angle * Math.round(waves) + phase) : 0));
  const points: Point[] = [];
  for (let i = 0; i < SAMPLES * 2; i += 1) {
    const angle = (i / (SAMPLES * 2)) * Math.PI * 2;
    const rad = edgeAt(angle);
    points.push([round(cx + rad * Math.cos(angle)), round(cy + rad * Math.sin(angle))] as const);
  }
  const distance = (x: number, y: number) => {
    const angle = Math.atan2(y - cy, x - cx);
    const h = 0.01;
    const slope = (edgeAt(angle + h) - edgeAt(angle - h)) / (2 * h * Math.max(1, Math.hypot(x - cx, y - cy)));
    return (Math.hypot(x - cx, y - cy) - edgeAt(angle)) / Math.sqrt(1 + slope * slope);
  };
  return { points, distance, pad };
}

export function pathData(points: readonly Point[]) {
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')} Z`;
}

/** Open polyline along the boundary only (for the glow rim), without the closing corners. */
export function rimData(points: readonly Point[], closed: boolean) {
  const line = closed ? points : points.slice(0, SAMPLES + 1);
  return `${line.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')}${closed ? ' Z' : ''}`;
}

export type Dot = { x: number; y: number; r: number; t: number };

/**
 * A printed-screen band: dots on a fixed staggered grid, bigger at the boundary and shrinking to nothing
 * `edgeWidth` px into the outgoing scene. `t` (0 at the boundary, 1 at the far edge) picks the colour.
 */
export function halftoneDots(boundary: Boundary, r: Resolved, frame: Frame): Dot[] {
  const band = r.edgeWidth;
  if (band <= 0) return [];
  const pitch = Math.max(8, Math.min(28, band / 5));
  const dots: Dot[] = [];
  const rows = Math.ceil(frame.height / pitch) + 1;
  const cols = Math.ceil(frame.width / pitch) + 1;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = (col + (row % 2) / 2) * pitch;
      const y = row * pitch;
      const d = boundary.distance(x, y);
      if (d < 0 || d >= band) continue;
      const t = d / band;
      const radius = (pitch / 2) * 1.05 * (1 - t);
      if (radius >= 0.4) dots.push({ x: round(x), y: round(y), r: round(radius), t });
    }
  }
  return dots;
}

/** Interpolates two #rgb / #rrggbb / #rrggbbaa colours into rgba(). */
export function mixHex(a: string, b: string, t: number) {
  const parse = (hex: string) => {
    const h = hex.slice(1);
    const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
    const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1] as const;
  };
  const [r1, g1, b1, a1] = parse(a);
  const [r2, g2, b2, a2] = parse(b);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return `rgba(${Math.round(mix(r1, r2))},${Math.round(mix(g1, g2))},${Math.round(mix(b1, b2))},${round(mix(a1, a2))})`;
}
