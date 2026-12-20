// Pure frame-driven physics and deterministic motion helpers.
// R2: zero timers, zero Date, zero Math.random. Identical output at any arbitrary seek frame.
import { EASE, type Easing, type SpringParameters } from '@motion-studio/core';

/** Configuration for the analytical damped harmonic oscillator solver. */
export interface SpringConfig extends Partial<SpringParameters> {
  /** Frames per second used to convert frame deltas into seconds (default 30). */
  readonly fps?: number;
  /** Delay in frames before motion starts (default 0). */
  readonly delay?: number;
  /** Initial value at or before `delay` (default 0). */
  readonly from?: number;
  /** Target equilibrium value (default 1). */
  readonly to?: number;
  /** Initial velocity in units per second (default 0). */
  readonly velocity?: number;
  /** When true, clamps the output strictly within `[min(from, to), max(from, to)]` (default false). */
  readonly clamp?: boolean;
}

/** Named spring presets ready to spread into `springProgress` or `staggerProgress`. */
export const SPRING_PRESETS = {
  snappy: { stiffness: 320, damping: 26, mass: 0.9 },
  bouncy: { stiffness: 260, damping: 14, mass: 1 },
  smooth: { stiffness: 160, damping: 24, mass: 1 },
  gentle: { stiffness: 100, damping: 20, mass: 1 },
  heavy: { stiffness: 120, damping: 28, mass: 2 },
  whip: { stiffness: 480, damping: 32, mass: 0.8 },
  pop: { stiffness: 400, damping: 16, mass: 0.9 },
  settle: { stiffness: 200, damping: 30, mass: 1 },
} as const satisfies Record<string, SpringParameters>;

export type SpringPresetName = keyof typeof SPRING_PRESETS;

const DAMPING_EPS = 1e-6;

/**
 * Exact analytical solution of the damped harmonic oscillator `m*x'' + c*x' + k*(x - to) = 0`.
 * Handles underdamped, critically damped, and overdamped regimes with zero iterative drift.
 */
export function springProgress(frame: number, config: SpringConfig = {}): number {
  const {
    fps = 30,
    stiffness = 180,
    damping = 20,
    mass = 1,
    delay = 0,
    from = 0,
    to = 1,
    velocity = 0,
    clamp = false,
  } = config;

  if (!Number.isFinite(frame) || frame <= delay) return from;
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(stiffness) || stiffness <= 0 || mass <= 0) {
    return from;
  }

  const c = Math.max(0, damping);
  const t = (frame - delay) / fps;
  const u0 = from - to;
  const v0 = velocity;

  if (u0 === 0 && v0 === 0) return to;

  const w0 = Math.sqrt(stiffness / mass);
  const zeta = c / (2 * Math.sqrt(stiffness * mass));

  let displacement: number;
  if (zeta < 1 - DAMPING_EPS) {
    // Underdamped: decays exponentially while oscillating around equilibrium.
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * w0 * t);
    displacement = decay * (u0 * Math.cos(wd * t) + ((v0 + zeta * w0 * u0) / wd) * Math.sin(wd * t));
  } else if (zeta <= 1 + DAMPING_EPS) {
    // Critically damped: fastest non-oscillating return to equilibrium.
    const decay = Math.exp(-w0 * t);
    displacement = decay * (u0 + (v0 + w0 * u0) * t);
  } else {
    // Overdamped: sum of two decaying real exponentials.
    const disc = Math.sqrt(zeta * zeta - 1);
    const r1 = -w0 * (zeta - disc);
    const r2 = -w0 * (zeta + disc);
    const a = (v0 - r2 * u0) / (r1 - r2);
    const b = u0 - a;
    displacement = a * Math.exp(r1 * t) + b * Math.exp(r2 * t);
  }

  const value = to + displacement;
  if (!clamp) return value;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return Math.min(hi, Math.max(lo, value));
}

/**
 * Estimates the number of frames from frame 0 until a unit spring (`from=0, to=1`) settles
 * within `threshold` of its target and remains settled thereafter (includes any `delay`).
 */
export function springSettleFrames(config: SpringConfig = {}, threshold = 0.002): number {
  const fps = config.fps ?? 30;
  const stiffness = config.stiffness ?? 180;
  const damping = Math.max(0, config.damping ?? 20);
  const mass = config.mass ?? 1;
  const delay = Math.max(0, config.delay ?? 0);
  const velocity = config.velocity ?? 0;

  if (fps <= 0 || stiffness <= 0 || mass <= 0 || threshold <= 0) return Math.ceil(delay);

  const eps = Math.abs(threshold);
  const maxFrames = Math.min(Math.ceil(fps * 30), 1800);
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const decayRate = zeta < 1 ? zeta * w0 : w0 * (zeta - Math.sqrt(Math.max(0, zeta * zeta - 1)));

  // For underdamped springs, confirm an entire oscillation window stays inside threshold
  // so a zero-crossing is never mistaken for settling.
  const holdFrames =
    zeta < 1 && zeta > 0
      ? Math.max(12, Math.ceil((2 * Math.PI * fps) / (w0 * Math.sqrt(1 - zeta * zeta))))
      : 6;

  // Undamped springs never settle.
  if (decayRate <= 0) return maxFrames + Math.ceil(delay);

  const normalized: SpringConfig = {
    fps,
    stiffness,
    damping,
    mass,
    delay: 0,
    from: 0,
    to: 1,
    velocity,
    clamp: false,
  };

  let consecutiveInside = 0;
  let lastOutside = 0;
  for (let f = 1; f <= maxFrames; f++) {
    const val = springProgress(f, normalized);
    if (Math.abs(val - 1) <= eps) {
      consecutiveInside++;
      if (consecutiveInside >= holdFrames) {
        return Math.ceil(delay) + lastOutside + 1;
      }
    } else {
      consecutiveInside = 0;
      lastOutside = f;
    }
  }
  return Math.ceil(delay) + maxFrames;
}

/** Order in which staggered items enter relative to their array index. */
export type StaggerDirection = 'forward' | 'reverse' | 'center' | 'edges';

/** Easing curve accepted by `staggerProgress` and `interpolateRange`. */
export type Curve = Easing | ((t: number) => number);

export interface StaggerOptions extends SpringConfig {
  /** Total number of items in the group (defaults to `index + 1`). */
  readonly count?: number;
  /** Frames between consecutive stagger steps (default 4). */
  readonly stagger?: number;
  /** Entry order across the group (default `'forward'`). */
  readonly direction?: StaggerDirection;
  /** Optional easing curve; when supplied, uses duration-based easing instead of spring physics. */
  readonly ease?: Curve;
  /** Duration in frames when `ease` is supplied (default 15). */
  readonly duration?: number;
}

function cubicBezierSolver(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const bx = (t: number) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3;
  const by = (t: number) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (bx(mid) < x) lo = mid;
      else hi = mid;
    }
    return by((lo + hi) / 2);
  };
}

function resolveCurve(curve: Curve | undefined): (t: number) => number {
  if (typeof curve === 'function') return curve;
  if (curve === undefined || curve === 'linear') return (t) => t;
  if (curve === 'hold') return (t) => (t >= 1 ? 1 : 0);
  if (typeof curve === 'string') return EASE[curve] ?? ((t) => t);
  return cubicBezierSolver(...curve.bezier);
}

/**
 * Computes staggered spring (or eased) progress for item `index` in a group.
 * Supports `'forward'`, `'reverse'`, `'center'` (middle first), and `'edges'` (outer first).
 */
export function staggerProgress(frame: number, index: number, opts: StaggerOptions = {}): number {
  const {
    count = Math.max(1, index + 1),
    stagger = 4,
    direction = 'forward',
    delay = 0,
    ease,
    duration = 15,
    from = 0,
    to = 1,
    clamp = false,
  } = opts;

  const safeCount = Math.max(1, Math.floor(count));
  const clampedIndex = Math.min(safeCount - 1, Math.max(0, index));
  const mid = (safeCount - 1) / 2;

  let order: number;
  switch (direction) {
    case 'reverse':
      order = safeCount - 1 - clampedIndex;
      break;
    case 'center':
      order = Math.abs(clampedIndex - mid);
      break;
    case 'edges':
      order = mid - Math.abs(clampedIndex - mid);
      break;
    default:
      order = clampedIndex;
      break;
  }

  const itemDelay = delay + order * stagger;
  if (ease !== undefined) {
    if (frame <= itemDelay) return from;
    const rawT = duration <= 0 ? 1 : Math.min(1, Math.max(0, (frame - itemDelay) / duration));
    const eased = resolveCurve(ease)(rawT);
    const value = from + (to - from) * eased;
    if (!clamp) return value;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    return Math.min(hi, Math.max(lo, value));
  }

  return springProgress(frame, { ...opts, delay: itemDelay });
}

export type ExtrapolationMode = 'clamp' | 'extend' | 'identity';

export interface InterpolateRangeOptions {
  /** Easing curve applied to each segment (default `'linear'`). */
  readonly ease?: Curve;
  /** Behavior when `frame < inputRange[0]` (default `'clamp'`). */
  readonly extrapolateLeft?: ExtrapolationMode;
  /** Behavior when `frame > inputRange[inputRange.length - 1]` (default `'clamp'`). */
  readonly extrapolateRight?: ExtrapolationMode;
}

/**
 * Multi-stop interpolation mapping `frame` across monotonically increasing `inputRange` stops
 * to corresponding `outputRange` values, clamped by default with easing/bezier/overshoot support.
 */
export function interpolateRange(
  frame: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  opts: InterpolateRangeOptions = {},
): number {
  const len = inputRange.length;
  if (len < 2 || len !== outputRange.length) {
    throw new Error('interpolateRange requires matching inputRange and outputRange of length >= 2');
  }

  const { ease, extrapolateLeft = 'clamp', extrapolateRight = 'clamp' } = opts;
  const curve = resolveCurve(ease);
  const firstIn = inputRange[0] as number;
  const firstOut = outputRange[0] as number;
  const lastIn = inputRange[len - 1] as number;
  const lastOut = outputRange[len - 1] as number;

  if (frame <= firstIn) {
    if (extrapolateLeft === 'identity') return frame;
    if (extrapolateLeft === 'extend') {
      const nextIn = inputRange[1] as number;
      const nextOut = outputRange[1] as number;
      const span = nextIn - firstIn;
      return span === 0 ? firstOut : firstOut + ((frame - firstIn) / span) * (nextOut - firstOut);
    }
    return firstOut;
  }

  if (frame >= lastIn) {
    if (extrapolateRight === 'identity') return frame;
    if (extrapolateRight === 'extend') {
      const prevIn = inputRange[len - 2] as number;
      const prevOut = outputRange[len - 2] as number;
      const span = lastIn - prevIn;
      return span === 0 ? lastOut : lastOut + ((frame - lastIn) / span) * (lastOut - prevOut);
    }
    return lastOut;
  }

  for (let i = 0; i < len - 1; i++) {
    const inA = inputRange[i] as number;
    const inB = inputRange[i + 1] as number;
    if (frame >= inA && frame <= inB) {
      const outA = outputRange[i] as number;
      const outB = outputRange[i + 1] as number;
      const span = inB - inA;
      const t = span === 0 ? 1 : (frame - inA) / span;
      return outA + (outB - outA) * curve(t);
    }
  }

  return lastOut;
}

/**
 * Deterministic Mulberry32-based PRNG returning a float in `[0, 1)`.
 * Safe for hand-drawn boil, particles, and grain offsets without `Math.random()`.
 */
export function seededNoise(seed: number, index: number): number {
  let state = (Math.imul(Math.trunc(seed), 0x9e3779b1) ^ Math.imul(Math.trunc(index), 0x85ebca6b)) >>> 0;
  state = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export type WaveShape = 'sine' | 'triangle' | 'bounce';

/**
 * Pure frame-driven periodic oscillator.
 * - `'sine'` and `'triangle'` oscillate in `[-1, 1]`.
 * - `'bounce'` oscillates in `[0, 1]` (`|sin|`).
 */
export function waveOsc(
  frame: number,
  fps: number,
  freqHz: number,
  phase = 0,
  shape: WaveShape = 'sine',
): number {
  const t = fps > 0 ? frame / fps : 0;
  const angle = 2 * Math.PI * freqHz * t + phase;
  if (shape === 'bounce') return Math.abs(Math.sin(angle));
  if (shape === 'triangle') {
    const cycle = (((freqHz * t + phase / (2 * Math.PI)) % 1) + 1) % 1;
    if (cycle < 0.25) return cycle * 4;
    if (cycle < 0.75) return 2 - cycle * 4;
    return cycle * 4 - 4;
  }
  return Math.sin(angle);
}
