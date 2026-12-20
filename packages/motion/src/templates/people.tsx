/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
// Shared pieces of the People templates: timing helpers (pure functions of the frame) and the tile and waveform
// drawings. No timers, CSS animation or randomness beyond a seeded hash, so preview and export match.
import type { CSSProperties } from 'react';
import { Img } from 'remotion';

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInCubic = (t: number) => t ** 3;
const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Ease-out with overshoot: 0 at t=0, about 1.1 near t=0.6, exactly 1 at t=1. */
export function easeOutBack(t: number, overshoot = 2.2): number {
  const u = clamp01(t) - 1;
  return 1 + (overshoot + 1) * u ** 3 + overshoot * u ** 2;
}

export type Motion = { scale: number; opacity: number; dx: number; dy: number; rotate: number };

export const REST: Motion = { scale: 1, opacity: 1, dx: 0, dy: 0, rotate: 0 };

/** Entrance transform at a frame. `size` is the tile size in px (rise travels 0.4 x size). */
export function enterMotion(
  frame: number,
  mode: string,
  start: number,
  frames: number,
  size: number,
): Motion {
  if (mode === 'none') return REST;
  const t = clamp01((frame - start) / Math.max(1, frames));
  if (mode === 'pop') return { ...REST, scale: easeOutBack(t), opacity: clamp01(t * 6) };
  if (mode === 'fade') return { ...REST, opacity: t };
  if (mode === 'rise') return { ...REST, opacity: easeOutCubic(t), dy: (1 - easeOutCubic(t)) * size * 0.4 };
  return REST;
}

/**
 * Exit transform at a frame. `fall` drops with constant gravity (distance grows with the square of the time) to
 * `fallDistance` px below the start, with a slight spin; fade and shrink end fully hidden.
 */
export function exitMotion(
  frame: number,
  mode: string,
  start: number,
  frames: number,
  fallDistance: number,
): Motion {
  if (mode === 'none' || frame < start) return REST;
  const t = clamp01((frame - start) / Math.max(1, frames));
  if (mode === 'fall') return { ...REST, dy: fallDistance * t * t, rotate: 14 * t * t };
  if (mode === 'fade') return { ...REST, opacity: 1 - t };
  if (mode === 'shrink') return { ...REST, scale: 1 - easeInCubic(t), opacity: 1 - clamp01((t - 0.7) / 0.3) };
  return REST;
}

/** Gentle vertical bob in px, a sine of the frame. */
export const idleBob = (frame: number, amount: number) => Math.sin(frame * 0.09) * amount;

const hash = (seed: number, i: number, k: number) => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + k * 37.719) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Bar heights (each 0..1) of a speech waveform at a frame, smooth value noise per bar, taller in the middle.
 * Returns `level` (0..1): how active the waveform is, ramping over 6 frames at both ends of the window.
 * `frames` 0 means active until the end of the clip.
 */
export function speechBars(
  count: number,
  frame: number,
  start: number,
  frames: number,
  seed: number,
  speed = 1,
  amplitude = 1,
): { heights: number[]; level: number } {
  const ramp = 6;
  const into = frame - start;
  const end = frames > 0 ? frames : Number.POSITIVE_INFINITY;
  const level =
    into < 0 || into > end + ramp
      ? 0
      : Math.min(clamp01((into + 1) / ramp), clamp01((end + ramp - into) / ramp));
  const n = Math.max(1, Math.floor(count));
  const pos = (Math.max(0, into) * Math.max(0.1, speed)) / 4;
  const k = Math.floor(pos);
  const f = smoothstep(pos - k);
  const heights = Array.from({ length: n }, (_, i) => {
    const edge = n > 1 ? Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) : 0;
    const wave = hash(seed, i, k) * (1 - f) + hash(seed, i, k + 1) * f;
    return clamp01((0.18 + wave * 0.82) * (1 - 0.35 * edge) * amplitude) * level;
  });
  return { heights, level };
}

/** Initials as drawn in a tile: letters only, upper case, at most 3. */
export const initialsOf = (value: string) => value.trim().slice(0, 3).toUpperCase();

/** Corner radius in px of a tile of `size` for a shape name. */
export function tileRadius(shape: string, size: number, cornerRadius: number): number {
  if (shape === 'circle') return size / 2;
  if (shape === 'square') return 0;
  return Math.min(Math.max(0, cornerRadius), size / 2);
}

export const shadowFor = (size: number, amount: number) =>
  amount <= 0
    ? 'none'
    : `0 ${size * 0.05}px ${size * 0.14}px rgba(0, 0, 0, ${0.38 * amount}), 0 ${size * 0.012}px ${size * 0.03}px rgba(0, 0, 0, ${0.22 * amount})`;

/** One square tile: the image (cropped to fill) or coloured initials, with border and shadow. */
export function Tile(p: {
  size: number;
  radius: number;
  border: number;
  borderColor: string;
  shadow: number;
  src?: string;
  initials: string;
  color: string;
  textColor: string;
  fontStack: string;
  fontSize?: number;
  style?: CSSProperties;
  testId?: string;
}) {
  return (
    <div
      data-testid={p.testId}
      style={{
        width: p.size,
        height: p.size,
        boxSizing: 'border-box',
        borderRadius: p.radius,
        border: `${p.border}px solid ${p.borderColor}`,
        boxShadow: shadowFor(p.size, p.shadow),
        background: p.color,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: p.textColor,
        fontFamily: p.fontStack,
        fontWeight: 700,
        fontSize: p.fontSize ?? p.size * 0.38,
        letterSpacing: '0.02em',
        lineHeight: 1,
        ...p.style,
      }}
    >
      {p.src ? (
        <Img src={p.src} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        p.initials
      )}
    </div>
  );
}

/** A row of rounded bars, vertically centred. `heights` are 0..1 fractions of `height`. */
export function Bars(p: {
  heights: number[];
  barWidth: number;
  gap: number;
  height: number;
  colorFrom: string;
  colorTo: string;
  /** Minimum bar height in px (a dot of the bar width when at rest). */
  rest?: number;
  testId?: string;
}) {
  return (
    <div
      data-testid={p.testId}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: p.gap,
        height: p.height,
      }}
    >
      {p.heights.map((h, i) => (
        <div
          key={i}
          style={{
            width: p.barWidth,
            height: Math.max(p.rest ?? p.barWidth, h * p.height),
            borderRadius: p.barWidth / 2,
            background: `linear-gradient(180deg, ${p.colorFrom}, ${p.colorTo})`,
          }}
        />
      ))}
    </div>
  );
}
