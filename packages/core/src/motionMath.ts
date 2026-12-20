// Pure, zero-dependency, deterministic motion math and choreography utilities.
// Every function is a pure function of its inputs (R2: no Math.random, Date, timers, or global state).

export type StaggerMode = 'forward' | 'reverse' | 'centerOut';

export interface StaggerOptions {
  startFrame: number;
  itemDuration: number;
  staggerFrames: number;
  mode?: StaggerMode;
}

export interface DampedOscillationParams {
  damping: number;
  stiffness: number;
  mass: number;
  initialVelocity?: number;
}

export interface Point2D {
  x: number;
  y: number;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const EPSILON = 1e-6;
const UINT32_MOD = 4294967296;
const UINT32_MAX = 4294967295;
const DEG_TO_RAD = Math.PI / 180;
const BLACK_RGB: Rgb = { r: 0, g: 0, b: 0 };

/**
 * Clamps `value` to the closed interval defined by `min` and `max`.
 * Swaps inverted bounds (`min > max`) and replaces `NaN` with a safe finite bound.
 */
export function clamp(value: number, min: number, max: number): number {
  const safeMin = Number.isNaN(min) ? 0 : min;
  const safeMax = Number.isNaN(max) ? safeMin : max;
  const low = Math.min(safeMin, safeMax);
  const high = Math.max(safeMin, safeMax);
  if (Number.isNaN(value)) return Number.isFinite(low) ? low : 0;
  if (value < low) return low;
  if (value > high) return high;
  return value;
}

/**
 * Remaps `value` from `[inMin, inMax]` to `[outMin, outMax]`.
 * Handles zero-width input ranges and `NaN` safely without ever returning `NaN`.
 */
export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
  clampResult = false,
): number {
  const safeOutMin = Number.isFinite(outMin) ? outMin : 0;
  const safeOutMax = Number.isFinite(outMax) ? outMax : safeOutMin;
  if (Number.isNaN(value) || Number.isNaN(inMin) || Number.isNaN(inMax)) return safeOutMin;
  const span = inMax - inMin;
  if (span === 0 || !Number.isFinite(span)) {
    return value < inMin ? safeOutMin : safeOutMax;
  }
  const rawT = (value - inMin) / span;
  const t = Number.isNaN(rawT) ? 0 : clampResult ? clamp(rawT, 0, 1) : rawT;
  const result = safeOutMin + (safeOutMax - safeOutMin) * t;
  return Number.isNaN(result) ? safeOutMin : result;
}

/**
 * Normalized `[0, 1]` progress of `frame` through `[startFrame, startFrame + durationFrames]`.
 * For zero or negative durations, snaps to `0` before `startFrame` and `1` at or after `startFrame`.
 */
export function progressInRange(frame: number, startFrame: number, durationFrames: number): number {
  if (Number.isNaN(frame) || Number.isNaN(startFrame) || Number.isNaN(durationFrames)) return 0;
  if (durationFrames <= 0) return frame >= startFrame ? 1 : 0;
  if (!Number.isFinite(durationFrames)) return 0;
  return clamp((frame - startFrame) / durationFrames, 0, 1);
}

/**
 * Computes `[0, 1]` progress for item `index` of `count` in a staggered sequence.
 * Supports `'forward'`, `'reverse'`, and `'centerOut'` stagger ordering.
 */
export function staggerProgress(
  frame: number,
  index: number,
  count: number,
  options: StaggerOptions,
): number {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  const safeStagger = Number.isFinite(options.staggerFrames) ? Math.max(0, options.staggerFrames) : 0;
  if (safeCount <= 1) {
    return progressInRange(frame, options.startFrame, options.itemDuration);
  }
  const safeIndex = clamp(index, 0, safeCount - 1);
  const mode = options.mode ?? 'forward';
  let step: number;
  if (mode === 'reverse') {
    step = safeCount - 1 - safeIndex;
  } else if (mode === 'centerOut') {
    const center = (safeCount - 1) / 2;
    step = Math.floor(Math.abs(safeIndex - center));
  } else {
    step = safeIndex;
  }
  const itemStart = options.startFrame + step * safeStagger;
  return progressInRange(frame, itemStart, options.itemDuration);
}

/**
 * Creates a deterministic Mulberry32 PRNG returning floats in `[0, 1)`.
 */
export function seededPrng(seed: number): () => number {
  let state = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_MOD;
  };
}

function hashGrid1D(n: number, seed: number): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177) | 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h / UINT32_MAX) * 2 - 1;
}

/**
 * Smooth deterministic 1D value noise in `[-1, 1]` using quintic smoothstep interpolation.
 */
export function seededNoise1D(x: number, seed = 0): number {
  if (!Number.isFinite(x)) return 0;
  const safeSeed = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  const i0 = Math.floor(x);
  const f = x - i0;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const v0 = hashGrid1D(i0, safeSeed);
  const v1 = hashGrid1D(i0 + 1, safeSeed);
  return v0 + (v1 - v0) * u;
}

function parseHexColor(hex: string): Rgb {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = Number.parseInt(`${cleaned[0]}${cleaned[0]}`, 16);
    const g = Number.parseInt(`${cleaned[1]}${cleaned[1]}`, 16);
    const b = Number.parseInt(`${cleaned[2]}${cleaned[2]}`, 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }
  return BLACK_RGB;
}

function byteToHex(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0');
}

function formatHexColor(rgb: Rgb): string {
  return `#${byteToHex(rgb.r)}${byteToHex(rgb.g)}${byteToHex(rgb.b)}`;
}

function srgbToLinear(channel: number): number {
  const c = clamp(channel, 0, 1);
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  const c = clamp(channel, 0, 1);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

/**
 * Gamma-aware (linear-light RGB) interpolation between two hex colors.
 * Supports 3-digit and 6-digit hex strings with or without a leading `#`.
 */
export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  const u = Number.isNaN(t) ? 0 : clamp(t, 0, 1);
  if (u <= 0) return formatHexColor(a);
  if (u >= 1) return formatHexColor(b);

  const r = linearToSrgb(srgbToLinear(a.r / 255) + (srgbToLinear(b.r / 255) - srgbToLinear(a.r / 255)) * u);
  const g = linearToSrgb(srgbToLinear(a.g / 255) + (srgbToLinear(b.g / 255) - srgbToLinear(a.g / 255)) * u);
  const bl = linearToSrgb(srgbToLinear(a.b / 255) + (srgbToLinear(b.b / 255) - srgbToLinear(a.b / 255)) * u);

  return formatHexColor({ r: r * 255, g: g * 255, b: bl * 255 });
}

/**
 * Samples a multi-stop hex color gradient evenly across `[0, 1]`.
 */
export function sampleColorRamp(stops: readonly string[], t: number): string {
  const first = stops[0];
  if (first === undefined) return '#000000';
  if (stops.length === 1) return formatHexColor(parseHexColor(first));

  const u = Number.isNaN(t) ? 0 : clamp(t, 0, 1);
  const scaled = u * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const stopA = stops[index] ?? first;
  const stopB = stops[index + 1] ?? stopA;
  return lerpHexColor(stopA, stopB, scaled - index);
}

/**
 * Analytical closed-form step response of a damped harmonic oscillator moving from `0` to `1`.
 * Handles underdamped, critically damped, and overdamped regimes in `O(1)` time with zero drift.
 */
export function evalDampedOscillation(tSec: number, params: DampedOscillationParams): number {
  if (Number.isNaN(tSec) || tSec <= 0) return 0;

  const mass = Number.isFinite(params.mass) && params.mass > 0 ? params.mass : 1;
  const stiffness = Number.isFinite(params.stiffness) && params.stiffness >= 0 ? params.stiffness : 0;
  const damping = Number.isFinite(params.damping) && params.damping >= 0 ? params.damping : 0;
  const v0 =
    params.initialVelocity !== undefined && Number.isFinite(params.initialVelocity)
      ? params.initialVelocity
      : 0;

  if (!Number.isFinite(tSec)) return stiffness > 0 ? 1 : 0;

  if (stiffness === 0) {
    if (damping === 0) return v0 * tSec;
    return ((v0 * mass) / damping) * (1 - Math.exp(-(damping / mass) * tSec));
  }

  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  let result: number;

  if (zeta < 1 - EPSILON) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * tSec);
    const sinCoeff = (v0 - zeta * omega0) / omegaD;
    result = 1 + envelope * (-Math.cos(omegaD * tSec) + sinCoeff * Math.sin(omegaD * tSec));
  } else if (Math.abs(zeta - 1) <= EPSILON) {
    const envelope = Math.exp(-omega0 * tSec);
    result = 1 + envelope * (-1 + (v0 - omega0) * tSec);
  } else {
    const rootTerm = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega0 / (zeta + rootTerm);
    const r2 = -omega0 * (zeta + rootTerm);
    const a = (v0 + r2) / (r1 - r2);
    const b = -1 - a;
    result = 1 + a * Math.exp(r1 * tSec) + b * Math.exp(r2 * tSec);
  }

  return Number.isFinite(result) ? result : 1;
}

/**
 * Evaluates a 2D cubic Bezier curve at `t` (clamped to `[0, 1]`).
 */
export function sampleCubicBezierPoint(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number,
): Point2D {
  const u = Number.isNaN(t) ? 0 : clamp(t, 0, 1);
  const inv = 1 - u;
  const inv2 = inv * inv;
  const u2 = u * u;
  const b0 = inv2 * inv;
  const b1 = 3 * inv2 * u;
  const b2 = 3 * inv * u2;
  const b3 = u2 * u;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

/**
 * Samples `steps` evenly spaced points along a circular arc from `startDeg` to `endDeg` (inclusive).
 */
export function sampleArcPoints(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  steps: number,
): Point2D[] {
  const count = Number.isFinite(steps) && steps > 0 ? Math.floor(steps) : 0;
  if (count === 0) return [];
  const safeCx = Number.isFinite(cx) ? cx : 0;
  const safeCy = Number.isFinite(cy) ? cy : 0;
  const safeR = Number.isFinite(r) ? Math.max(0, r) : 0;
  const safeStart = Number.isFinite(startDeg) ? startDeg : 0;
  const safeEnd = Number.isFinite(endDeg) ? endDeg : safeStart;

  const points: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const rad = (safeStart + (safeEnd - safeStart) * t) * DEG_TO_RAD;
    points.push({
      x: safeCx + safeR * Math.cos(rad),
      y: safeCy + safeR * Math.sin(rad),
    });
  }
  return points;
}
