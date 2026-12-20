import type { MotionComponentProps } from '../index';
import { CURSOR_SHAPES, type CursorShape } from './Pointer';

type Pt = [number, number];

/** Small seeded PRNG (mulberry32): the same seed always gives the same wobble. */
export function seeded(seed: number): () => number {
  let a = (Math.floor(seed) + 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Open Catmull-Rom spline through the points, as cubic Bezier segments. */
function smooth(pts: Pt[]): string {
  const first = pts[0];
  if (!first) return '';
  let d = `M${r2(first[0])} ${r2(first[1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)] as Pt;
    const p1 = pts[i] as Pt;
    const p2 = pts[i + 1] as Pt;
    const p3 = pts[Math.min(pts.length - 1, i + 2)] as Pt;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(p2[0])} ${r2(p2[1])}`;
  }
  return d;
}

function along(a: Pt, b: Pt, steps: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++)
    out.push([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
  return out;
}

export type ScribbleShape = 'ellipse' | 'ellipseLoose' | 'underline' | 'box' | 'arrow';

/** SVG path data (centred on 0,0) of the scribble. Pure: depends only on its arguments. */
export function scribblePath(
  shape: ScribbleShape,
  width: number,
  height: number,
  roughness: number,
  loops: number,
  seed: number,
): string {
  const rnd = seeded(seed);
  const jit = (amount: number) => (rnd() * 2 - 1) * amount * roughness;
  const hw = width / 2;
  const hh = height / 2;
  const unit = Math.min(width, height);
  if (shape === 'ellipse') {
    const turns = Math.min(1.4, Math.max(1, loops));
    const n = Math.max(12, Math.round(28 * turns));
    const start = -2.2 + jit(0.3);
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const a = start + t * turns * Math.PI * 2;
      // The second lap drifts outward, so the overshoot does not retrace the start.
      const drift = 1 + (turns - 1) * 0.35 * t + jit(0.08) * (i === 0 ? 0.3 : 1);
      pts.push([Math.cos(a) * hw * drift + jit(unit * 0.04), Math.sin(a) * hh * drift + jit(unit * 0.04)]);
    }
    return smooth(pts);
  }
  if (shape === 'ellipseLoose') {
    // A quick loop by hand: an egg-ish orbit that starts inside, ends outside and crosses past its start.
    const turns = 1.12 + Math.max(0, loops - 1) * 0.3;
    const n = 36;
    const start = -2.5 + jit(0.4);
    const squash = 0.08 + rnd() * 0.06;
    const phase = rnd() * Math.PI * 2;
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const a = start + t * turns * Math.PI * 2;
      const r = 0.9 + 0.2 * t + squash * Math.sin(a * 2 + phase) + jit(0.05);
      pts.push([Math.cos(a) * hw * r + jit(unit * 0.03), Math.sin(a) * hh * r + jit(unit * 0.03)]);
    }
    return smooth(pts);
  }
  if (shape === 'underline') {
    const pts = along([-hw, jit(unit * 0.1)], [hw, jit(unit * 0.1)], 8).map(
      ([x, y], i): Pt => [x + jit(width * 0.015), y + hh * 0.2 + Math.sin(i * 0.9) * jit(unit * 0.15)],
    );
    return smooth(pts);
  }
  if (shape === 'box') {
    const o = Math.min(hw, hh) * 0.12; // corners overshoot like a quick marker box
    const c = (x: number, y: number): Pt => [x + jit(unit * 0.05), y + jit(unit * 0.05)];
    const corners: Pt[] = [
      c(-hw - o, -hh),
      c(hw, -hh - o),
      c(hw + o, hh),
      c(-hw, hh + o),
      c(-hw - o * 0.4, -hh + o),
    ];
    const pts: Pt[] = [];
    for (let i = 0; i < corners.length - 1; i++) {
      const seg = along(corners[i] as Pt, corners[i + 1] as Pt, 3);
      pts.push(
        ...(i === 0 ? seg : seg.slice(1)).map(([x, y]): Pt => [x + jit(unit * 0.02), y + jit(unit * 0.02)]),
      );
    }
    return smooth(pts);
  }
  // arrow: a slightly bowed shaft from the left to the right, then a two-stroke head.
  const bow = height * 0.35;
  const tail: Pt = [-hw, hh * 0.4 + jit(unit * 0.1)];
  const tip: Pt = [hw, -hh * 0.2 + jit(unit * 0.1)];
  const shaft: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    shaft.push([
      tail[0] + (tip[0] - tail[0]) * t + jit(width * 0.01),
      tail[1] + (tip[1] - tail[1]) * t - Math.sin(t * Math.PI) * bow + jit(unit * 0.03),
    ]);
  }
  const prev = shaft[6] as Pt;
  const ang = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  const len = Math.min(width, height * 2) * 0.22;
  const wing = (s: number): Pt => [
    tip[0] - Math.cos(ang + s * 0.5) * len + jit(len * 0.15),
    tip[1] - Math.sin(ang + s * 0.5) * len + jit(len * 0.15),
  ];
  const w1 = wing(1);
  const w2 = wing(-1);
  return `${smooth(shaft)}L${r2(w1[0])} ${r2(w1[1])}M${r2(tip[0])} ${r2(tip[1])}L${r2(w2[0])} ${r2(w2[1])}`;
}

/** Point on path data made of absolute M, C and L commands (what `scribblePath` emits) at a fraction of its length. */
export function pathPointAt(d: string, fraction: number): { x: number; y: number; angle: number } {
  const pts: { x: number; y: number; jump: boolean }[] = [];
  const tokens = d.match(/[MCL]|-?\d*\.?\d+/g) ?? [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const t = tokens[i] as string;
    if (t === 'M' || t === 'C' || t === 'L') {
      cmd = t;
      i++;
    }
    if (cmd === 'M') {
      cx = num();
      cy = num();
      pts.push({ x: cx, y: cy, jump: true });
    } else if (cmd === 'L') {
      cx = num();
      cy = num();
      pts.push({ x: cx, y: cy, jump: false });
    } else if (cmd === 'C') {
      const [x1, y1, x2, y2, x3, y3] = [num(), num(), num(), num(), num(), num()] as number[] as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      for (let k = 1; k <= 10; k++) {
        const t2 = k / 10;
        const u = 1 - t2;
        pts.push({
          x: u ** 3 * cx + 3 * u * u * t2 * x1 + 3 * u * t2 * t2 * x2 + t2 ** 3 * x3,
          y: u ** 3 * cy + 3 * u * u * t2 * y1 + 3 * u * t2 * t2 * y2 + t2 ** 3 * y3,
          jump: false,
        });
      }
      cx = x3;
      cy = y3;
    } else break;
  }
  const first = pts[0];
  if (!first) return { x: 0, y: 0, angle: 0 };
  let total = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1] as { x: number; y: number };
    const b = pts[k] as { x: number; y: number; jump: boolean };
    if (!b.jump) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const target = clamp01(fraction) * total;
  let run = 0;
  let last = { x: first.x, y: first.y, angle: 0 };
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1] as { x: number; y: number };
    const b = pts[k] as { x: number; y: number; jump: boolean };
    if (b.jump) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (len > 0 && run + len >= target) {
      const f = (target - run) / len;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle };
    }
    run += len;
    last = { x: b.x, y: b.y, angle };
  }
  return last;
}

export const CURSOR_FADE_FRAMES = 6;
export const WIGGLE_FRAMES = 24;

/** Cursor pose along the stroke: position, tilt in degrees and opacity. Null when there is no cursor to draw. */
export function scribbleCursor(
  d: string,
  rotationDeg: number,
  frame: number,
  drawStart: number,
  drawFrames: number,
  reveal: { from: number; to: number },
  after: string,
): { x: number; y: number; tilt: number; opacity: number } | null {
  if (reveal.to <= 0 || reveal.from > 0.0005) return null;
  const tip = pathPointAt(d, reveal.to);
  const rad = (rotationDeg * Math.PI) / 180;
  const x = tip.x * Math.cos(rad) - tip.y * Math.sin(rad);
  const y = tip.x * Math.sin(rad) + tip.y * Math.cos(rad);
  // Lean into the direction of travel a little: horizontal strokes lean right, upward strokes lean less.
  const heading = ((tip.angle + rad) * 180) / Math.PI;
  const lean = Math.sin((heading * Math.PI) / 180) * 12;
  const doneAt = drawStart + Math.max(1, drawFrames);
  const since = frame - doneAt;
  let tilt = lean;
  let opacity = clamp01((frame - drawStart + 1) / CURSOR_FADE_FRAMES);
  if (since >= 0) {
    if (after === 'hide') opacity = 1 - clamp01(since / CURSOR_FADE_FRAMES);
    if (after === 'wiggle') tilt += Math.sin(since * 0.9) * 14 * Math.max(0, 1 - since / WIGGLE_FRAMES);
  }
  return { x, y, tilt, opacity };
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Visible part of the path as fractions of its length: from `from` (erase) to `to` (draw). */
export function scribbleReveal(
  frame: number,
  drawStart: number,
  drawFrames: number,
  eraseStart: number,
  eraseFrames: number,
): { from: number; to: number } {
  const to = easeInOut(clamp01((frame - drawStart) / Math.max(1, drawFrames)));
  const from = eraseStart > 0 ? easeInOut(clamp01((frame - eraseStart) / Math.max(1, eraseFrames))) : 0;
  return { from: Math.min(from, to), to };
}

export function Scribble({ frame, width, height, props }: MotionComponentProps) {
  const shape = (
    ['ellipse', 'ellipseLoose', 'underline', 'box', 'arrow'].includes(String(props.shape))
      ? props.shape
      : 'ellipse'
  ) as ScribbleShape;
  const w = Number(props.width);
  const h = Number(props.height);
  const strokeWidth = Number(props.strokeWidth);
  const d = scribblePath(shape, w, h, Number(props.roughness), Number(props.loops), Number(props.seed));
  const { from, to } = scribbleReveal(
    frame,
    Number(props.drawStart),
    Number(props.drawFrames),
    Number(props.eraseStart),
    Number(props.eraseFrames),
  );
  const cursorName = ['pencil', 'marker', 'hand'].includes(String(props.cursor))
    ? String(props.cursor)
    : 'none';
  const cursorShape = (CURSOR_SHAPES[cursorName] ?? CURSOR_SHAPES.pencil) as CursorShape;
  const cursorSize = Number(props.cursorSize ?? 56);
  const cursor =
    cursorName === 'none'
      ? null
      : scribbleCursor(
          d,
          Number(props.rotation),
          frame,
          Number(props.drawStart),
          Number(props.drawFrames),
          { from, to },
          String(props.cursorAfter ?? 'hide'),
        );
  const visible = to - from > 0.0005;
  const pad = strokeWidth * 2 + Math.max(w, h) * 0.3;
  const size = Math.max(w, h) + pad * 2;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg
        data-testid="scribble"
        width={size}
        height={size}
        viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
        aria-label="Scribble annotation"
        style={{ overflow: 'visible' }}
      >
        <g transform={`rotate(${Number(props.rotation)})`}>
          <path
            d={d}
            fill="none"
            stroke={String(props.color)}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray={`${r4(to - from)} 2`}
            strokeDashoffset={r4(-from)}
            opacity={visible ? 1 : 0}
          />
        </g>
        {cursor && cursorName !== 'none' && (
          <g
            data-testid="scribble-cursor"
            opacity={cursor.opacity}
            transform={`translate(${r2(cursor.x)} ${r2(cursor.y)}) rotate(${r2(cursor.tilt)}) scale(${cursorSize / 24}) translate(${-cursorShape.hot[0]} ${-cursorShape.hot[1]})`}
          >
            {cursorShape.d.map((p) => (
              <path
                key={p}
                d={p}
                fill={cursorName === 'marker' ? String(props.color) : '#ffffff'}
                stroke="#111111"
                strokeWidth={1.4}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;
