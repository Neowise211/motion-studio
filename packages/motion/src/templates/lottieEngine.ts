// Pure TypeScript, frame-driven Bodymovin / Lottie v5 JSON parser, validator, evaluator, and renderer model.
// Zero eval, zero new Function, zero timers, zero requestAnimationFrame, zero network access.
// All untrusted JSON is parsed strictly with JSON.parse and validated with bounded Zod schemas.

import { z } from 'zod';
import { normalizeHexColor } from './morphMath';

export const MAX_LOTTIE_JSON_BYTES = 128 * 1024;
const MAX_LAYERS = 64;
const MAX_SHAPES_PER_LIST = 64;
const MAX_GROUP_DEPTH = 12;
const MAX_KEYFRAMES = 256;
const MAX_PATH_VERTICES = 256;
const MAX_PARENT_DEPTH = 16;

export type LottiePresetName = 'checkBurst' | 'loadingOrbit' | 'sparklePop' | 'pulseRings';

// ── Strict bounded Zod schemas ────────────────────────────────────────────────────────────────────────────────

const FiniteNum = z.number().finite();

const BezierTangentSchema = z.object({
  x: z.union([FiniteNum, z.array(FiniteNum).min(1).max(4)]),
  y: z.union([FiniteNum, z.array(FiniteNum).min(1).max(4)]),
});

const Vec2Schema = z.tuple([FiniteNum, FiniteNum]).or(
  z
    .array(FiniteNum)
    .min(2)
    .max(4)
    .transform((arr): [number, number] => [arr[0] ?? 0, arr[1] ?? 0]),
);

const PathDataSchema = z.object({
  c: z.boolean().optional(),
  v: z.array(Vec2Schema).max(MAX_PATH_VERTICES),
  i: z.array(Vec2Schema).max(MAX_PATH_VERTICES).optional(),
  o: z.array(Vec2Schema).max(MAX_PATH_VERTICES).optional(),
});
export type LottiePathData = z.infer<typeof PathDataSchema>;

const ScalarKeyframeSchema = z.object({
  t: FiniteNum,
  s: z.union([FiniteNum, z.array(FiniteNum).min(1).max(4)]),
  e: z.union([FiniteNum, z.array(FiniteNum).min(1).max(4)]).optional(),
  o: BezierTangentSchema.optional(),
  i: BezierTangentSchema.optional(),
  h: z.number().optional(),
});

const ScalarPropSchema = z.object({
  a: z.number().optional(),
  k: z.union([FiniteNum, z.array(ScalarKeyframeSchema).max(MAX_KEYFRAMES)]),
});
export type LottieScalarProp = z.infer<typeof ScalarPropSchema>;

const VectorPropSchema = z.object({
  a: z.number().optional(),
  k: z.union([z.array(FiniteNum).min(1).max(4), z.array(ScalarKeyframeSchema).max(MAX_KEYFRAMES)]),
});
export type LottieVectorProp = z.infer<typeof VectorPropSchema>;

const PathKeyframeSchema = z.object({
  t: FiniteNum,
  s: z.union([PathDataSchema, z.array(PathDataSchema).min(1).max(2)]),
  e: z.union([PathDataSchema, z.array(PathDataSchema).min(1).max(2)]).optional(),
  o: BezierTangentSchema.optional(),
  i: BezierTangentSchema.optional(),
  h: z.number().optional(),
});

const PathPropSchema = z.object({
  a: z.number().optional(),
  k: z.union([PathDataSchema, z.array(PathKeyframeSchema).max(MAX_KEYFRAMES)]),
});
export type LottiePathProp = z.infer<typeof PathPropSchema>;

const TransformSchema = z.object({
  a: VectorPropSchema.optional(),
  p: VectorPropSchema.optional(),
  s: VectorPropSchema.optional(),
  r: ScalarPropSchema.optional(),
  o: ScalarPropSchema.optional(),
});
export type LottieTransform = z.infer<typeof TransformSchema>;

const DashItemSchema = z.object({
  n: z.string().max(4),
  v: ScalarPropSchema.optional(),
});

const RawShapeItemSchema = z
  .object({
    ty: z.string().max(8),
    nm: z.string().max(128).optional(),
    hd: z.boolean().optional(),
  })
  .passthrough();

const LayerSchema = z
  .object({
    ty: z.number().int(),
    ind: z.number().int().optional(),
    nm: z.string().max(128).optional(),
    parent: z.number().int().optional(),
    hd: z.boolean().optional(),
    ip: FiniteNum.optional(),
    op: FiniteNum.optional(),
    st: FiniteNum.optional(),
    sr: FiniteNum.optional(),
    ks: TransformSchema.optional(),
    // Solid layer fields (ty: 1)
    sw: FiniteNum.optional(),
    sh: FiniteNum.optional(),
    sc: z.string().max(32).optional(),
    // Shape layer fields (ty: 4)
    shapes: z.array(RawShapeItemSchema).max(MAX_SHAPES_PER_LIST).optional(),
  })
  .passthrough();
export type LottieLayer = z.infer<typeof LayerSchema>;

const LottieDocumentSchema = z.object({
  fr: FiniteNum.positive().max(240),
  ip: FiniteNum,
  op: FiniteNum,
  w: FiniteNum.positive().max(8192),
  h: FiniteNum.positive().max(8192),
  layers: z.array(LayerSchema).max(MAX_LAYERS),
});
export type LottieDocument = z.infer<typeof LottieDocumentSchema>;

export type ParseLottieResult = { ok: true; doc: LottieDocument } | { ok: false; error: string };

/** Safely parses and validates a Lottie JSON string with strict byte and structural bounds. */
export function parseLottieJson(raw: string): ParseLottieResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Empty Lottie JSON' };
  }
  if (raw.length > MAX_LOTTIE_JSON_BYTES) {
    return { ok: false, error: 'Lottie JSON exceeds size limit' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Malformed JSON syntax' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Lottie root must be an object' };
  }
  const result = LottieDocumentSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: 'Invalid Lottie structure' };
  }
  if (result.data.op <= result.data.ip) {
    return { ok: false, error: 'Lottie out-point must exceed in-point' };
  }
  return { ok: true, doc: result.data };
}

// ── Cubic bezier timing solver ────────────────────────────────────────────────────────────────────────────────

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const r2 = (n: number): number => Math.round(n * 100) / 100;

function sampleUnitBezier(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function sampleUnitBezierDeriv(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

/** Evaluates a standard 2D cubic-bezier timing curve (0,0)-(x1,y1)-(x2,y2)-(1,1) at normalized x. */
export function solveCubicBezier(x: number, x1: number, y1: number, x2: number, y2: number): number {
  const target = clamp(x, 0, 1);
  if (target === 0 || target === 1) return target;
  const cx1 = clamp(x1, 0, 1);
  const cx2 = clamp(x2, 0, 1);
  if (cx1 === y1 && cx2 === y2) return target;

  let u = target;
  for (let iter = 0; iter < 6; iter++) {
    const err = sampleUnitBezier(u, cx1, cx2) - target;
    if (Math.abs(err) < 1e-5) break;
    const deriv = sampleUnitBezierDeriv(u, cx1, cx2);
    if (Math.abs(deriv) < 1e-6) break;
    u = clamp(u - err / deriv, 0, 1);
  }
  // Bisection fallback for guaranteed convergence on steep tangents.
  let lo = 0;
  let hi = 1;
  if (Math.abs(sampleUnitBezier(u, cx1, cx2) - target) > 1e-4) {
    u = target;
    for (let i = 0; i < 12; i++) {
      const val = sampleUnitBezier(u, cx1, cx2);
      if (Math.abs(val - target) < 1e-5) break;
      if (val < target) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
  }
  return sampleUnitBezier(u, y1, y2);
}

function readTangentComponent(val: number | number[] | undefined, channel: number, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (Array.isArray(val)) {
    const item = val[Math.min(channel, val.length - 1)];
    if (typeof item === 'number' && Number.isFinite(item)) return item;
  }
  return fallback;
}

function asNumArray(val: number | number[] | undefined): number[] {
  if (typeof val === 'number') return [val];
  if (Array.isArray(val)) return val;
  return [0];
}

// ── Property evaluators ───────────────────────────────────────────────────────────────────────────────────────

/** Evaluates a static or keyframed scalar Lottie property at `frame`. */
export function evaluateScalar(prop: LottieScalarProp | undefined, frame: number, fallback = 0): number {
  if (!prop) return fallback;
  if (typeof prop.k === 'number') return Number.isFinite(prop.k) ? prop.k : fallback;
  const kfs = prop.k;
  if (kfs.length === 0) return fallback;
  const first = kfs[0];
  if (!first) return fallback;
  if (frame <= first.t || kfs.length === 1) return asNumArray(first.s)[0] ?? fallback;

  const last = kfs[kfs.length - 1];
  if (last && frame >= last.t) return asNumArray(last.s)[0] ?? fallback;

  for (let i = 0; i < kfs.length - 1; i++) {
    const kf = kfs[i];
    const next = kfs[i + 1];
    if (!kf || !next) continue;
    if (frame >= kf.t && frame <= next.t) {
      const startVal = asNumArray(kf.s)[0] ?? fallback;
      if (kf.h === 1 || next.t <= kf.t) return startVal;
      const endVal =
        kf.e !== undefined ? (asNumArray(kf.e)[0] ?? fallback) : (asNumArray(next.s)[0] ?? fallback);
      const u = clamp((frame - kf.t) / (next.t - kf.t), 0, 1);
      const eased =
        kf.o && kf.i
          ? solveCubicBezier(
              u,
              readTangentComponent(kf.o.x, 0, 0),
              readTangentComponent(kf.o.y, 0, 0),
              readTangentComponent(kf.i.x, 0, 1),
              readTangentComponent(kf.i.y, 0, 1),
            )
          : u;
      return startVal + (endVal - startVal) * eased;
    }
  }
  return fallback;
}

/** Evaluates a static or keyframed vector (position, scale, anchor, color) Lottie property at `frame`. */
export function evaluateVector(
  prop: LottieVectorProp | undefined,
  frame: number,
  fallback: number[],
): number[] {
  if (!prop) return fallback;
  if (Array.isArray(prop.k) && (prop.k.length === 0 || typeof prop.k[0] === 'number')) {
    return (prop.k as number[]).map((v, i) => (Number.isFinite(v) ? v : (fallback[i] ?? 0)));
  }
  const kfs = prop.k as z.infer<typeof ScalarKeyframeSchema>[];
  if (kfs.length === 0) return fallback;
  const first = kfs[0];
  if (!first) return fallback;
  if (frame <= first.t || kfs.length === 1) return asNumArray(first.s);

  const last = kfs[kfs.length - 1];
  if (last && frame >= last.t) return asNumArray(last.s);

  for (let i = 0; i < kfs.length - 1; i++) {
    const kf = kfs[i];
    const next = kfs[i + 1];
    if (!kf || !next) continue;
    if (frame >= kf.t && frame <= next.t) {
      const startArr = asNumArray(kf.s);
      if (kf.h === 1 || next.t <= kf.t) return startArr;
      const endArr = kf.e !== undefined ? asNumArray(kf.e) : asNumArray(next.s);
      const u = clamp((frame - kf.t) / (next.t - kf.t), 0, 1);
      const len = Math.max(startArr.length, endArr.length);
      const out: number[] = [];
      for (let ch = 0; ch < len; ch++) {
        const a = startArr[ch] ?? fallback[ch] ?? 0;
        const b = endArr[ch] ?? fallback[ch] ?? a;
        const eased =
          kf.o && kf.i
            ? solveCubicBezier(
                u,
                readTangentComponent(kf.o.x, ch, 0),
                readTangentComponent(kf.o.y, ch, 0),
                readTangentComponent(kf.i.x, ch, 1),
                readTangentComponent(kf.i.y, ch, 1),
              )
            : u;
        out.push(a + (b - a) * eased);
      }
      return out;
    }
  }
  return fallback;
}

function unwrapPathData(raw: LottiePathData | LottiePathData[]): LottiePathData | null {
  if (Array.isArray(raw)) return raw[0] ?? null;
  return raw;
}

function interpolatePathData(a: LottiePathData, b: LottiePathData, t: number): LottiePathData {
  if (a.v.length !== b.v.length) return t < 0.5 ? a : b;
  const lerpPt = (p: [number, number], q: [number, number]): [number, number] => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
  ];
  return {
    c: a.c ?? b.c ?? false,
    v: a.v.map((pt, idx) => lerpPt(pt, b.v[idx] ?? pt)),
    i: a.v.map((_, idx) => lerpPt(a.i?.[idx] ?? [0, 0], b.i?.[idx] ?? [0, 0])),
    o: a.v.map((_, idx) => lerpPt(a.o?.[idx] ?? [0, 0], b.o?.[idx] ?? [0, 0])),
  };
}

/** Evaluates a static or keyframed bezier shape property at `frame`. */
export function evaluatePath(prop: LottiePathProp | undefined, frame: number): LottiePathData | null {
  if (!prop) return null;
  if (!Array.isArray(prop.k)) return prop.k;
  const kfs = prop.k;
  if (kfs.length === 0) return null;
  const first = kfs[0];
  if (!first) return null;
  if (frame <= first.t || kfs.length === 1) return unwrapPathData(first.s);

  const last = kfs[kfs.length - 1];
  if (last && frame >= last.t) return unwrapPathData(last.s);

  for (let i = 0; i < kfs.length - 1; i++) {
    const kf = kfs[i];
    const next = kfs[i + 1];
    if (!kf || !next) continue;
    if (frame >= kf.t && frame <= next.t) {
      const start = unwrapPathData(kf.s);
      if (!start) return null;
      if (kf.h === 1 || next.t <= kf.t) return start;
      const end = unwrapPathData(kf.e ?? next.s);
      if (!end) return start;
      const u = clamp((frame - kf.t) / (next.t - kf.t), 0, 1);
      const eased =
        kf.o && kf.i
          ? solveCubicBezier(
              u,
              readTangentComponent(kf.o.x, 0, 0),
              readTangentComponent(kf.o.y, 0, 0),
              readTangentComponent(kf.i.x, 0, 1),
              readTangentComponent(kf.i.y, 0, 1),
            )
          : u;
      return interpolatePathData(start, end, eased);
    }
  }
  return null;
}

// ── 2D Affine Transform Matrices (a, b, c, d, tx, ty) ─────────────────────────────────────────────────────────

export type Matrix2D = [number, number, number, number, number, number];

export const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

export function multiplyMatrices(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

export function buildTransformMatrix(
  transform: LottieTransform | undefined,
  frame: number,
): { matrix: Matrix2D; opacity: number } {
  if (!transform) return { matrix: IDENTITY_MATRIX, opacity: 1 };
  const anchor = evaluateVector(transform.a, frame, [0, 0]);
  const pos = evaluateVector(transform.p, frame, [0, 0]);
  const scale = evaluateVector(transform.s, frame, [100, 100]);
  const rotDeg = evaluateScalar(transform.r, frame, 0);
  const opacity = clamp(evaluateScalar(transform.o, frame, 100) / 100, 0, 1);

  const ax = anchor[0] ?? 0;
  const ay = anchor[1] ?? 0;
  const px = pos[0] ?? 0;
  const py = pos[1] ?? 0;
  const sx = (scale[0] ?? 100) / 100;
  const sy = (scale[1] ?? 100) / 100;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Translate(pos) * Rotate(rot) * Scale(sx, sy) * Translate(-anchor)
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  const tx = px - (a * ax + c * ay);
  const ty = py - (b * ax + d * ay);
  return { matrix: [a, b, c, d, tx, ty], opacity };
}

export function formatSvgMatrix(m: Matrix2D): string {
  return `matrix(${r2(m[0])} ${r2(m[1])} ${r2(m[2])} ${r2(m[3])} ${r2(m[4])} ${r2(m[5])})`;
}

// ── Color helpers ─────────────────────────────────────────────────────────────────────────────────────────────

function lottieColorToHex(arr: number[], overrideHex: string | null): string {
  if (overrideHex) return overrideHex;
  const toByte = (v: number) =>
    Math.round(clamp(v <= 1 ? v * 255 : v, 0, 255))
      .toString(16)
      .padStart(2, '0');
  const r = arr[0] ?? 0;
  const g = arr[1] ?? 0;
  const b = arr[2] ?? 0;
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

// ── Geometry & Trim Path Engine ───────────────────────────────────────────────────────────────────────────────

type CubicSeg = {
  p0: [number, number];
  c1: [number, number];
  c2: [number, number];
  p1: [number, number];
};

function pathDataToSegments(data: LottiePathData): CubicSeg[] {
  const verts = data.v;
  const n = verts.length;
  if (n < 2) return [];
  const segs: CubicSeg[] = [];
  const segCount = data.c ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = verts[i] as [number, number];
    const p1 = verts[(i + 1) % n] as [number, number];
    const o = data.o?.[i] ?? [0, 0];
    const inp = data.i?.[(i + 1) % n] ?? [0, 0];
    segs.push({
      p0,
      c1: [p0[0] + o[0], p0[1] + o[1]],
      c2: [p1[0] + inp[0], p1[1] + inp[1]],
      p1,
    });
  }
  return segs;
}

function ellipseToPathData(cx: number, cy: number, w: number, h: number): LottiePathData {
  const rx = w / 2;
  const ry = h / 2;
  const k = 0.5522847498307936;
  return {
    c: true,
    v: [
      [cx, cy - ry],
      [cx + rx, cy],
      [cx, cy + ry],
      [cx - rx, cy],
    ],
    o: [
      [rx * k, 0],
      [0, ry * k],
      [-rx * k, 0],
      [0, -ry * k],
    ],
    i: [
      [-rx * k, 0],
      [0, -ry * k],
      [rx * k, 0],
      [0, ry * k],
    ],
  };
}

function rectToPathData(cx: number, cy: number, w: number, h: number, radius: number): LottiePathData {
  const hw = w / 2;
  const hh = h / 2;
  const r = clamp(radius, 0, Math.min(hw, hh));
  if (r <= 0.01) {
    return {
      c: true,
      v: [
        [cx - hw, cy - hh],
        [cx + hw, cy - hh],
        [cx + hw, cy + hh],
        [cx - hw, cy + hh],
      ],
      i: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      o: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
    };
  }
  const k = r * 0.5522847498307936;
  return {
    c: true,
    v: [
      [cx + hw - r, cy - hh],
      [cx + hw, cy - hh + r],
      [cx + hw, cy + hh - r],
      [cx + hw - r, cy + hh],
      [cx - hw + r, cy + hh],
      [cx - hw, cy + hh - r],
      [cx - hw, cy - hh + r],
      [cx - hw + r, cy - hh],
    ],
    o: [
      [k, 0],
      [0, 0],
      [0, k],
      [0, 0],
      [-k, 0],
      [0, 0],
      [0, -k],
      [0, 0],
    ],
    i: [
      [0, 0],
      [0, -k],
      [0, 0],
      [k, 0],
      [0, 0],
      [0, k],
      [0, 0],
      [-k, 0],
    ],
  };
}

function polystarToPathData(
  cx: number,
  cy: number,
  isStar: boolean,
  points: number,
  outerR: number,
  innerR: number,
  rotDeg: number,
): LottiePathData {
  const safePts = clamp(Math.round(points), 3, 48);
  const startAngle = ((rotDeg - 90) * Math.PI) / 180;
  const total = isStar ? safePts * 2 : safePts;
  const v: [number, number][] = [];
  const zeros: [number, number][] = [];
  for (let i = 0; i < total; i++) {
    const a = startAngle + (i / total) * Math.PI * 2;
    const radius = isStar && i % 2 === 1 ? innerR : outerR;
    v.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    zeros.push([0, 0]);
  }
  return { c: true, v, i: zeros, o: zeros };
}

function pathDataToSvgD(data: LottiePathData): string {
  const segs = pathDataToSegments(data);
  if (segs.length === 0) return '';
  const first = segs[0]?.p0;
  if (!first) return '';
  const parts: string[] = [`M${r2(first[0])} ${r2(first[1])}`];
  for (const s of segs) {
    parts.push(`C${r2(s.c1[0])} ${r2(s.c1[1])} ${r2(s.c2[0])} ${r2(s.c2[1])} ${r2(s.p1[0])} ${r2(s.p1[1])}`);
  }
  if (data.c) parts.push('Z');
  return parts.join(' ');
}

function evalCubicPoint(s: CubicSeg, t: number): [number, number] {
  const u = 1 - t;
  return [
    u * u * u * s.p0[0] + 3 * u * u * t * s.c1[0] + 3 * u * t * t * s.c2[0] + t * t * t * s.p1[0],
    u * u * u * s.p0[1] + 3 * u * u * t * s.c1[1] + 3 * u * t * t * s.c2[1] + t * t * t * s.p1[1],
  ];
}

function splitCubic(s: CubicSeg, t: number): [CubicSeg, CubicSeg] {
  const lerp = (a: [number, number], b: [number, number]): [number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  const p01 = lerp(s.p0, s.c1);
  const p12 = lerp(s.c1, s.c2);
  const p23 = lerp(s.c2, s.p1);
  const p012 = lerp(p01, p12);
  const p123 = lerp(p12, p23);
  const mid = lerp(p012, p123);
  return [
    { p0: s.p0, c1: p01, c2: p012, p1: mid },
    { p0: mid, c1: p123, c2: p23, p1: s.p1 },
  ];
}

function sliceCubic(s: CubicSeg, t0: number, t1: number): CubicSeg {
  const a = clamp(t0, 0, 1);
  const b = clamp(t1, 0, 1);
  if (a <= 0 && b >= 1) return s;
  const [, right] = splitCubic(s, a);
  const relEnd = a < 1 ? (b - a) / (1 - a) : 1;
  const [sliced] = splitCubic(right, clamp(relEnd, 0, 1));
  return sliced;
}

function estimateCubicLength(s: CubicSeg, samples = 8): number {
  let len = 0;
  let prev = s.p0;
  for (let i = 1; i <= samples; i++) {
    const pt = evalCubicPoint(s, i / samples);
    len += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    prev = pt;
  }
  return len;
}

type TrimRange = { start: number; end: number; offsetDeg: number };

/** Exact arc-length subpath trimming using De Casteljau cubic subdivision. */
export function trimPathDataToSvgD(data: LottiePathData, trim: TrimRange): string {
  const segs = pathDataToSegments(data);
  if (segs.length === 0) return '';

  const sNorm = clamp(trim.start / 100, 0, 1);
  const eNorm = clamp(trim.end / 100, 0, 1);
  const lo = Math.min(sNorm, eNorm);
  const hi = Math.max(sNorm, eNorm);
  const span = hi - lo;
  if (span <= 1e-4) return '';
  if (span >= 0.9999) return pathDataToSvgD(data);

  const lengths = segs.map((s) => estimateCubicLength(s));
  const totalLen = lengths.reduce((acc, l) => acc + l, 0);
  if (totalLen <= 1e-5) return '';

  const offset = (((trim.offsetDeg / 360) % 1) + 1) % 1;
  const rawStart = (lo + offset) % 1;
  const rawEnd = rawStart + span;
  const intervals: Array<[number, number]> =
    rawEnd <= 1
      ? [[rawStart, rawEnd]]
      : [
          [rawStart, 1],
          [0, rawEnd - 1],
        ];

  const subpaths: string[] = [];
  for (const [iStart, iEnd] of intervals) {
    const dStart = iStart * totalLen;
    const dEnd = iEnd * totalLen;
    let cursor = 0;
    let active = false;
    const parts: string[] = [];

    for (let idx = 0; idx < segs.length; idx++) {
      const seg = segs[idx] as CubicSeg;
      const segLen = lengths[idx] ?? 0;
      const segEnd = cursor + segLen;
      if (segLen > 1e-5 && segEnd > dStart && cursor < dEnd) {
        const localT0 = clamp((dStart - cursor) / segLen, 0, 1);
        const localT1 = clamp((dEnd - cursor) / segLen, 0, 1);
        const piece = sliceCubic(seg, localT0, localT1);
        if (!active) {
          parts.push(`M${r2(piece.p0[0])} ${r2(piece.p0[1])}`);
          active = true;
        }
        parts.push(
          `C${r2(piece.c1[0])} ${r2(piece.c1[1])} ${r2(piece.c2[0])} ${r2(piece.c2[1])} ${r2(piece.p1[0])} ${r2(piece.p1[1])}`,
        );
      }
      cursor = segEnd;
    }
    if (parts.length > 0) subpaths.push(parts.join(' '));
  }
  return subpaths.join(' ');
}

// ── Evaluated Render Tree (pure data consumed by React <svg>) ─────────────────────────────────────────────────

export type EvaluatedSvgPrimitive =
  | {
      kind: 'solid';
      key: string;
      transform: string;
      opacity: number;
      width: number;
      height: number;
      fill: string;
    }
  | {
      kind: 'path';
      key: string;
      transform: string;
      opacity: number;
      d: string;
      fill: string;
      fillOpacity: number;
      fillRule: 'nonzero' | 'evenodd';
      stroke: string;
      strokeOpacity: number;
      strokeWidth: number;
      lineCap: 'butt' | 'round' | 'square';
      lineJoin: 'miter' | 'round' | 'bevel';
      miterLimit: number;
      dashArray?: string;
      dashOffset?: number;
    };

export type EvaluatedLottieFrame = {
  width: number;
  height: number;
  primitives: EvaluatedSvgPrimitive[];
};

function resolveLineCap(lc: number | undefined): 'butt' | 'round' | 'square' {
  if (lc === 2) return 'round';
  if (lc === 3) return 'square';
  return 'butt';
}

function resolveLineJoin(lj: number | undefined): 'miter' | 'round' | 'bevel' {
  if (lj === 2) return 'round';
  if (lj === 3) return 'bevel';
  return 'miter';
}

type RawShape = Record<string, unknown> & { ty: string; hd?: boolean };

function evaluateShapeItems(
  items: RawShape[],
  frame: number,
  matrix: Matrix2D,
  opacity: number,
  tintHex: string | null,
  out: EvaluatedSvgPrimitive[],
  keyPrefix: string,
  depth: number,
  inheritedTrim: TrimRange | null,
): void {
  if (depth > MAX_GROUP_DEPTH) return;

  // In Lottie, shapes come first, followed by modifiers (tm) and paints (fl, st), and finally tr (group transform).
  let localMatrix = matrix;
  let localOpacity = opacity;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.ty === 'tr') {
      const parsedTr = TransformSchema.safeParse(it);
      if (parsedTr.success) {
        const res = buildTransformMatrix(parsedTr.data, frame);
        localMatrix = multiplyMatrices(localMatrix, res.matrix);
        localOpacity *= res.opacity;
      }
      break;
    }
  }

  let activeTrim = inheritedTrim;
  if (!activeTrim) {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it?.ty === 'tm' && it.hd !== true) {
        const s = evaluateScalar(ScalarPropSchema.safeParse(it.s).data, frame, 0);
        const e = evaluateScalar(ScalarPropSchema.safeParse(it.e).data, frame, 100);
        const o = evaluateScalar(ScalarPropSchema.safeParse(it.o).data, frame, 0);
        activeTrim = { start: s, end: e, offsetDeg: o };
        break;
      }
    }
  }
  const collectedPaths: LottiePathData[] = [];
  const transformStr = formatSvgMatrix(localMatrix);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || item.hd === true) continue;
    const itemKey = `${keyPrefix}-${i}`;

    switch (item.ty) {
      case 'gr': {
        const subItems = Array.isArray(item.it) ? (item.it as RawShape[]) : [];
        evaluateShapeItems(
          subItems.slice(0, MAX_SHAPES_PER_LIST),
          frame,
          localMatrix,
          localOpacity,
          tintHex,
          out,
          itemKey,
          depth + 1,
          activeTrim,
        );
        break;
      }
      case 'el': {
        const p = evaluateVector(VectorPropSchema.safeParse(item.p).data, frame, [0, 0]);
        const s = evaluateVector(VectorPropSchema.safeParse(item.s).data, frame, [0, 0]);
        collectedPaths.push(
          ellipseToPathData(p[0] ?? 0, p[1] ?? 0, Math.abs(s[0] ?? 0), Math.abs(s[1] ?? 0)),
        );
        break;
      }
      case 'rc': {
        const p = evaluateVector(VectorPropSchema.safeParse(item.p).data, frame, [0, 0]);
        const s = evaluateVector(VectorPropSchema.safeParse(item.s).data, frame, [0, 0]);
        const r = evaluateScalar(ScalarPropSchema.safeParse(item.r).data, frame, 0);
        collectedPaths.push(
          rectToPathData(p[0] ?? 0, p[1] ?? 0, Math.abs(s[0] ?? 0), Math.abs(s[1] ?? 0), r),
        );
        break;
      }
      case 'sr': {
        const p = evaluateVector(VectorPropSchema.safeParse(item.p).data, frame, [0, 0]);
        const isStar = item.sy !== 2;
        const pts = evaluateScalar(ScalarPropSchema.safeParse(item.pt).data, frame, 5);
        const outerR = evaluateScalar(ScalarPropSchema.safeParse(item.or).data, frame, 40);
        const innerR = evaluateScalar(ScalarPropSchema.safeParse(item.ir).data, frame, 20);
        const rot = evaluateScalar(ScalarPropSchema.safeParse(item.r).data, frame, 0);
        collectedPaths.push(polystarToPathData(p[0] ?? 0, p[1] ?? 0, isStar, pts, outerR, innerR, rot));
        break;
      }
      case 'sh': {
        const ks = PathPropSchema.safeParse(item.ks);
        if (ks.success) {
          const pd = evaluatePath(ks.data, frame);
          if (pd) collectedPaths.push(pd);
        }
        break;
      }
      case 'tm': {
        const s = evaluateScalar(ScalarPropSchema.safeParse(item.s).data, frame, 0);
        const e = evaluateScalar(ScalarPropSchema.safeParse(item.e).data, frame, 100);
        const o = evaluateScalar(ScalarPropSchema.safeParse(item.o).data, frame, 0);
        activeTrim = { start: s, end: e, offsetDeg: o };
        break;
      }
      case 'fl': {
        if (collectedPaths.length === 0) break;
        const c = evaluateVector(VectorPropSchema.safeParse(item.c).data, frame, [0, 0, 0, 1]);
        const o = clamp(evaluateScalar(ScalarPropSchema.safeParse(item.o).data, frame, 100) / 100, 0, 1);
        const fillRule = item.r === 2 ? 'evenodd' : 'nonzero';
        const d = collectedPaths.map(pathDataToSvgD).filter(Boolean).join(' ');
        if (d) {
          out.push({
            kind: 'path',
            key: itemKey,
            transform: transformStr,
            opacity: r2(localOpacity),
            d,
            fill: lottieColorToHex(c, tintHex),
            fillOpacity: r2(o * clamp(c[3] ?? 1, 0, 1)),
            fillRule,
            stroke: 'none',
            strokeOpacity: 0,
            strokeWidth: 0,
            lineCap: 'butt',
            lineJoin: 'miter',
            miterLimit: 4,
          });
        }
        break;
      }
      case 'st': {
        if (collectedPaths.length === 0) break;
        const c = evaluateVector(VectorPropSchema.safeParse(item.c).data, frame, [0, 0, 0, 1]);
        const o = clamp(evaluateScalar(ScalarPropSchema.safeParse(item.o).data, frame, 100) / 100, 0, 1);
        const w = Math.max(0, evaluateScalar(ScalarPropSchema.safeParse(item.w).data, frame, 1));
        if (w <= 0) break;

        let dashArray: string | undefined;
        let dashOffset: number | undefined;
        if (Array.isArray(item.d)) {
          const parsedDashes = z.array(DashItemSchema).max(16).safeParse(item.d);
          if (parsedDashes.success) {
            const vals: number[] = [];
            for (const dItem of parsedDashes.data) {
              const v = evaluateScalar(dItem.v, frame, 0);
              if (dItem.n === 'o') dashOffset = r2(v);
              else vals.push(r2(Math.max(0, v)));
            }
            if (vals.length > 0 && vals.some((v) => v > 0)) {
              dashArray = vals.join(' ');
            }
          }
        }

        const d = collectedPaths
          .map((pd) => (activeTrim ? trimPathDataToSvgD(pd, activeTrim) : pathDataToSvgD(pd)))
          .filter(Boolean)
          .join(' ');
        if (d) {
          out.push({
            kind: 'path',
            key: itemKey,
            transform: transformStr,
            opacity: r2(localOpacity),
            d,
            fill: 'none',
            fillOpacity: 0,
            fillRule: 'nonzero',
            stroke: lottieColorToHex(c, tintHex),
            strokeOpacity: r2(o * clamp(c[3] ?? 1, 0, 1)),
            strokeWidth: r2(w),
            lineCap: resolveLineCap(typeof item.lc === 'number' ? item.lc : undefined),
            lineJoin: resolveLineJoin(typeof item.lj === 'number' ? item.lj : undefined),
            miterLimit: typeof item.ml === 'number' && Number.isFinite(item.ml) ? r2(item.ml) : 4,
            dashArray,
            dashOffset,
          });
        }
        break;
      }
      default:
        break;
    }
  }
}

function resolveLayerWorldTransform(
  layer: LottieLayer,
  layerMap: Map<number, LottieLayer>,
  lottieFrame: number,
  depth = 0,
): { matrix: Matrix2D; opacity: number } {
  const sr = layer.sr && layer.sr > 0 ? layer.sr : 1;
  const st = layer.st ?? 0;
  const localTime = (lottieFrame - st) / sr;
  const local = buildTransformMatrix(layer.ks, localTime);

  if (layer.parent === undefined || depth >= MAX_PARENT_DEPTH) {
    return local;
  }
  const parentLayer = layerMap.get(layer.parent);
  if (!parentLayer || parentLayer === layer) return local;
  const parentWorld = resolveLayerWorldTransform(parentLayer, layerMap, lottieFrame, depth + 1);
  // In Lottie, parenting inherits transform matrix, NOT opacity.
  return {
    matrix: multiplyMatrices(parentWorld.matrix, local.matrix),
    opacity: local.opacity,
  };
}

/**
 * Evaluates a validated LottieDocument at a composition frame (using composition fps, speed, loop, and optional tintColor).
 * Pure deterministic function of frame.
 */
export function evaluateLottieFrame(
  doc: LottieDocument,
  frame: number,
  compositionFps: number,
  options: { speed?: number; loop?: boolean; tintColor?: string } = {},
): EvaluatedLottieFrame {
  const speed = Number.isFinite(options.speed) && (options.speed ?? 0) > 0 ? (options.speed as number) : 1;
  const loop = options.loop ?? true;
  const tintHex = options.tintColor ? normalizeHexColor(options.tintColor) : null;

  const span = Math.max(0.001, doc.op - doc.ip);
  const compFps = compositionFps > 0 ? compositionFps : 30;
  const rawFrame = (Math.max(0, frame) / compFps) * doc.fr * speed;
  const lottieFrame = loop ? doc.ip + (rawFrame % span) : doc.ip + clamp(rawFrame, 0, span - 0.001);

  const layerMap = new Map<number, LottieLayer>();
  for (const layer of doc.layers) {
    if (layer.ind !== undefined) layerMap.set(layer.ind, layer);
  }

  const primitives: EvaluatedSvgPrimitive[] = [];
  // Lottie layers array is stacked top-to-bottom; render bottom-to-top in SVG.
  for (let idx = doc.layers.length - 1; idx >= 0; idx--) {
    const layer = doc.layers[idx];
    if (!layer || layer.hd === true) continue;
    const ip = layer.ip ?? doc.ip;
    const op = layer.op ?? doc.op;
    if (lottieFrame < ip || lottieFrame >= op) continue;

    const sr = layer.sr && layer.sr > 0 ? layer.sr : 1;
    const st = layer.st ?? 0;
    const localTime = (lottieFrame - st) / sr;
    const world = resolveLayerWorldTransform(layer, layerMap, lottieFrame);
    if (world.opacity <= 0.001) continue;

    if (layer.ty === 1) {
      const solidFill = tintHex ?? normalizeHexColor(layer.sc ?? '#000000') ?? '#000000';
      primitives.push({
        kind: 'solid',
        key: `L${idx}`,
        transform: formatSvgMatrix(world.matrix),
        opacity: r2(world.opacity),
        width: Math.max(0, layer.sw ?? doc.w),
        height: Math.max(0, layer.sh ?? doc.h),
        fill: solidFill,
      });
    } else if (layer.ty === 4 && layer.shapes) {
      evaluateShapeItems(
        layer.shapes as RawShape[],
        localTime,
        world.matrix,
        world.opacity,
        tintHex,
        primitives,
        `L${idx}`,
        0,
        null,
      );
    }
  }

  return { width: doc.w, height: doc.h, primitives };
}

// ── 4 Built-in Preset Lottie v5 Documents ─────────────────────────────────────────────────────────────────────

const ease = (x1: number, y1: number, x2: number, y2: number) => ({
  o: { x: x1, y: y1 },
  i: { x: x2, y: y2 },
});

const CHECK_BURST_JSON: LottieDocument = {
  fr: 30,
  ip: 0,
  op: 60,
  w: 200,
  h: 200,
  layers: [
    // Checkmark stroke draw-on via trim path (ty: 4, tm)
    {
      ty: 4,
      ind: 1,
      nm: 'Check',
      ip: 0,
      op: 60,
      ks: { p: { a: 0, k: [100, 100] }, s: { a: 0, k: [100, 100] }, o: { a: 0, k: 100 } },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  c: false,
                  v: [
                    [-28, 2],
                    [-8, 22],
                    [30, -20],
                  ],
                  i: [
                    [0, 0],
                    [0, 0],
                    [0, 0],
                  ],
                  o: [
                    [0, 0],
                    [0, 0],
                    [0, 0],
                  ],
                },
              },
            },
            {
              ty: 'tm',
              s: { a: 0, k: 0 },
              e: {
                a: 1,
                k: [
                  { t: 10, s: [0], e: [100], ...ease(0.22, 1, 0.36, 1) },
                  { t: 30, s: [100] },
                ],
              },
              o: { a: 0, k: 0 },
            },
            {
              ty: 'st',
              c: { a: 0, k: [1, 1, 1, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 13 },
              lc: 2,
              lj: 2,
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Burst sparkles around badge
    {
      ty: 4,
      ind: 2,
      nm: 'Burst',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 14, s: [40, 40], e: [130, 130], ...ease(0.16, 1, 0.3, 1) },
            { t: 42, s: [130, 130] },
          ],
        },
        o: {
          a: 1,
          k: [
            { t: 14, s: [0], e: [100] },
            { t: 20, s: [100], e: [0] },
            { t: 44, s: [0] },
          ],
        },
        r: {
          a: 1,
          k: [
            { t: 14, s: [0], e: [30], ...ease(0.2, 0.8, 0.2, 1) },
            { t: 44, s: [30] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [148, 148] } },
            {
              ty: 'st',
              c: { a: 0, k: [0.204, 0.827, 0.6, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 6 },
              lc: 2,
              d: [
                { n: 'd', v: { a: 0, k: 10 } },
                { n: 'g', v: { a: 0, k: 48 } },
              ],
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Badge disc
    {
      ty: 4,
      ind: 3,
      nm: 'Badge',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [0, 0], e: [112, 112], ...ease(0.2, 1.3, 0.35, 1) },
            { t: 16, s: [112, 112], e: [100, 100], ...ease(0.3, 0, 0.4, 1) },
            { t: 26, s: [100, 100] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [122, 122] } },
            { ty: 'fl', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
  ],
};

const LOADING_ORBIT_JSON: LottieDocument = {
  fr: 30,
  ip: 0,
  op: 60,
  w: 200,
  h: 200,
  layers: [
    // Orbiting dot parented to spinning null
    {
      ty: 4,
      ind: 2,
      parent: 1,
      nm: 'OrbitDot',
      ip: 0,
      op: 60,
      ks: { p: { a: 0, k: [0, -68] }, s: { a: 0, k: [100, 100] }, o: { a: 0, k: 100 } },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] } },
            { ty: 'fl', c: { a: 0, k: [0.133, 0.827, 0.933, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    {
      ty: 3,
      ind: 1,
      nm: 'OrbitCenter',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        r: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [360] },
            { t: 60, s: [360] },
          ],
        },
      },
    },
    // Inner counter-rotating arc
    {
      ty: 4,
      ind: 3,
      nm: 'InnerArc',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        r: {
          a: 1,
          k: [
            { t: 0, s: [360], e: [0] },
            { t: 60, s: [0] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [88, 88] } },
            {
              ty: 'tm',
              s: { a: 0, k: 0 },
              e: {
                a: 1,
                k: [
                  { t: 0, s: [25], e: [72], ...ease(0.45, 0, 0.55, 1) },
                  { t: 30, s: [72], e: [25], ...ease(0.45, 0, 0.55, 1) },
                  { t: 60, s: [25] },
                ],
              },
              o: { a: 0, k: 0 },
            },
            {
              ty: 'st',
              c: { a: 0, k: [0.388, 0.4, 0.945, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 10 },
              lc: 2,
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Outer track ring
    {
      ty: 4,
      ind: 4,
      nm: 'OuterTrack',
      ip: 0,
      op: 60,
      ks: { p: { a: 0, k: [100, 100] }, o: { a: 0, k: 25 } },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [136, 136] } },
            {
              ty: 'st',
              c: { a: 0, k: [0.58, 0.64, 0.72, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 8 },
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
  ],
};

const SPARKLE_POP_JSON: LottieDocument = {
  fr: 30,
  ip: 0,
  op: 60,
  w: 200,
  h: 200,
  layers: [
    // Small top-right sparkle
    {
      ty: 4,
      ind: 1,
      nm: 'SparkleTop',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [144, 58] },
        s: {
          a: 1,
          k: [
            { t: 10, s: [0, 0], e: [100, 100], ...ease(0.2, 1.3, 0.4, 1) },
            { t: 28, s: [100, 100], e: [0, 0], ...ease(0.5, 0, 0.8, 0.2) },
            { t: 52, s: [0, 0] },
          ],
        },
        r: {
          a: 1,
          k: [
            { t: 10, s: [-25], e: [45] },
            { t: 52, s: [45] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sr',
              sy: 1,
              pt: { a: 0, k: 4 },
              p: { a: 0, k: [0, 0] },
              or: { a: 0, k: 24 },
              ir: { a: 0, k: 7 },
              r: { a: 0, k: 0 },
            },
            { ty: 'fl', c: { a: 0, k: [0.984, 0.749, 0.141, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Small bottom-left sparkle
    {
      ty: 4,
      ind: 2,
      nm: 'SparkleBottom',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [56, 146] },
        s: {
          a: 1,
          k: [
            { t: 16, s: [0, 0], e: [95, 95], ...ease(0.2, 1.25, 0.4, 1) },
            { t: 34, s: [95, 95], e: [0, 0], ...ease(0.5, 0, 0.8, 0.2) },
            { t: 58, s: [0, 0] },
          ],
        },
        r: {
          a: 1,
          k: [
            { t: 16, s: [15], e: [-40] },
            { t: 58, s: [-40] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sr',
              sy: 1,
              pt: { a: 0, k: 4 },
              p: { a: 0, k: [0, 0] },
              or: { a: 0, k: 20 },
              ir: { a: 0, k: 6 },
              r: { a: 0, k: 0 },
            },
            { ty: 'fl', c: { a: 0, k: [0.925, 0.282, 0.6, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Center hero sparkle
    {
      ty: 4,
      ind: 3,
      nm: 'SparkleMain',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [20, 20], e: [115, 115], ...ease(0.2, 1.35, 0.35, 1) },
            { t: 22, s: [115, 115], e: [85, 85], ...ease(0.42, 0, 0.58, 1) },
            { t: 44, s: [85, 85], e: [20, 20], ...ease(0.42, 0, 0.58, 1) },
            { t: 60, s: [20, 20] },
          ],
        },
        r: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [90], ...ease(0.42, 0, 0.58, 1) },
            { t: 60, s: [90] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sr',
              sy: 1,
              pt: { a: 0, k: 4 },
              p: { a: 0, k: [0, 0] },
              or: { a: 0, k: 56 },
              ir: { a: 0, k: 16 },
              r: { a: 0, k: 0 },
            },
            { ty: 'fl', c: { a: 0, k: [0.388, 0.4, 0.945, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
  ],
};

const PULSE_RINGS_JSON: LottieDocument = {
  fr: 30,
  ip: 0,
  op: 60,
  w: 200,
  h: 200,
  layers: [
    // Pulsing center dot
    {
      ty: 4,
      ind: 1,
      nm: 'Core',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [92, 92], e: [112, 112], ...ease(0.42, 0, 0.58, 1) },
            { t: 30, s: [112, 112], e: [92, 92], ...ease(0.42, 0, 0.58, 1) },
            { t: 60, s: [92, 92] },
          ],
        },
        o: { a: 0, k: 100 },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [48, 48] } },
            { ty: 'fl', c: { a: 0, k: [0.231, 0.51, 0.965, 1] }, o: { a: 0, k: 100 } },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Outer ring wave 1
    {
      ty: 4,
      ind: 2,
      nm: 'RingA',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [32, 32], e: [118, 118], ...ease(0.16, 1, 0.3, 1) },
            { t: 54, s: [118, 118] },
          ],
        },
        o: {
          a: 1,
          k: [
            { t: 0, s: [85], e: [0] },
            { t: 54, s: [0] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [148, 148] } },
            {
              ty: 'st',
              c: { a: 0, k: [0.231, 0.51, 0.965, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 8 },
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
    // Outer ring wave 2 (staggered)
    {
      ty: 4,
      ind: 3,
      nm: 'RingB',
      ip: 0,
      op: 60,
      ks: {
        p: { a: 0, k: [100, 100] },
        s: {
          a: 1,
          k: [
            { t: 20, s: [32, 32], e: [118, 118], ...ease(0.16, 1, 0.3, 1) },
            { t: 60, s: [118, 118] },
          ],
        },
        o: {
          a: 1,
          k: [
            { t: 20, s: [85], e: [0] },
            { t: 60, s: [0] },
          ],
        },
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [148, 148] } },
            {
              ty: 'st',
              c: { a: 0, k: [0.133, 0.827, 0.933, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 6 },
            },
            {
              ty: 'tr',
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    },
  ],
};

export const LOTTIE_PRESETS: Record<LottiePresetName, LottieDocument> = Object.freeze({
  checkBurst: CHECK_BURST_JSON,
  loadingOrbit: LOADING_ORBIT_JSON,
  sparklePop: SPARKLE_POP_JSON,
  pulseRings: PULSE_RINGS_JSON,
});

export function resolveLottieDocument(preset: string, customJson?: string): ParseLottieResult {
  if (preset !== 'custom') {
    if (Object.hasOwn(LOTTIE_PRESETS, preset)) {
      return { ok: true, doc: LOTTIE_PRESETS[preset as LottiePresetName] };
    }
    return { ok: true, doc: LOTTIE_PRESETS.checkBurst };
  }
  return parseLottieJson(customJson ?? '');
}
