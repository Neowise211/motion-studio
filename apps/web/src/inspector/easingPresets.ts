import { type Easing, type Key, keysValueAt } from '@motion-studio/core';

export type BezierTuple = readonly [number, number, number, number];
export type MutableBezierTuple = [number, number, number, number];

export interface EasingPreset {
  id: string;
  label: string;
  description: string;
  easing: Easing;
  /** Equivalent or seed cubic-bezier control points [x1, y1, x2, y2] for interactive handle drags. */
  bezier: BezierTuple;
  group: 'standard' | 'expressive' | 'physics';
}

export const BEZIER_X_MIN = 0;
export const BEZIER_X_MAX = 1;
export const BEZIER_Y_MIN = -0.6;
export const BEZIER_Y_MAX = 1.6;

/** Curated easing presets mapped cleanly to `@motion-studio/core` `Easing` values. */
export const EASING_PRESETS: readonly EasingPreset[] = [
  {
    id: 'linear',
    label: 'Linear',
    description: 'Constant speed from start to end.',
    easing: 'linear',
    bezier: [0, 0, 1, 1],
    group: 'standard',
  },
  {
    id: 'hold',
    label: 'Hold',
    description: 'Holds the value flat until the next keyframe.',
    easing: 'hold',
    bezier: [0, 0, 0, 1],
    group: 'standard',
  },
  {
    id: 'smoothOut',
    label: 'Smooth Out',
    description: 'Starts quickly and decelerates smoothly.',
    easing: 'easeOut',
    bezier: [0.33, 1, 0.67, 1],
    group: 'standard',
  },
  {
    id: 'smoothInOut',
    label: 'Smooth In-Out',
    description: 'Accelerates gently, then eases softly into place.',
    easing: 'easeInOut',
    bezier: [0.65, 0, 0.35, 1],
    group: 'standard',
  },
  {
    id: 'snappyExpo',
    label: 'Snappy Expo',
    description: 'Fast launch with a crisp exponential settle.',
    easing: { bezier: [0.16, 1, 0.3, 1] },
    bezier: [0.16, 1, 0.3, 1],
    group: 'standard',
  },
  {
    id: 'anticipate',
    label: 'Anticipate',
    description: 'Pulls slightly backward before moving forward.',
    easing: 'backIn',
    bezier: [0.36, 0, 0.66, -0.56],
    group: 'expressive',
  },
  {
    id: 'overshootBack',
    label: 'Overshoot Back',
    description: 'Passes the target briefly, then settles back.',
    easing: 'backOut',
    bezier: [0.34, 1.56, 0.64, 1],
    group: 'expressive',
  },
  {
    id: 'elasticRing',
    label: 'Elastic Ring',
    description: 'Springs past the target and oscillates to rest.',
    easing: 'elasticOut',
    bezier: [0.22, 1.45, 0.36, 1],
    group: 'physics',
  },
  {
    id: 'bounceLand',
    label: 'Bounce Land',
    description: 'Impacts and rebounds like a falling ball.',
    easing: 'bounceOut',
    bezier: [0.34, 1.15, 0.64, 1],
    group: 'physics',
  },
];

const NAMED_LABELS: Record<string, string> = {
  linear: 'Linear',
  hold: 'Hold',
  easeIn: 'Ease In',
  easeOut: 'Smooth Out',
  easeInOut: 'Smooth In-Out',
  backIn: 'Anticipate',
  backOut: 'Overshoot Back',
  backInOut: 'Back In-Out',
  elasticOut: 'Elastic Ring',
  bounceOut: 'Bounce Land',
};

const NAMED_BEZIER_SEEDS: Record<string, BezierTuple> = {
  linear: [0, 0, 1, 1],
  hold: [0, 0, 0, 1],
  easeIn: [0.33, 0, 0.67, 0],
  easeOut: [0.33, 1, 0.67, 1],
  easeInOut: [0.65, 0, 0.35, 1],
  backIn: [0.36, 0, 0.66, -0.56],
  backOut: [0.34, 1.56, 0.64, 1],
  backInOut: [0.68, -0.55, 0.27, 1.55],
  elasticOut: [0.22, 1.45, 0.36, 1],
  bounceOut: [0.34, 1.15, 0.64, 1],
};

const roundTo = (v: number, digits: number): number => {
  const scale = 10 ** digits;
  const rounded = Math.round(v * scale) / scale;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** Clamp a cubic-bezier tuple to valid editor bounds: x in [0, 1], y in [-0.6, 1.6]. */
export function clampBezier(bezier: BezierTuple, digits = 3): MutableBezierTuple {
  const [x1, y1, x2, y2] = bezier;
  const cx = (v: number) => roundTo(Math.min(BEZIER_X_MAX, Math.max(BEZIER_X_MIN, v)), digits);
  const cy = (v: number) => roundTo(Math.min(BEZIER_Y_MAX, Math.max(BEZIER_Y_MIN, v)), digits);
  return [cx(x1), cy(y1), cx(x2), cy(y2)];
}

/** True when two `Easing` values represent the same curve (with small float tolerance for bezier). */
export function easingsEqual(a: Easing, b: Easing): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (typeof a === 'object' && typeof b === 'object') {
    return a.bezier.every((v, i) => Math.abs(v - (b.bezier[i] ?? 0)) < 0.0015);
  }
  return false;
}

/** Match an easing value to one of the curated presets, if any. */
export function findPresetForEasing(ease: Easing): EasingPreset | undefined {
  return EASING_PRESETS.find((preset) => easingsEqual(preset.easing, ease));
}

/** Return a concise human-readable label for any `@motion-studio/core` `Easing`. */
export function easingLabel(ease: Easing): string {
  const preset = findPresetForEasing(ease);
  if (preset) return preset.label;
  if (typeof ease === 'string') return NAMED_LABELS[ease] ?? ease;
  const [x1, y1, x2, y2] = ease.bezier.map((n) => roundTo(n, 2));
  return `Bezier (${x1}, ${y1}, ${x2}, ${y2})`;
}

/** Return an exact bezier tuple if `ease` is cubic-bezier, else a seed tuple matching the curve shape. */
export function easingToBezier(ease: Easing): MutableBezierTuple {
  if (typeof ease === 'object') return [...ease.bezier];
  const seed = NAMED_BEZIER_SEEDS[ease] ?? [0, 0, 1, 1];
  return [seed[0], seed[1], seed[2], seed[3]];
}

const EVAL_SPAN = 1000;

/**
 * Evaluate any `@motion-studio/core` `Easing` at normalized progress `x` in `[0, 1]`.
 * Delegates directly to `@motion-studio/core`'s `keysValueAt` so preview curves match export frame for frame.
 */
export function evalEasing(ease: Easing, x: number): number {
  if (x <= 0) return 0;
  if (ease === 'hold') return 0;
  if (x >= 1) return 1;
  return keysValueAt(
    [
      { at: 0, value: 0, ease },
      { at: EVAL_SPAN, value: 1, ease: 'linear' },
    ],
    0,
    x * EVAL_SPAN,
  );
}

/** Sample min/max output range for an easing curve (always includes `[0, 1]`). */
export function sampleEasingBounds(ease: Easing, samples = 64): { min: number; max: number } {
  let min = 0;
  let max = 1;
  if (ease === 'linear' || ease === 'hold') return { min, max };
  for (let i = 1; i < samples; i++) {
    const y = evalEasing(ease, i / samples);
    if (y < min) min = y;
    if (y > max) max = y;
  }
  return { min, max };
}

/** True when an easing curve travels outside `[0, 1]` (anticipation or overshoot). */
export function isOvershootEasing(ease: Easing): boolean {
  const { min, max } = sampleEasingBounds(ease, 64);
  return min < -0.005 || max > 1.005;
}

export interface SamplePathOptions {
  width: number;
  height: number;
  padX?: number;
  padY?: number;
  minY?: number;
  maxY?: number;
  samples?: number;
}

const fmt = (n: number): string => roundTo(n, 2).toString();

/** Build an SVG path `d` string for a normalized easing curve across `[0, 1]`. */
export function sampleEasingPath(ease: Easing, options: SamplePathOptions): string {
  const { width, height, padX = 0, padY = 0, minY = 0, maxY = 1, samples = 64 } = options;
  const innerW = Math.max(1, width - padX * 2);
  const innerH = Math.max(1, height - padY * 2);
  const spanY = Math.max(1e-6, maxY - minY);
  const toX = (t: number) => padX + t * innerW;
  const toY = (v: number) => padY + (1 - (v - minY) / spanY) * innerH;

  if (ease === 'hold') {
    return `M ${fmt(toX(0))} ${fmt(toY(0))} L ${fmt(toX(1))} ${fmt(toY(0))} L ${fmt(toX(1))} ${fmt(toY(1))}`;
  }
  if (ease === 'linear') {
    return `M ${fmt(toX(0))} ${fmt(toY(0))} L ${fmt(toX(1))} ${fmt(toY(1))}`;
  }
  const steps = Math.max(8, samples);
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const v = evalEasing(ease, t);
    parts.push(`${i === 0 ? 'M' : 'L'} ${fmt(toX(t))} ${fmt(toY(v))}`);
  }
  return parts.join(' ');
}

/**
 * Sample an interpolated SVG path segment between two consecutive keyframes using `keysValueAt`.
 * Handles `hold` as a crisp step transition at `b.at`.
 */
export function sampleKeySegmentPath(
  a: Key,
  b: Key,
  mapX: (frame: number) => number,
  mapY: (value: number) => number,
  samples = 56,
): string {
  const x0 = mapX(a.at);
  const y0 = mapY(a.value);
  const x1 = mapX(b.at);
  const y1 = mapY(b.value);
  if (b.at <= a.at) return `M ${fmt(x0)} ${fmt(y0)}`;
  if (a.ease === 'hold') {
    return `M ${fmt(x0)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y1)}`;
  }
  if (a.ease === 'linear') {
    return `M ${fmt(x0)} ${fmt(y0)} L ${fmt(x1)} ${fmt(y1)}`;
  }
  const pair: readonly Key[] = [a, b];
  const steps = Math.max(8, samples);
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const frame = i === steps ? b.at : a.at + ((b.at - a.at) * i) / steps;
    const value = i === steps ? b.value : keysValueAt(pair, a.value, frame);
    parts.push(`${i === 0 ? 'M' : 'L'} ${fmt(mapX(frame))} ${fmt(mapY(value))}`);
  }
  return parts.join(' ');
}

/** Compute the value extrema across a segment including overshoot peaks/dips. */
export function sampleKeySegmentBounds(a: Key, b: Key, samples = 48): { min: number; max: number } {
  let min = Math.min(a.value, b.value);
  let max = Math.max(a.value, b.value);
  if (a.ease === 'linear' || a.ease === 'hold' || b.at <= a.at) return { min, max };
  const pair: readonly Key[] = [a, b];
  for (let i = 1; i < samples; i++) {
    const frame = a.at + ((b.at - a.at) * i) / samples;
    const v = keysValueAt(pair, a.value, frame);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}
