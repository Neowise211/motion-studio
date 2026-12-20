import type { Transition } from '@motion-studio/core';
import type { CSSProperties, ReactNode } from 'react';
import { ease, irisReach, mixHex, resolveOptions, TRAVEL } from './transitionGeometry';

export type FrameSize = { width: number; height: number };

export const V2_TRANSITION_KINDS = ['whipPan', 'filmBurn', 'gridWipe', 'zoomBlur', 'halftoneSpiral'] as const;
export type V2TransitionKind = (typeof V2_TRANSITION_KINDS)[number];

const V2_SET: ReadonlySet<string> = new Set(V2_TRANSITION_KINDS);

export function isV2Transition(kind: Transition['kind']): kind is V2TransitionKind {
  return V2_SET.has(kind);
}

const DEFAULT_SIZE: FrameSize = { width: 1920, height: 1080 };
const DEFAULT_FILM_BURN_COLOR = '#ff9e3d';
const DEFAULT_FILM_BURN_COLOR2 = '#fff1b8';
const DEFAULT_HALFTONE_COLOR = '#38bdf8';
const DEFAULT_HALFTONE_COLOR2 = '#f472b6';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const round2 = (n: number) => {
  if (!Number.isFinite(n)) return 0;
  const v = Math.round(n * 100) / 100;
  return v === 0 ? 0 : v;
};
const round3 = (n: number) => {
  if (!Number.isFinite(n)) return 0;
  const v = Math.round(n * 1000) / 1000;
  return v === 0 ? 0 : v;
};
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

function resolvedEasing(edge: Transition, fallback: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut') {
  return edge.options?.easing ?? fallback;
}

/** True when a v2 transition renders an SVG overlay above both clips. */
export function v2NeedsOverlay(edge: Transition): boolean {
  return edge.kind === 'filmBurn' || edge.kind === 'gridWipe' || edge.kind === 'halftoneSpiral';
}

// ---------------------------------------------------------------------------
// 1. whipPan — velocity-peaked directional camera whip with motion blur
// ---------------------------------------------------------------------------

export function whipPanBlur(
  edge: Transition,
  progress: number,
  size: FrameSize = DEFAULT_SIZE,
): { x: number; y: number } {
  const p = clamp01(progress);
  const r = resolveOptions(edge.kind, edge.options);
  const velocity = Math.sin(Math.PI * p);
  if (velocity <= 0.001) return { x: 0, y: 0 };
  const horizontal = r.direction === 'left' || r.direction === 'right';
  const travelDim = horizontal ? size.width : size.height;
  const maxBlur = Math.max(12, Math.min(64, travelDim * 0.032));
  const amount = round2(maxBlur * velocity);
  return horizontal ? { x: amount, y: 0 } : { x: 0, y: amount };
}

export function WhipPanFilter({ id, stdX, stdY }: { id: string; stdX: number; stdY: number }): ReactNode {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <filter
          id={`${id}-whip`}
          x="-10%"
          y="-10%"
          width="120%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            stdDeviation={`${round2(Math.max(0, stdX))} ${round2(Math.max(0, stdY))}`}
            edgeMode="duplicate"
          />
        </filter>
      </defs>
    </svg>
  );
}

function whipPanStyle(
  edge: Transition,
  progress: number,
  incoming: boolean,
  id: string,
  size: FrameSize,
): CSSProperties {
  const p = clamp01(progress);
  const r = resolveOptions(edge.kind, edge.options);
  const e = ease(resolvedEasing(edge, 'easeInOut'), p);
  const [tx, ty] = TRAVEL[r.direction];
  const shift = incoming ? -100 * (1 - e) : 100 * e;
  const x = round2(tx * shift);
  const y = round2(ty * shift);
  const blur = whipPanBlur(edge, p, size);
  const active = blur.x > 0 || blur.y > 0;
  return {
    transform: `translate(${x}%, ${y}%)`,
    filter: active ? `url(#${id}-whip)` : undefined,
  };
}

// ---------------------------------------------------------------------------
// 2. filmBurn — warm cinematic light-leak / exposure flash dissolve
// ---------------------------------------------------------------------------

function filmBurnColors(edge: Transition) {
  const c1 = edge.options?.edgeColor ?? DEFAULT_FILM_BURN_COLOR;
  const c2 =
    edge.options?.edgeColor2 ??
    (edge.options?.edgeColor ? mixHex(c1, '#ffffff', 0.65) : DEFAULT_FILM_BURN_COLOR2);
  return { c1, c2 };
}

function filmBurnStyle(edge: Transition, progress: number, incoming: boolean): CSSProperties {
  const p = clamp01(progress);
  const e = ease(resolvedEasing(edge, 'easeInOut'), p);
  const flare = Math.sin(Math.PI * p) ** 1.5;
  const brightness = flare > 0.001 ? round3(1 + 0.5 * flare) : 0;
  const saturate = flare > 0.001 ? round3(1 + 0.18 * flare) : 0;
  return {
    // Outgoing stays opaque underneath so the dissolve never dips to black.
    opacity: incoming ? round3(e) : 1,
    filter: flare > 0.001 ? `brightness(${brightness}) saturate(${saturate})` : undefined,
  };
}

export function FilmBurnOverlay({
  edge,
  progress,
  id,
  size,
}: {
  edge: Transition;
  progress: number;
  id: string;
  size: FrameSize;
}): ReactNode {
  const p = clamp01(progress);
  const r = resolveOptions(edge.kind, edge.options);
  const { c1, c2 } = filmBurnColors(edge);
  const { width, height } = size;
  const maxDim = Math.max(width, height);
  const flare = Math.sin(Math.PI * p) ** 1.5;
  const cx = round2(r.centerX * width);
  const cy = round2(r.centerY * height);
  // Two counter-drifting light-leak lobes for organic film-gate asymmetry.
  const ax = round2(width * (0.18 + 0.64 * p));
  const ay = round2(height * (0.28 + 0.42 * (1 - p)));
  const bx = round2(width * (0.85 - 0.58 * p));
  const by = round2(height * (0.68 - 0.32 * Math.sin(Math.PI * p)));
  const coreOpacity = round3(Math.min(1, 0.92 * flare));
  const leakOpacity = round3(Math.min(1, 0.78 * flare));
  const bloomOpacity = round3(Math.min(1, 0.36 * flare * flare));
  const coreId = `${id}-burn-core`;
  const leakAId = `${id}-burn-leak-a`;
  const leakBId = `${id}-burn-leak-b`;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      data-transition-effect="filmBurn"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
        mixBlendMode: 'screen',
      }}
    >
      <defs>
        <radialGradient
          id={coreId}
          cx={cx}
          cy={cy}
          r={round2(maxDim * (0.38 + 0.32 * flare))}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" stopOpacity={round3(flare)} />
          <stop offset="30%" stopColor={c2} stopOpacity={round3(0.88 * flare)} />
          <stop offset="68%" stopColor={c1} stopOpacity={round3(0.48 * flare)} />
          <stop offset="100%" stopColor={c1} stopOpacity={0} />
        </radialGradient>
        <radialGradient id={leakAId} cx={ax} cy={ay} r={round2(maxDim * 0.48)} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c2} stopOpacity={round3(0.75 * flare)} />
          <stop offset="45%" stopColor={c1} stopOpacity={round3(0.55 * flare)} />
          <stop offset="100%" stopColor={c1} stopOpacity={0} />
        </radialGradient>
        <radialGradient id={leakBId} cx={bx} cy={by} r={round2(maxDim * 0.42)} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c1} stopOpacity={round3(0.7 * flare)} />
          <stop offset="55%" stopColor={c2} stopOpacity={round3(0.32 * flare)} />
          <stop offset="100%" stopColor={c2} stopOpacity={0} />
        </radialGradient>
      </defs>
      {flare > 0.001 && (
        <g>
          <rect x={0} y={0} width={width} height={height} fill={c2} opacity={bloomOpacity} />
          <rect x={0} y={0} width={width} height={height} fill={`url(#${leakAId})`} opacity={leakOpacity} />
          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill={`url(#${leakBId})`}
            opacity={round3(leakOpacity * 0.85)}
          />
          <rect x={0} y={0} width={width} height={height} fill={`url(#${coreId})`} opacity={coreOpacity} />
        </g>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 3. gridWipe — staggered geometric tile / mosaic wipe
// ---------------------------------------------------------------------------

export type GridTile = {
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
};

export function gridDimensions(edge: Transition, size: FrameSize): { cols: number; rows: number } {
  const { width, height } = size;
  const landscape = width >= height;
  const custom = edge.options?.waves;
  if (custom !== undefined && custom > 0) {
    const n = Math.max(2, Math.min(12, Math.round(custom)));
    const ratio = landscape ? height / width : width / height;
    const minor = Math.max(2, Math.min(12, Math.round(n * ratio)));
    return landscape ? { cols: n, rows: minor } : { cols: minor, rows: n };
  }
  return landscape ? { cols: 6, rows: 4 } : { cols: 4, rows: 6 };
}

export function gridWipeTiles(edge: Transition, progress: number, size: FrameSize): GridTile[] {
  const p = clamp01(progress);
  const r = resolveOptions(edge.kind, edge.options);
  const e = ease(resolvedEasing(edge, 'easeInOut'), p);
  const { cols, rows } = gridDimensions(edge, size);
  const cellW = size.width / cols;
  const cellH = size.height / rows;
  const tileWindow = 0.42;
  // Subpixel bleed eliminates hairline gaps between adjacent revealed tiles.
  const bleed = 0.75;
  const tiles: GridTile[] = [];
  for (let row = 0; row < rows; row += 1) {
    const v = rows > 1 ? row / (rows - 1) : 0;
    for (let col = 0; col < cols; col += 1) {
      const u = cols > 1 ? col / (cols - 1) : 0;
      let order: number;
      switch (r.direction) {
        case 'left':
          order = 0.65 * (1 - u) + 0.35 * v;
          break;
        case 'down':
          order = 0.65 * v + 0.35 * u;
          break;
        case 'up':
          order = 0.65 * (1 - v) + 0.35 * u;
          break;
        default:
          order = 0.65 * u + 0.35 * v;
      }
      const start = order * (1 - tileWindow);
      const localP = p <= 0 ? 0 : p >= 1 ? 1 : clamp01((e - start) / tileWindow);
      const scale = 1 - (1 - localP) * (1 - localP);
      if (scale <= 0.001) continue;
      const w = (cellW + bleed) * scale;
      const h = (cellH + bleed) * scale;
      const cx = (col + 0.5) * cellW;
      const cy = (row + 0.5) * cellH;
      tiles.push({
        col,
        row,
        x: round2(cx - w / 2),
        y: round2(cy - h / 2),
        w: round2(w),
        h: round2(h),
        scale: round3(scale),
      });
    }
  }
  return tiles;
}

export function GridWipeOverlay({
  edge,
  progress,
  id,
  size,
}: {
  edge: Transition;
  progress: number;
  id: string;
  size: FrameSize;
}): ReactNode {
  const p = clamp01(progress);
  const tiles = gridWipeTiles(edge, p, size);
  const accent = edge.options?.edgeColor;
  const drawRim = !!accent || edge.options?.edge === 'glow';
  const rimColor = accent ?? '#ffffff';
  return (
    <svg
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
      aria-hidden="true"
      data-transition-effect="gridWipe"
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      <defs>
        <clipPath id={`${id}-clip`} clipPathUnits="userSpaceOnUse">
          {p >= 0.999 ? (
            <rect x={0} y={0} width={size.width} height={size.height} />
          ) : (
            tiles.map((t) => <rect key={`${t.col}:${t.row}`} x={t.x} y={t.y} width={t.w} height={t.h} />)
          )}
        </clipPath>
      </defs>
      {drawRim &&
        tiles
          .filter((t) => t.scale > 0.02 && t.scale < 0.98)
          .map((t) => (
            <rect
              key={`rim-${t.col}:${t.row}`}
              x={t.x}
              y={t.y}
              width={t.w}
              height={t.h}
              fill="none"
              stroke={rimColor}
              strokeWidth={2}
              opacity={round3(Math.sin(Math.PI * t.scale) * 0.85)}
            />
          ))}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 4. zoomBlur — punchy radial scale + Gaussian blur burst transition
// ---------------------------------------------------------------------------

function zoomBlurStyle(
  edge: Transition,
  progress: number,
  incoming: boolean,
  size: FrameSize,
): CSSProperties {
  const p = clamp01(progress);
  const e = ease(resolvedEasing(edge, 'linear'), p);
  const minDim = Math.min(size.width, size.height);
  const maxBlur = Math.max(16, Math.min(40, Math.round(minDim * 0.03)));
  const blurBell = Math.sin(Math.PI * p) ** 1.15;
  const blurPx = round2(maxBlur * blurBell);
  // Outgoing accelerates up from 1.0 -> 1.5; incoming snaps from 1.5 -> 1.0.
  // Both stay >= 1.0x so blurred edges never expose black frame borders.
  const outScale = round3(1 + 0.5 * e * e);
  const inScale = round3(1 + 0.5 * (1 - e) * (1 - e));
  const scale = incoming ? inScale : outScale;
  const opacity = incoming ? round3(smoothstep(0.15, 0.85, p)) : 1;
  return {
    transform: `scale(${scale})`,
    opacity,
    filter: blurPx > 0.05 ? `blur(${blurPx}px)` : undefined,
  };
}

// ---------------------------------------------------------------------------
// 5. halftoneSpiral — radial/spiral variable-radius halftone dot sweep
// ---------------------------------------------------------------------------

export type SpiralDot = {
  x: number;
  y: number;
  r: number;
  ringR: number;
  ringOpacity: number;
  color: string;
  localP: number;
};

export function halftoneSpiralDots(edge: Transition, progress: number, size: FrameSize): SpiralDot[] {
  const p = clamp01(progress);
  if (p <= 0) return [];
  const r = resolveOptions(edge.kind, edge.options);
  const e = ease(resolvedEasing(edge, 'easeInOut'), p);
  const c1 = edge.options?.edgeColor ?? DEFAULT_HALFTONE_COLOR;
  const c2 =
    edge.options?.edgeColor2 ??
    (edge.options?.edgeColor ? mixHex(c1, '#ffffff', 0.65) : DEFAULT_HALFTONE_COLOR2);
  const { width, height } = size;
  const cx = r.centerX * width;
  const cy = r.centerY * height;
  const reach = Math.max(1, irisReach(r, size));
  const pitch = Math.max(40, Math.round(Math.max(width, height) / 22));
  // Exceeds hex-grid circumradius (pitch / sqrt(3) ≈ 0.577 * pitch) so dots tile with zero pinholes at p = 1.
  const fullR = Math.ceil(pitch * 0.78);
  const arms = r.waves !== undefined && r.waves > 0 ? Math.max(1, Math.min(6, Math.round(r.waves))) : 2;
  const window = 0.34;
  const rows = Math.ceil(height / pitch) + 2;
  const cols = Math.ceil(width / pitch) + 2;
  const dots: SpiralDot[] = [];
  for (let row = -1; row < rows; row += 1) {
    const y = row * pitch;
    const offset = (Math.abs(row) % 2) * (pitch / 2);
    for (let col = -1; col < cols; col += 1) {
      const x = col * pitch + offset;
      if (x < -fullR || x > width + fullR || y < -fullR || y > height + fullR) continue;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy) / reach;
      const angle = Math.atan2(dy, dx);
      // Sinusoidal spiral arms have no discontinuity across angle = ±pi.
      const armWave = 0.5 + 0.5 * Math.sin(angle * arms - dist * Math.PI * 3);
      const order = clamp01(0.76 * dist + 0.24 * armWave);
      const start = order * (1 - window);
      const localP = p >= 1 ? 1 : clamp01((e - start) / window);
      if (localP <= 0.001) continue;
      const radius = round2(fullR * localP);
      const ringT = localP < 0.96 ? Math.sin(Math.PI * localP) : 0;
      const ringR = round2(fullR * (localP + 0.14 * ringT));
      const ringOpacity = round3(ringT * 0.85);
      const colorT = 0.5 + 0.5 * Math.sin(angle * arms + dist * Math.PI * 2);
      dots.push({
        x: round2(x),
        y: round2(y),
        r: radius,
        ringR,
        ringOpacity,
        color: mixHex(c1, c2, colorT),
        localP: round3(localP),
      });
    }
  }
  return dots;
}

export function HalftoneSpiralOverlay({
  edge,
  progress,
  id,
  size,
}: {
  edge: Transition;
  progress: number;
  id: string;
  size: FrameSize;
}): ReactNode {
  const p = clamp01(progress);
  const dots = halftoneSpiralDots(edge, p, size);
  return (
    <svg
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
      aria-hidden="true"
      data-transition-effect="halftoneSpiral"
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      <defs>
        <clipPath id={`${id}-clip`} clipPathUnits="userSpaceOnUse">
          {p >= 0.999 ? (
            <rect x={0} y={0} width={size.width} height={size.height} />
          ) : (
            dots.map((d) => <circle key={`${d.x}:${d.y}`} cx={d.x} cy={d.y} r={d.r} />)
          )}
        </clipPath>
      </defs>
      {dots
        .filter((d) => d.ringOpacity > 0.01 && d.localP < 0.96)
        .map((d) => (
          <circle
            key={`ring-${d.x}:${d.y}`}
            cx={d.x}
            cy={d.y}
            r={d.ringR}
            fill="none"
            stroke={d.color}
            strokeWidth={Math.max(2, round2(d.r * 0.22))}
            opacity={d.ringOpacity}
          />
        ))}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Dispatch helpers used by TimelineComposition and TransitionEdge
// ---------------------------------------------------------------------------

export function revealV2(
  edge: Transition,
  progress: number,
  incoming: boolean,
  id: string,
  size: FrameSize = DEFAULT_SIZE,
): CSSProperties {
  switch (edge.kind) {
    case 'whipPan':
      return whipPanStyle(edge, progress, incoming, id, size);
    case 'filmBurn':
      return filmBurnStyle(edge, progress, incoming);
    case 'gridWipe':
      return incoming ? { clipPath: `url(#${id}-clip)` } : {};
    case 'zoomBlur':
      return zoomBlurStyle(edge, progress, incoming, size);
    case 'halftoneSpiral':
      return incoming ? { clipPath: `url(#${id}-clip)` } : {};
    default:
      return {};
  }
}

export function V2Overlay({
  edge,
  progress,
  id,
  size,
}: {
  edge: Transition;
  progress: number;
  id: string;
  size: FrameSize;
}): ReactNode {
  switch (edge.kind) {
    case 'filmBurn':
      return <FilmBurnOverlay edge={edge} progress={progress} id={id} size={size} />;
    case 'gridWipe':
      return <GridWipeOverlay edge={edge} progress={progress} id={id} size={size} />;
    case 'halftoneSpiral':
      return <HalftoneSpiralOverlay edge={edge} progress={progress} id={id} size={size} />;
    default:
      return null;
  }
}
