// Pure geometry, colour and timing helpers for posterArt, cropMarks and shape. No React, no clocks, no randomness
// except a seeded hash, so the Player and the export draw the same pixels for the same frame.

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const easeOutCubic = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;

/** 0..1 progress of a window that starts at `start` and lasts `frames` frames. */
export function windowProgress(frame: number, start: number, frames: number): number {
  return clamp((frame - start) / Math.max(1, frames), 0, 1);
}

/** Deterministic hash in [0, 1) of a seed and an index. */
export function hash01(seed: number, index: number, salt = 0): number {
  const x = Math.sin(seed * 12.9898 + index * 78.233 + salt * 37.719) * 43758.5453;
  return x - Math.floor(x);
}

function parseHex(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((v) =>
      Math.round(clamp(v, 0, 255))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** Linear colour mix of two `#rrggbb` colours; t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const k = clamp(t, 0, 1);
  return toHex([x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]);
}

/** Three-stop gradient colour at t (0 = a, 0.5 = b, 1 = c). */
export function mix3(a: string, b: string, c: string, t: number): string {
  return t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2);
}

export type Pt = [number, number];
const polar = (r: number, angle: number): Pt => [r * Math.cos(angle), r * Math.sin(angle)];

/**
 * One fin of the spiral as a closed path centred on 0,0. `theta` is the fin's base angle (radians), `twist` how far
 * its centre line winds from rim to centre (radians), `halfWidth` the angular half-width at the rim, `taper` how fast
 * the fin narrows towards the centre (0 = constant width, which gives a ray).
 */
export function finPoints(
  radius: number,
  theta: number,
  twist: number,
  halfWidth: number,
  taper: number,
  steps = 28,
  from = -1,
  to = 1,
): Pt[] {
  const lead: Pt[] = [];
  const trail: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const r = radius * (1 - u);
    const centre = theta + twist * u ** 0.85;
    const hw = halfWidth * (1 - u) ** taper;
    lead.push(polar(r, centre + from * hw));
    trail.push(polar(r, centre + to * hw));
  }
  // A few points of rim arc so the outer edge is round, not a straight chord.
  const rim: Pt[] = [];
  for (let i = 1; i < 6; i++) rim.push(polar(radius, theta + halfWidth * (from + ((to - from) * i) / 6)));
  return [...lead.slice().reverse(), ...rim, ...trail];
}

export function pointsToPath(points: Pt[]): string {
  return `${points.map((p, i) => `${i === 0 ? 'M' : 'L'}${r2(p[0])} ${r2(p[1])}`).join('')}Z`;
}

/** Closed smooth path for a sine wave layer filling from the wave line down to `bottom`. */
export function wavePath(
  width: number,
  baseline: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  bottom: number,
): string {
  const steps = 48;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const x = (width * i) / steps;
    const y = baseline + amplitude * Math.sin((x / wavelength) * Math.PI * 2 + phase);
    d += `${i === 0 ? 'M' : 'L'}${r2(x)} ${r2(y)}`;
  }
  return `${d}L${r2(width)} ${r2(bottom)}L0 ${r2(bottom)}Z`;
}

export type Segment = { x1: number; y1: number; x2: number; y2: number };

/**
 * The eight crop-mark segments of a width x height rectangle centred on 0,0. Each segment runs outward from `offset`
 * px away from its corner to `offset + length`, so it never touches the rectangle.
 */
export function cropMarkSegments(width: number, height: number, offset: number, length: number): Segment[] {
  const hw = width / 2;
  const hh = height / 2;
  const out: Segment[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      out.push({ x1: sx * (hw + offset), y1: sy * hh, x2: sx * (hw + offset + length), y2: sy * hh });
      out.push({ x1: sx * hw, y1: sy * (hh + offset), x2: sx * hw, y2: sy * (hh + offset + length) });
    }
  }
  return out;
}

export type EnterState = { opacity: number; scale: number; wipe: number };

/** Entrance state of a shape at a frame. `wipe` is the revealed fraction (1 = fully shown). */
export function enterState(mode: string, frame: number, start: number, frames: number): EnterState {
  const t = easeOutCubic(windowProgress(frame, start, frames));
  if (mode === 'grow') return { opacity: t > 0 ? 1 : 0, scale: t, wipe: 1 };
  if (mode === 'wipe') return { opacity: t > 0 ? 1 : 0, scale: 1, wipe: t };
  if (mode === 'fade') return { opacity: t, scale: 1, wipe: 1 };
  return { opacity: 1, scale: 1, wipe: 1 };
}
