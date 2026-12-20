/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic hand-drawn stroke passes */
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, hash01, type Pt, r2, windowProgress } from './artMath';

const easeInOutCubic = (t: number) => {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

/** Signed deterministic jitter in [-amp, amp]. */
function jitter(seed: number, idx: number, amp: number, salt = 0): number {
  return (hash01(seed, idx, salt) * 2 - 1) * amp;
}

/** Converts a polyline into a hand-drawn quadratic Bezier path with seeded wobble on control points. */
function wobblyPath(pts: Pt[], seed: number, amp: number, closed = false): string {
  const first = pts[0];
  if (pts.length < 2 || !first) return '';
  let d = `M${r2(first[0] + jitter(seed, 0, amp * 0.6, 1))} ${r2(first[1] + jitter(seed, 0, amp * 0.6, 2))}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (!prev || !curr) continue;
    const cx = (prev[0] + curr[0]) / 2 + jitter(seed, i, amp * 1.15, 3);
    const cy = (prev[1] + curr[1]) / 2 + jitter(seed, i, amp * 1.15, 4);
    const ex = curr[0] + jitter(seed, i, amp * 0.55, 5);
    const ey = curr[1] + jitter(seed, i, amp * 0.55, 6);
    d += `Q${r2(cx)} ${r2(cy)} ${r2(ex)} ${r2(ey)}`;
  }
  return closed ? `${d}Z` : d;
}

/** Subdivides a segment between two points so long strokes pick up natural hand tremor. */
function subdivide(a: Pt, b: Pt, segs = 5): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  return out;
}

type BuiltShape = {
  strokes: string[];
  fill?: string;
  linecap?: 'round' | 'square';
  opacityMult?: number;
};

function buildRoughShape(kind: string, w: number, h: number, seed: number, roughness: number): BuiltShape {
  const hw = w / 2;
  const hh = h / 2;
  const amp = roughness * 2.6;

  switch (kind) {
    case 'circle': {
      const r = Math.min(hw, hh);
      const steps = 20;
      const pts: Pt[] = [];
      for (let i = 0; i <= steps; i++) {
        const ang = -Math.PI * 0.55 + (i / steps) * Math.PI * 2.1;
        const rad = r + jitter(seed, i, amp * 0.75, 9);
        pts.push([Math.cos(ang) * rad, Math.sin(ang) * rad]);
      }
      const d = wobblyPath(pts, seed, amp * 0.7);
      return { strokes: [d], fill: wobblyPath(pts.slice(0, -1), seed, amp * 0.4, true) };
    }
    case 'ellipse': {
      const steps = 22;
      const pts: Pt[] = [];
      for (let i = 0; i <= steps; i++) {
        const ang = -Math.PI * 0.58 + (i / steps) * Math.PI * 2.14;
        const jx = jitter(seed, i, amp * 0.8, 10);
        const jy = jitter(seed, i, amp * 0.8, 11);
        pts.push([Math.cos(ang) * hw + jx, Math.sin(ang) * hh + jy]);
      }
      const d = wobblyPath(pts, seed, amp * 0.7);
      return { strokes: [d], fill: wobblyPath(pts.slice(0, -1), seed, amp * 0.4, true) };
    }
    case 'doubleUnderline': {
      const gap = clamp(h * 0.36, 12, 34);
      const topPts = Array.from({ length: 10 }, (_, i) => {
        const u = i / 9;
        return [-hw + u * w, -gap / 2 + Math.sin(u * Math.PI) * -hh * 0.08] as Pt;
      });
      const botPts = Array.from({ length: 10 }, (_, i) => {
        const u = i / 9;
        return [-hw + w * 0.04 + u * w * 0.92, gap / 2 + Math.sin(u * Math.PI) * -hh * 0.06] as Pt;
      });
      return {
        strokes: [wobblyPath(topPts, seed, amp), wobblyPath(botPts, seed + 53, amp)],
      };
    }
    case 'arrow': {
      const shaftPts: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const x = -hw + u * w * 0.96;
        const y = Math.sin(u * Math.PI) * -hh * 0.45;
        shaftPts.push([x, y]);
      }
      const tipX = hw * 0.92;
      const tipY = 0;
      const headLen = clamp(Math.min(w, h) * 0.45, 22, 74);
      const tip: Pt = [tipX, tipY];
      const wStart: Pt = [tipX - headLen * 0.86, tipY - headLen * 0.56];
      const wEnd: Pt = [tipX - headLen * 0.82, tipY + headLen * 0.54];
      return {
        strokes: [
          wobblyPath(shaftPts, seed, amp),
          wobblyPath(
            [...subdivide(wStart, tip, 3), ...subdivide(tip, wEnd, 3).slice(1)],
            seed + 71,
            amp * 0.8,
          ),
        ],
      };
    }
    case 'bracket': {
      const bw = Math.min(w * 0.35, 72);
      const pts: Pt[] = [
        [bw * 0.55, -hh],
        [-bw * 0.15, -hh + hh * 0.12],
        [-bw * 0.1, -hh * 0.25],
        [-bw * 0.65, 0],
        [-bw * 0.1, hh * 0.25],
        [-bw * 0.15, hh - hh * 0.12],
        [bw * 0.55, hh],
      ];
      return { strokes: [wobblyPath(pts, seed, amp)] };
    }
    case 'box': {
      const over = Math.min(12, amp * 2);
      const top = subdivide([-hw - over * 0.4, -hh], [hw + over, -hh], 5);
      const right = subdivide([hw, -hh - over * 0.4], [hw, hh + over], 5);
      const bottom = subdivide([hw + over * 0.4, hh], [-hw - over, hh], 5);
      const left = subdivide([-hw, hh + over * 0.4], [-hw, -hh - over], 5);
      const fillPts: Pt[] = [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
      ];
      return {
        strokes: [
          wobblyPath(top, seed, amp),
          wobblyPath(right, seed + 17, amp),
          wobblyPath(bottom, seed + 31, amp),
          wobblyPath(left, seed + 47, amp),
        ],
        fill: wobblyPath(fillPts, seed + 9, amp * 0.45, true),
      };
    }
    case 'star': {
      const outer = Math.min(hw, hh);
      // Single-stroke 5-point drawing order: 0 -> 2 -> 4 -> 1 -> 3 -> 0
      const order = [0, 2, 4, 1, 3, 0];
      const vertices = order.map((idx) => {
        const ang = -Math.PI / 2 + (idx / 5) * Math.PI * 2;
        return [Math.cos(ang) * outer, Math.sin(ang) * outer] as Pt;
      });
      const pts: Pt[] = [];
      for (let i = 0; i < vertices.length - 1; i++) {
        const a = vertices[i];
        const b = vertices[i + 1];
        if (!a || !b) continue;
        pts.push(...subdivide(a, b, 4).slice(i === 0 ? 0 : 1));
      }
      const hull: Pt[] = Array.from({ length: 10 }, (_, i) => {
        const ang = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        const rad = i % 2 === 0 ? outer : outer * 0.4;
        return [Math.cos(ang) * rad, Math.sin(ang) * rad];
      });
      return {
        strokes: [wobblyPath(pts, seed, amp * 0.8)],
        fill: wobblyPath(hull, seed + 13, amp * 0.35, true),
      };
    }
    case 'checkmark': {
      const p1: Pt = [-hw * 0.72, hh * 0.08];
      const p2: Pt = [-hw * 0.16, hh * 0.68];
      const p3: Pt = [hw * 0.78, -hh * 0.68];
      const pts = [...subdivide(p1, p2, 4), ...subdivide(p2, p3, 6).slice(1)];
      return { strokes: [wobblyPath(pts, seed, amp * 0.85)] };
    }
    case 'highlightSwipe': {
      const pts: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const x = -hw + u * w;
        const y = -hh * 0.04 + (u - 0.5) * -hh * 0.12 + Math.sin(u * Math.PI * 2.5) * amp * 0.45;
        pts.push([x, y]);
      }
      return { strokes: [wobblyPath(pts, seed, amp * 0.5)], linecap: 'square', opacityMult: 0.58 };
    }
    case 'squiggle': {
      const waves = Math.max(3, Math.round(w / 90));
      const steps = waves * 8;
      const pts: Pt[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        pts.push([-hw + u * w, Math.sin(u * Math.PI * 2 * waves) * hh * 0.38]);
      }
      return { strokes: [wobblyPath(pts, seed, amp * 0.55)] };
    }
    default: {
      // underline
      const pts: Pt[] = Array.from({ length: 12 }, (_, i) => {
        const u = i / 11;
        return [-hw + u * w, Math.sin(u * Math.PI) * -Math.min(18, hh * 0.18)] as Pt;
      });
      return { strokes: [wobblyPath(pts, seed, amp)] };
    }
  }
}

export function RoughShape({ frame, width: frameW, height: frameH, props }: MotionComponentProps) {
  const kind = str(props.kind, 'underline');
  const w = clamp(num(props.width, 420), 20, 2400);
  const h = clamp(num(props.height, 180), 20, 2400);
  const strokeColor = str(props.strokeColor, '#facc15');
  const fillColor = str(props.fillColor, '#facc15');
  const fillOpacity = clamp(num(props.fillOpacity, 0), 0, 1);
  const strokeWidth = clamp(num(props.strokeWidth, 10), 1, 80);
  const roughness = clamp(num(props.roughness, 1.5), 0, 4);
  const passes = clamp(Math.round(num(props.passes, 2)), 1, 3);
  const drawStart = num(props.drawStart, 0);
  const drawFrames = Math.max(1, num(props.drawFrames, 18));
  const eraseStart = num(props.eraseStart, -1);
  const eraseFrames = Math.max(1, num(props.eraseFrames, 12));
  const boilFrames = clamp(Math.round(num(props.boilFrames, 0)), 0, 30);
  const seed = Math.round(num(props.seed, 1));
  const rotation = num(props.rotation, 0);

  const boilStep = boilFrames > 0 ? Math.floor(frame / boilFrames) : 0;
  const pad = Math.ceil(strokeWidth * 2 + roughness * 18 + 24);
  const svgW = w + pad * 2;
  const svgH = h + pad * 2;

  const baseFill = buildRoughShape(kind, w, h, seed * 101 + boilStep * 997, roughness);
  const drawOverall = easeOutCubic(windowProgress(frame, drawStart, drawFrames));
  const eraseOverall =
    eraseStart >= 0 && frame >= eraseStart
      ? easeInOutCubic(windowProgress(frame, eraseStart, eraseFrames))
      : 0;
  const fillAlpha = r2(fillOpacity * clamp(drawOverall - eraseOverall, 0, 1));

  return (
    <div
      data-rough-shape={kind}
      data-boil-step={boilStep}
      style={{
        position: 'absolute',
        left: r2((frameW - svgW) / 2),
        top: r2((frameH - svgH) / 2),
        width: svgW,
        height: svgH,
        transform: `rotate(${r2(rotation)}deg)`,
        transformOrigin: 'center',
        pointerEvents: 'none',
      }}
    >
      <svg
        width={svgW}
        height={svgH}
        viewBox={`${-svgW / 2} ${-svgH / 2} ${svgW} ${svgH}`}
        style={{ overflow: 'visible' }}
        role="img"
        aria-label={`Hand-drawn ${kind}`}
      >
        {baseFill.fill && fillAlpha > 0 ? (
          <path d={baseFill.fill} fill={fillColor} fillOpacity={fillAlpha} stroke="none" />
        ) : null}
        {Array.from({ length: passes }, (_, passIdx) => {
          const passSeed = seed * 101 + passIdx * 31 + boilStep * 997;
          const built = buildRoughShape(kind, w, h, passSeed, roughness);
          const passDelay = passIdx * 2;
          const pDraw = easeOutCubic(windowProgress(frame, drawStart + passDelay, drawFrames));
          const pErase =
            eraseStart >= 0 && frame >= eraseStart + passDelay
              ? easeInOutCubic(windowProgress(frame, eraseStart + passDelay, eraseFrames))
              : 0;
          const visible = pDraw > 0 && pErase < 1;
          const dashOffset = pErase > 0 ? r2(pErase) : r2(1 - pDraw);
          const baseOpacity = (built.opacityMult ?? 1) * (passIdx === 0 ? 1 : passIdx === 1 ? 0.68 : 0.45);
          const passWidth = r2(strokeWidth * (passIdx === 0 ? 1 : passIdx === 1 ? 0.84 : 0.72));

          return (
            <g key={passIdx} opacity={visible ? r2(baseOpacity) : 0}>
              {built.strokes.map((d, si) => (
                <path
                  key={si}
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={passWidth}
                  strokeLinecap={built.linecap ?? 'round'}
                  strokeLinejoin="round"
                  pathLength={1}
                  strokeDasharray="1 1"
                  strokeDashoffset={dashOffset}
                />
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
