// Pure mathematical vector contour morphing engine. Zero React, zero timers, zero randomness.
// Every contour is normalized to a closed clockwise loop of N=64 vertices inside a [0, 100] x [0, 100] viewBox
// and aligned by circular shift to minimize squared vertex distance (preventing twisting/inversion).

export type Point2D = [number, number];

export const MORPH_POINT_COUNT = 64;

export type MorphShapeName =
  | 'circle'
  | 'roundedRect'
  | 'pill'
  | 'blob'
  | 'star'
  | 'wave'
  | 'speechBubble'
  | 'sparkle'
  | 'arrow'
  | 'playBadge'
  | 'heart'
  | 'diamond';

export type MorphEasing = 'easeInOut' | 'backOut' | 'elasticOut' | 'bounceOut' | 'linear';

const r2 = (n: number): number => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const isFinitePt = (p: Point2D): boolean => Number.isFinite(p[0]) && Number.isFinite(p[1]);

const SAFE_HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Strict hex color parser returning [r, g, b] in 0..255. Falls back safely on invalid input. */
export function parseHexColor(input: string, fallback = '#6366f1'): [number, number, number] {
  const trimmed = input.trim();
  const match = SAFE_HEX_RE.exec(trimmed) ?? SAFE_HEX_RE.exec(fallback.trim());
  if (!match?.[1]) return [99, 102, 241];
  const raw = match[1];
  const hex = raw.length === 3 ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}` : raw;
  const value = Number.parseInt(hex, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Validates a hex color string and normalizes it to #rrggbb (lowercase), or returns null. */
export function normalizeHexColor(input: string): string | null {
  const trimmed = input.trim();
  const match = SAFE_HEX_RE.exec(trimmed);
  if (!match?.[1]) return null;
  const raw = match[1].toLowerCase();
  return raw.length === 3 ? `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}` : `#${raw}`;
}

/** Linear RGB color interpolation between two hex colors; clamps progress t into [0, 1]. */
export function interpolateHexColor(fromHex: string, toHex: string, t: number): string {
  const a = parseHexColor(fromHex, '#6366f1');
  const b = parseHexColor(toHex, '#ec4899');
  const k = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(a[0] + (b[0] - a[0]) * k)}${toByte(a[1] + (b[1] - a[1]) * k)}${toByte(a[2] + (b[2] - a[2]) * k)}`;
}

/** Pure easing curves for morph progress. */
export function applyMorphEasing(t: number, easing: MorphEasing): number {
  const x = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  if (x === 0 || x === 1) return x;
  switch (easing) {
    case 'linear':
      return x;
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
    }
    case 'elasticOut': {
      const c4 = (2 * Math.PI) / 3;
      return 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
    }
    case 'bounceOut': {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) {
        const u = x - 1.5 / d1;
        return n1 * u * u + 0.75;
      }
      if (x < 2.5 / d1) {
        const u = x - 2.25 / d1;
        return n1 * u * u + 0.9375;
      }
      const u = x - 2.625 / d1;
      return n1 * u * u + 0.984375;
    }
  }
}

/** Signed area of a closed polygon (positive = clockwise in SVG y-down coordinates). */
export function signedArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point2D;
    const b = points[(i + 1) % points.length] as Point2D;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** Ensures a closed polygon loop winds clockwise (positive signed area in SVG space). */
export function ensureClockwise(points: Point2D[]): Point2D[] {
  if (points.length < 3) return points.slice();
  return signedArea(points) < 0 ? points.slice().reverse() : points.slice();
}

function makeFallbackCircle(count: number): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    out.push([50 + 38 * Math.cos(angle), 50 + 38 * Math.sin(angle)]);
  }
  return out;
}

/**
 * Resamples a closed contour to exactly `count` evenly spaced vertices along its perimeter.
 * Eliminates duplicate points and guarantees finite coordinates with zero NaN.
 */
export function resamplePoints(rawPoints: Point2D[], count = MORPH_POINT_COUNT): Point2D[] {
  const safeCount = Math.max(3, Math.floor(Number.isFinite(count) ? count : MORPH_POINT_COUNT));
  const clean: Point2D[] = [];
  for (const pt of rawPoints) {
    if (!isFinitePt(pt)) continue;
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      clean.push([pt[0], pt[1]]);
    }
  }
  // Remove closing duplicate if it matches the first point.
  if (clean.length > 2) {
    const first = clean[0] as Point2D;
    const last = clean[clean.length - 1] as Point2D;
    if (Math.hypot(last[0] - first[0], last[1] - first[1]) <= 1e-4) {
      clean.pop();
    }
  }
  if (clean.length < 3) return makeFallbackCircle(safeCount);

  const oriented = ensureClockwise(clean);
  const segLengths: number[] = [];
  let perimeter = 0;
  for (let i = 0; i < oriented.length; i++) {
    const a = oriented[i] as Point2D;
    const b = oriented[(i + 1) % oriented.length] as Point2D;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLengths.push(len);
    perimeter += len;
  }
  if (!Number.isFinite(perimeter) || perimeter <= 1e-4) return makeFallbackCircle(safeCount);

  const step = perimeter / safeCount;
  const out: Point2D[] = [];
  let segIndex = 0;
  let segStartDist = 0;

  for (let i = 0; i < safeCount; i++) {
    const targetDist = i * step;
    while (segIndex < oriented.length - 1 && segStartDist + (segLengths[segIndex] ?? 0) < targetDist) {
      segStartDist += segLengths[segIndex] ?? 0;
      segIndex++;
    }
    const segLen = segLengths[segIndex] ?? 0;
    const localT = segLen > 1e-6 ? clamp((targetDist - segStartDist) / segLen, 0, 1) : 0;
    const a = oriented[segIndex] as Point2D;
    const b = oriented[(segIndex + 1) % oriented.length] as Point2D;
    out.push([a[0] + (b[0] - a[0]) * localT, a[1] + (b[1] - a[1]) * localT]);
  }
  return out;
}

/**
 * Circularly shifts `target` vertices so the total squared distance to `source` is minimized.
 * Prevents morph twisting when shapes have different starting vertices.
 */
export function alignContours(source: Point2D[], target: Point2D[]): Point2D[] {
  const n = Math.min(source.length, target.length);
  if (n < 3) return target.slice();

  let bestShift = 0;
  let bestCost = Number.POSITIVE_INFINITY;

  for (let shift = 0; shift < n; shift++) {
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const a = source[i] as Point2D;
      const b = target[(i + shift) % n] as Point2D;
      const dx = a[0] - b[0];
      const dy = a[1] - b[1];
      cost += dx * dx + dy * dy;
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestShift = shift;
    }
  }

  if (bestShift === 0) return target.slice();
  return target.map((_, i) => target[(i + bestShift) % n] as Point2D);
}

/** Linearly interpolates corresponding vertices (allows elastic/back overshoot). */
export function interpolatePoints(a: Point2D[], b: Point2D[], t: number): Point2D[] {
  const n = Math.min(a.length, b.length);
  const k = Number.isFinite(t) ? t : 0;
  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = a[i] as Point2D;
    const p1 = b[i] as Point2D;
    out.push([p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k]);
  }
  return out;
}

/** Converts a closed loop of points into a smooth SVG cubic Bezier path (Catmull-Rom spline). */
export function pointsToSmoothPath(points: Point2D[], tension = 0.85): string {
  const n = points.length;
  if (n < 3) return '';
  const k = tension / 6;
  const first = points[0] as Point2D;
  const parts: string[] = [`M${r2(first[0])} ${r2(first[1])}`];

  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n] as Point2D;
    const p1 = points[i] as Point2D;
    const p2 = points[(i + 1) % n] as Point2D;
    const p3 = points[(i + 2) % n] as Point2D;

    const cp1x = p1[0] + (p2[0] - p0[0]) * k;
    const cp1y = p1[1] + (p2[1] - p0[1]) * k;
    const cp2x = p2[0] - (p3[0] - p1[0]) * k;
    const cp2y = p2[1] - (p3[1] - p1[1]) * k;

    parts.push(`C${r2(cp1x)} ${r2(cp1y)} ${r2(cp2x)} ${r2(cp2y)} ${r2(p2[0])} ${r2(p2[1])}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function roundedBoxPoints(
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
  cornerSteps = 8,
): Point2D[] {
  const r = Math.min(radius, width / 2, height / 2);
  const pts: Point2D[] = [];
  const corners: Array<{ cx: number; cy: number; start: number }> = [
    { cx: left + width - r, cy: top + r, start: -Math.PI / 2 },
    { cx: left + width - r, cy: top + height - r, start: 0 },
    { cx: left + r, cy: top + height - r, start: Math.PI / 2 },
    { cx: left + r, cy: top + r, start: Math.PI },
  ];
  for (const c of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = c.start + (i / cornerSteps) * (Math.PI / 2);
      pts.push([c.cx + Math.cos(a) * r, c.cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

function buildRawShape(name: MorphShapeName): Point2D[] {
  switch (name) {
    case 'circle':
      return makeFallbackCircle(MORPH_POINT_COUNT);

    case 'roundedRect':
      return roundedBoxPoints(12, 16, 76, 68, 16);

    case 'pill':
      return roundedBoxPoints(8, 28, 84, 44, 22, 10);

    case 'blob': {
      const pts: Point2D[] = [];
      for (let i = 0; i < MORPH_POINT_COUNT; i++) {
        const a = (i / MORPH_POINT_COUNT) * Math.PI * 2 - Math.PI / 2;
        const r = 34 + 6.5 * Math.sin(3 * a + 0.5) + 4.2 * Math.cos(5 * a - 0.3);
        pts.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
      }
      return pts;
    }

    case 'star': {
      const pts: Point2D[] = [];
      const spikes = 5;
      const outer = 41;
      const inner = 18;
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? outer : inner;
        pts.push([50 + r * Math.cos(a), 52 + r * Math.sin(a)]);
      }
      return pts;
    }

    case 'wave': {
      const pts: Point2D[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = 8 + u * 84;
        const y = 32 + Math.sin(u * Math.PI * 2.5) * 11;
        pts.push([x, y]);
      }
      for (let i = steps; i >= 0; i--) {
        const u = i / steps;
        const x = 8 + u * 84;
        const y = 68 + Math.sin(u * Math.PI * 2.5 + 0.65) * 11;
        pts.push([x, y]);
      }
      return pts;
    }

    case 'speechBubble': {
      const box = roundedBoxPoints(10, 14, 80, 56, 16, 6);
      // Insert tail along bottom edge near bottom-left.
      const pts: Point2D[] = [];
      for (const p of box) {
        if (p[1] > 69 && p[0] < 38 && p[0] > 26) continue;
        pts.push(p);
      }
      // Splice tail right after bottom-right -> bottom-left transition.
      const tailIndex = pts.findIndex((p) => p[1] > 68 && p[0] <= 46);
      const tail: Point2D[] = [
        [44, 70],
        [24, 88],
        [28, 70],
      ];
      if (tailIndex >= 0) {
        pts.splice(tailIndex, 0, ...tail);
      } else {
        pts.push(...tail);
      }
      return pts;
    }

    case 'sparkle': {
      const pts: Point2D[] = [];
      const rays = 4;
      const samples = 64;
      for (let i = 0; i < samples; i++) {
        const a = (i / samples) * Math.PI * 2 - Math.PI / 2;
        const lobe = Math.abs(Math.cos(a * (rays / 2))) ** 4 + Math.abs(Math.sin(a * (rays / 2))) ** 4;
        const r = 10 + 33 * lobe ** 2.2;
        pts.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
      }
      return pts;
    }

    case 'arrow':
      return [
        [10, 36],
        [52, 36],
        [52, 16],
        [92, 50],
        [52, 84],
        [52, 64],
        [10, 64],
      ];

    case 'playBadge': {
      // Rounded right-pointing play triangle badge.
      const corners: Point2D[] = [
        [22, 14],
        [86, 50],
        [22, 86],
      ];
      const pts: Point2D[] = [];
      for (let i = 0; i < corners.length; i++) {
        const prev = corners[(i - 1 + corners.length) % corners.length] as Point2D;
        const curr = corners[i] as Point2D;
        const next = corners[(i + 1) % corners.length] as Point2D;
        const d1x = prev[0] - curr[0];
        const d1y = prev[1] - curr[1];
        const d2x = next[0] - curr[0];
        const d2y = next[1] - curr[1];
        const l1 = Math.hypot(d1x, d1y);
        const l2 = Math.hypot(d2x, d2y);
        const inset = 10;
        const s: Point2D = [curr[0] + (d1x / l1) * inset, curr[1] + (d1y / l1) * inset];
        const e: Point2D = [curr[0] + (d2x / l2) * inset, curr[1] + (d2y / l2) * inset];
        for (let k = 0; k <= 6; k++) {
          const t = k / 6;
          const u = 1 - t;
          pts.push([
            u * u * s[0] + 2 * u * t * curr[0] + t * t * e[0],
            u * u * s[1] + 2 * u * t * curr[1] + t * t * e[1],
          ]);
        }
      }
      return pts;
    }

    case 'heart': {
      const pts: Point2D[] = [];
      for (let i = 0; i < MORPH_POINT_COUNT; i++) {
        const t = (i / MORPH_POINT_COUNT) * Math.PI * 2;
        const x = 16 * Math.sin(t) ** 3;
        const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        pts.push([50 + x * 2.35, 48 + y * 2.35]);
      }
      return pts;
    }

    case 'diamond':
      return [
        [50, 8],
        [88, 50],
        [50, 92],
        [12, 50],
      ];
  }
}

const SHAPE_CACHE = new Map<MorphShapeName, Point2D[]>();

export const BUILTIN_MORPH_SHAPES: readonly MorphShapeName[] = [
  'circle',
  'roundedRect',
  'pill',
  'blob',
  'star',
  'wave',
  'speechBubble',
  'sparkle',
  'arrow',
  'playBadge',
  'heart',
  'diamond',
];

/** Returns a cached, normalized 64-point clockwise contour for a built-in shape name. */
export function getShapeContour(name: MorphShapeName): Point2D[] {
  const cached = SHAPE_CACHE.get(name);
  if (cached) return cached;
  const contour = resamplePoints(buildRawShape(name), MORPH_POINT_COUNT);
  SHAPE_CACHE.set(name, contour);
  return contour;
}

function sampleCubic(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, steps = 6): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

function sampleQuadratic(p0: Point2D, p1: Point2D, p2: Point2D, steps = 5): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return out;
}

const TOKEN_RE = /[MmLlHhVvCcQqZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/**
 * Safely parses a custom polygon point list ("50,10 90,90 10,90") or simple SVG path
 * (M/L/H/V/C/Q/Z) into a normalized 64-point contour. Returns null if malformed or too short.
 */
export function parseCustomShape(input: string, count = MORPH_POINT_COUNT): Point2D[] | null {
  const raw = input.trim();
  if (!raw || raw.length > 4096) return null;

  const tokens = raw.match(TOKEN_RE);
  if (!tokens || tokens.length < 6) return null;

  const hasCommands = tokens.some((t) => /^[MmLlHhVvCcQqZz]$/.test(t));
  const pts: Point2D[] = [];

  if (!hasCommands) {
    // Plain coordinate sequence: x,y pairs.
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      const x = Number(tokens[i]);
      const y = Number(tokens[i + 1]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
    }
    return pts.length >= 3 ? resamplePoints(pts, count) : null;
  }

  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const nextNum = (): number | null => {
    const tok = tokens[idx];
    if (tok === undefined || /^[MmLlHhVvCcQqZz]$/.test(tok)) return null;
    idx++;
    const n = Number(tok);
    return Number.isFinite(n) ? n : null;
  };

  while (idx < tokens.length && pts.length < 1024) {
    const tok = tokens[idx] as string;
    if (/^[MmLlHhVvCcQqZz]$/.test(tok)) {
      cmd = tok;
      idx++;
    }
    if (!cmd) break;

    if (cmd === 'Z' || cmd === 'z') {
      cx = sx;
      cy = sy;
      cmd = '';
      continue;
    }

    if (cmd === 'M' || cmd === 'm' || cmd === 'L' || cmd === 'l') {
      const x = nextNum();
      const y = nextNum();
      if (x === null || y === null) break;
      const nx = cmd === 'm' || cmd === 'l' ? cx + x : x;
      const ny = cmd === 'm' || cmd === 'l' ? cy + y : y;
      cx = nx;
      cy = ny;
      if (cmd === 'M' || cmd === 'm') {
        sx = nx;
        sy = ny;
        cmd = cmd === 'M' ? 'L' : 'l';
      }
      pts.push([cx, cy]);
    } else if (cmd === 'H' || cmd === 'h') {
      const x = nextNum();
      if (x === null) break;
      cx = cmd === 'h' ? cx + x : x;
      pts.push([cx, cy]);
    } else if (cmd === 'V' || cmd === 'v') {
      const y = nextNum();
      if (y === null) break;
      cy = cmd === 'v' ? cy + y : y;
      pts.push([cx, cy]);
    } else if (cmd === 'C' || cmd === 'c') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) break;
      const rel = cmd === 'c';
      const p1: Point2D = [rel ? cx + x1 : x1, rel ? cy + y1 : y1];
      const p2: Point2D = [rel ? cx + x2 : x2, rel ? cy + y2 : y2];
      const p3: Point2D = [rel ? cx + x : x, rel ? cy + y : y];
      pts.push(...sampleCubic([cx, cy], p1, p2, p3));
      cx = p3[0];
      cy = p3[1];
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x = nextNum();
      const y = nextNum();
      if (x1 === null || y1 === null || x === null || y === null) break;
      const rel = cmd === 'q';
      const p1: Point2D = [rel ? cx + x1 : x1, rel ? cy + y1 : y1];
      const p2: Point2D = [rel ? cx + x : x, rel ? cy + y : y];
      pts.push(...sampleQuadratic([cx, cy], p1, p2));
      cx = p2[0];
      cy = p2[1];
    } else {
      break;
    }
  }

  return pts.length >= 3 ? resamplePoints(pts, count) : null;
}

const BUILTIN_SET = new Set<string>(BUILTIN_MORPH_SHAPES);

export function resolveMorphContour(shapeName: string, customPath?: string): Point2D[] {
  if (shapeName === 'custom' && customPath) {
    const parsed = parseCustomShape(customPath, MORPH_POINT_COUNT);
    if (parsed) return parsed;
  }
  if (BUILTIN_SET.has(shapeName)) {
    return getShapeContour(shapeName as MorphShapeName);
  }
  return getShapeContour('circle');
}

export type MorphFrameResult = {
  d: string;
  points: Point2D[];
  fill: string;
  progress: number;
};

/** Evaluates a 2-stage or 3-stage morph at a single frame. 100% deterministic pure function. */
export function evaluateMorphFrame(input: {
  frame: number;
  fromShape: string;
  midShape?: string;
  toShape: string;
  fromPath?: string;
  midPath?: string;
  toPath?: string;
  morphStart: number;
  morphDuration: number;
  easing: string;
  fillColor: string;
  toFillColor: string;
}): MorphFrameResult {
  const safeDuration = Math.max(1, Number.isFinite(input.morphDuration) ? input.morphDuration : 45);
  const rawProgress = clamp((input.frame - input.morphStart) / safeDuration, 0, 1);
  const easing: MorphEasing =
    input.easing === 'linear' ||
    input.easing === 'easeInOut' ||
    input.easing === 'backOut' ||
    input.easing === 'elasticOut' ||
    input.easing === 'bounceOut'
      ? input.easing
      : 'easeInOut';

  const from = resolveMorphContour(input.fromShape, input.fromPath);
  const toRaw = resolveMorphContour(input.toShape, input.toPath);
  const hasMid = Boolean(input.midShape && input.midShape !== 'none');

  let points: Point2D[];
  if (hasMid && input.midShape) {
    const midAligned = alignContours(from, resolveMorphContour(input.midShape, input.midPath));
    const toAligned = alignContours(midAligned, toRaw);
    if (rawProgress <= 0.5) {
      const eased = applyMorphEasing(rawProgress * 2, easing);
      points = interpolatePoints(from, midAligned, eased);
    } else {
      const eased = applyMorphEasing((rawProgress - 0.5) * 2, easing);
      points = interpolatePoints(midAligned, toAligned, eased);
    }
  } else {
    const toAligned = alignContours(from, toRaw);
    const eased = applyMorphEasing(rawProgress, easing);
    points = interpolatePoints(from, toAligned, eased);
  }

  return {
    d: pointsToSmoothPath(points),
    points,
    fill: interpolateHexColor(input.fillColor, input.toFillColor, rawProgress),
    progress: rawProgress,
  };
}
