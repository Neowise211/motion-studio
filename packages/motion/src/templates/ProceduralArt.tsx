/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { type ReactNode, useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, finPoints, hash01, mix, mix3, type Pt, pointsToPath, r2 } from './artMath';
import { useBundledFont } from './fonts';

type ArtCtx = {
  w: number;
  h: number;
  t: number;
  n: number;
  scale: number;
  c1: string;
  c2: string;
  c3: string;
  bg: string;
  seed: number;
  strokeWidth: number;
  uid: string;
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

function smoothClosedPath(pts: Pt[]): string {
  const len = pts.length;
  const first = pts[0];
  const last = pts[len - 1];
  if (len < 3 || !first || !last) return '';
  const startMidX = (last[0] + first[0]) / 2;
  const startMidY = (last[1] + first[1]) / 2;
  let d = `M${r2(startMidX)} ${r2(startMidY)}`;
  for (let i = 0; i < len; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % len];
    if (!curr || !next) continue;
    const midX = (curr[0] + next[0]) / 2;
    const midY = (curr[1] + next[1]) / 2;
    d += `Q${r2(curr[0])} ${r2(curr[1])} ${r2(midX)} ${r2(midY)}`;
  }
  return `${d}Z`;
}

function renderSpiral(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, strokeWidth, uid } = p;
  const R = Math.hypot(w, h) * 0.52 * scale;
  const pitch = (Math.PI * 2) / n;
  const halfWidth = pitch * 0.96;
  const twist = (240 * Math.PI) / 180;
  const rotDeg = t * 24;
  const strips = 7;

  const defs: ReactNode[] = [];
  const fins: ReactNode[] = [];

  for (let i = 0; i < n; i++) {
    const theta = i * pitch;
    const Ri = R * (0.9 + 0.1 * (i / Math.max(1, n - 1)));
    const x1 = r2(Ri * Math.cos(theta));
    const y1 = r2(Ri * Math.sin(theta));
    const x2 = r2(R * 0.05 * Math.cos(theta + twist));
    const y2 = r2(R * 0.05 * Math.sin(theta + twist));
    defs.push(
      <linearGradient
        key={i}
        id={`${uid}sp${i}`}
        gradientUnits="userSpaceOnUse"
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
      >
        <stop offset="0%" stopColor={c1} />
        <stop offset="52%" stopColor={c2} />
        <stop offset="100%" stopColor={c3} />
      </linearGradient>,
    );

    const whole = pointsToPath(finPoints(Ri, theta, twist, halfWidth, 0.58, 28));
    const shading: ReactNode[] = [];
    for (let k = 0; k < strips; k++) {
      const u = (k + 0.5) / strips;
      const from = -1 + (2 * k) / strips;
      const to = Math.min(1, -1 + (2 * (k + 1)) / strips + 0.04);
      const isLit = u < 0.38;
      const strength = isLit ? (0.38 - u) / 0.38 : (u - 0.38) / 0.62;
      shading.push(
        <path
          key={k}
          d={pointsToPath(finPoints(Ri, theta, twist, halfWidth, 0.58, 24, from, to))}
          fill={isLit ? '#ffffff' : '#000000'}
          fillOpacity={r2(isLit ? strength * 0.34 : strength ** 1.35 * 0.58)}
        />,
      );
    }

    fins.push(
      <g key={i}>
        <path d={whole} fill={`url(#${uid}sp${i})`} />
        {shading}
        <path
          d={whole}
          fill="none"
          stroke={mix(c1, '#000000', 0.45)}
          strokeOpacity={0.35}
          strokeWidth={r2(Math.max(0.5, strokeWidth * 0.45))}
        />
      </g>,
    );
  }

  defs.push(
    <radialGradient key="core" id={`${uid}spCore`} cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#ffffff" stopOpacity={0.95} />
      <stop offset="40%" stopColor={c3} stopOpacity={0.85} />
      <stop offset="100%" stopColor={c2} stopOpacity={0} />
    </radialGradient>,
  );

  return (
    <g transform={`translate(${r2(w / 2)} ${r2(h / 2)}) rotate(${r2(rotDeg)})`}>
      <defs>{defs}</defs>
      {fins}
      <circle r={r2(R * 0.14)} fill={`url(#${uid}spCore)`} />
    </g>
  );
}

function renderAurora(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, seed, uid } = p;
  const count = clamp(Math.round(n * 0.65), 4, 14);
  const blurStd = r2(Math.min(w, h) * 0.09);
  const defs: ReactNode[] = [
    <filter key="blur" id={`${uid}auBlur`} x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation={blurStd} />
    </filter>,
  ];
  const shapes: ReactNode[] = [];

  for (let i = 0; i < count; i++) {
    const col = mix3(c1, c2, c3, i / Math.max(1, count - 1));
    const phase = hash01(seed, i, 1) * Math.PI * 2;
    const freqX = 0.28 + hash01(seed, i, 2) * 0.42;
    const freqY = 0.21 + hash01(seed, i, 3) * 0.36;
    const cx = w * (0.18 + 0.64 * hash01(seed, i, 4)) + Math.sin(t * freqX + phase) * w * 0.22;
    const cy = h * (0.2 + 0.6 * hash01(seed, i, 5)) + Math.cos(t * freqY + phase * 1.3) * h * 0.2;
    const rx = Math.max(w, h) * (0.28 + 0.2 * hash01(seed, i, 6)) * scale;
    const ry = rx * (0.58 + 0.34 * hash01(seed, i, 7));
    const rot = r2((phase * 180) / Math.PI + t * (10 + i * 2));

    defs.push(
      <radialGradient key={i} id={`${uid}au${i}`} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor={col} stopOpacity={0.92} />
        <stop offset="55%" stopColor={mix(col, c2, 0.35)} stopOpacity={0.42} />
        <stop offset="100%" stopColor={col} stopOpacity={0} />
      </radialGradient>,
    );
    shapes.push(
      <ellipse
        key={i}
        cx={r2(cx)}
        cy={r2(cy)}
        rx={r2(rx)}
        ry={r2(ry)}
        transform={`rotate(${rot} ${r2(cx)} ${r2(cy)})`}
        fill={`url(#${uid}au${i})`}
      />,
    );
  }

  // Subtle flowing silk aurora ribbons on top of the mesh glow.
  const ribbons: ReactNode[] = [0, 1, 2].map((ri) => {
    const col = ri === 0 ? c1 : ri === 1 ? c2 : c3;
    const baseY = h * (0.34 + ri * 0.16);
    const pts: string[] = [];
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const x = u * w;
      const y =
        baseY +
        Math.sin(u * Math.PI * 2.4 + t * (0.65 + ri * 0.18) + ri * 2.1) * h * 0.11 * scale +
        Math.cos(u * Math.PI * 1.3 - t * 0.45 + seed) * h * 0.05;
      pts.push(`${s === 0 ? 'M' : 'L'}${r2(x)} ${r2(y)}`);
    }
    return (
      <path
        key={`r${ri}`}
        d={pts.join('')}
        fill="none"
        stroke={col}
        strokeWidth={r2(Math.min(w, h) * 0.06 * scale)}
        strokeOpacity={0.22}
        strokeLinecap="round"
        style={{ mixBlendMode: 'screen' }}
      />
    );
  });

  return (
    <g>
      <defs>{defs}</defs>
      <g filter={`url(#${uid}auBlur)`}>
        {shapes}
        {ribbons}
      </g>
    </g>
  );
}

function renderBlobs(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, seed, strokeWidth, uid } = p;
  const count = clamp(Math.round(n * 0.5), 3, 12);
  const minDim = Math.min(w, h);
  const defs: ReactNode[] = [];
  const blobs: ReactNode[] = [];

  for (let i = 0; i < count; i++) {
    const col = mix3(c1, c2, c3, i / Math.max(1, count - 1));
    const phase = hash01(seed, i, 1) * Math.PI * 2;
    const cx = w * (0.18 + 0.64 * hash01(seed, i, 2)) + Math.sin(t * 0.52 + phase) * w * 0.06;
    const cy = h * (0.2 + 0.6 * hash01(seed, i, 3)) + Math.cos(t * 0.44 + phase) * h * 0.06;
    const baseR = minDim * (0.14 + 0.14 * hash01(seed, i, 4)) * scale;
    const samples = 24;
    const pts: Pt[] = [];
    for (let s = 0; s < samples; s++) {
      const ang = (s / samples) * Math.PI * 2;
      const wobble =
        1 +
        0.18 * Math.sin(ang * 3 + t * (0.9 + i * 0.12) + phase) +
        0.11 * Math.cos(ang * 5 - t * (0.7 + i * 0.09) + phase * 1.7);
      const r = baseR * wobble;
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    const d = smoothClosedPath(pts);

    defs.push(
      <radialGradient key={i} id={`${uid}bl${i}`} cx="38%" cy="32%" r="72%">
        <stop offset="0%" stopColor={mix(col, '#ffffff', 0.42)} stopOpacity={0.92} />
        <stop offset="65%" stopColor={col} stopOpacity={0.78} />
        <stop offset="100%" stopColor={mix(col, '#000000', 0.35)} stopOpacity={0.58} />
      </radialGradient>,
    );
    blobs.push(
      <path
        key={i}
        d={d}
        fill={`url(#${uid}bl${i})`}
        stroke={mix(col, '#ffffff', 0.5)}
        strokeOpacity={0.35}
        strokeWidth={r2(strokeWidth)}
      />,
    );
  }

  return (
    <g>
      <defs>{defs}</defs>
      {blobs}
    </g>
  );
}

function renderParticles(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, seed, uid } = p;
  const count = clamp(Math.round(n * 3), 12, 144);
  const defs: ReactNode[] = [
    <radialGradient key="b1" id={`${uid}pt1`} cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor={c1} stopOpacity={0.95} />
      <stop offset="45%" stopColor={c1} stopOpacity={0.4} />
      <stop offset="100%" stopColor={c1} stopOpacity={0} />
    </radialGradient>,
    <radialGradient key="b2" id={`${uid}pt2`} cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor={c2} stopOpacity={0.95} />
      <stop offset="45%" stopColor={c2} stopOpacity={0.4} />
      <stop offset="100%" stopColor={c2} stopOpacity={0} />
    </radialGradient>,
    <radialGradient key="b3" id={`${uid}pt3`} cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor={c3} stopOpacity={0.95} />
      <stop offset="45%" stopColor={c3} stopOpacity={0.4} />
      <stop offset="100%" stopColor={c3} stopOpacity={0} />
    </radialGradient>,
  ];

  const items: ReactNode[] = [];
  for (let i = 0; i < count; i++) {
    const plane = i % 3; // 0 = far, 1 = mid, 2 = near bokeh
    const x0 = hash01(seed, i, 1) * w;
    const y0 = hash01(seed, i, 2) * h;
    const speedMult = plane === 0 ? 18 : plane === 1 ? 42 : 76;
    const vx = (hash01(seed, i, 3) - 0.5) * speedMult;
    const vy = -(0.35 + hash01(seed, i, 4) * 0.65) * speedMult;
    const x = (((x0 + vx * t) % w) + w) % w;
    const y = (((y0 + vy * t) % h) + h) % h;
    const baseR =
      (plane === 0
        ? 2 + hash01(seed, i, 5) * 4
        : plane === 1
          ? 8 + hash01(seed, i, 5) * 18
          : 26 + hash01(seed, i, 5) * 48) * scale;
    const twinkle =
      0.55 + 0.45 * Math.sin(t * (1.2 + hash01(seed, i, 6) * 2.4) + hash01(seed, i, 7) * Math.PI * 2);
    const opacity = r2((plane === 0 ? 0.85 : plane === 1 ? 0.62 : 0.34) * twinkle);
    const fill = `url(#${uid}pt${(i % 3) + 1})`;
    const strokeCol = i % 3 === 0 ? c1 : i % 3 === 1 ? c2 : c3;

    items.push(
      <g key={i} opacity={opacity}>
        <circle cx={r2(x)} cy={r2(y)} r={r2(baseR)} fill={fill} />
        {plane === 2 ? (
          <circle
            cx={r2(x)}
            cy={r2(y)}
            r={r2(baseR * 0.72)}
            fill="none"
            stroke={strokeCol}
            strokeWidth={1.5}
            strokeOpacity={0.38}
          />
        ) : null}
      </g>,
    );
  }

  return (
    <g>
      <defs>{defs}</defs>
      {items}
    </g>
  );
}

function renderGrid(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, bg, strokeWidth, seed, uid } = p;
  const horizonY = h * 0.38;
  const floorH = h - horizonY;
  const vLines = clamp(Math.round(n), 6, 40);
  const hLines = clamp(Math.round(n * 0.85), 6, 28);
  const scroll = (t * 0.45 * scale) % 1;

  const lines: ReactNode[] = [];
  const dots: ReactNode[] = [];

  // Perspective vertical rays fanning out from center vanishing point.
  const cx = w / 2;
  for (let i = -vLines; i <= vLines; i++) {
    const ratio = i / vLines;
    const xBottom = cx + ratio * w * 1.45 * scale;
    lines.push(
      <line
        key={`v${i}`}
        x1={r2(cx)}
        y1={r2(horizonY)}
        x2={r2(xBottom)}
        y2={r2(h)}
        stroke={i % 2 === 0 ? c1 : c2}
        strokeWidth={r2(strokeWidth)}
        strokeOpacity={r2(0.75 - Math.abs(ratio) * 0.35)}
      />,
    );
  }

  // Exponentially spaced scrolling horizontal floor lines.
  for (let j = 0; j < hLines; j++) {
    const u = (j + scroll) / hLines;
    const y = horizonY + floorH * u * u;
    const fade = clamp(u * 1.4, 0.08, 1);
    lines.push(
      <line
        key={`h${j}`}
        x1={0}
        y1={r2(y)}
        x2={w}
        y2={r2(y)}
        stroke={mix(c2, c3, u)}
        strokeWidth={r2(strokeWidth * (0.55 + u * 0.75))}
        strokeOpacity={r2(fade * 0.85)}
      />,
    );
    // Intersection glow dots on major rows.
    if (j % 2 === 0) {
      for (let i = -6; i <= 6; i++) {
        const dx = cx + (i / 6) * w * 0.9 * u * u;
        if (dx >= -20 && dx <= w + 20) {
          dots.push(
            <circle
              key={`d${j}-${i}`}
              cx={r2(dx)}
              cy={r2(y)}
              r={r2(Math.max(1.2, 1.5 + u * 3.5))}
              fill={c3}
              fillOpacity={r2(fade * 0.9)}
            />,
          );
        }
      }
    }
  }

  // Ambient distant sky dots above horizon.
  const stars = Array.from({ length: Math.min(36, Math.round(n * 2)) }, (_, i) => {
    const sx = hash01(seed, i, 10) * w;
    const sy = hash01(seed, i, 11) * horizonY * 0.92;
    const twinkle = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.1 + i * 1.7));
    return (
      <circle
        key={`s${i}`}
        cx={r2(sx)}
        cy={r2(sy)}
        r={r2(1 + hash01(seed, i, 12) * 2)}
        fill="#ffffff"
        fillOpacity={r2(twinkle * 0.65)}
      />
    );
  });

  return (
    <g>
      <defs>
        <linearGradient id={`${uid}gSky`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={bg} />
          <stop offset="72%" stopColor={mix(bg, c2, 0.38)} />
          <stop offset="100%" stopColor={c1} stopOpacity={0.65} />
        </linearGradient>
        <radialGradient id={`${uid}gSun`} cx="50%" cy="100%" r="55%">
          <stop offset="0%" stopColor={c3} stopOpacity={0.85} />
          <stop offset="40%" stopColor={c1} stopOpacity={0.45} />
          <stop offset="100%" stopColor={bg} stopOpacity={0} />
        </radialGradient>
        <linearGradient id={`${uid}gFade`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={bg} stopOpacity={0.95} />
          <stop offset="28%" stopColor={bg} stopOpacity={0.18} />
          <stop offset="100%" stopColor={bg} stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={w} height={r2(horizonY)} fill={`url(#${uid}gSky)`} />
      {stars}
      <ellipse
        cx={r2(cx)}
        cy={r2(horizonY)}
        rx={r2(w * 0.42)}
        ry={r2(horizonY * 0.78)}
        fill={`url(#${uid}gSun)`}
      />
      <g>{lines}</g>
      <g>{dots}</g>
      <rect x={0} y={r2(horizonY)} width={w} height={r2(floorH * 0.42)} fill={`url(#${uid}gFade)`} />
      <line
        x1={0}
        y1={r2(horizonY)}
        x2={w}
        y2={r2(horizonY)}
        stroke={c3}
        strokeWidth={r2(strokeWidth * 1.4)}
        strokeOpacity={0.9}
      />
    </g>
  );
}

function renderRays(p: ArtCtx): ReactNode {
  const { w, h, t, n, scale, c1, c2, c3, uid } = p;
  const R = Math.hypot(w, h) * 0.78 * scale;
  const pitch = (Math.PI * 2) / n;
  const rotDeg = t * 18;
  const rotBackDeg = -t * 9;

  const mainRays: ReactNode[] = [];
  const subRays: ReactNode[] = [];

  for (let i = 0; i < n; i++) {
    const a0 = i * pitch;
    const a1 = a0 + pitch * 0.48;
    const d = `M0 0L${r2(Math.cos(a0) * R)} ${r2(Math.sin(a0) * R)}L${r2(Math.cos(a1) * R)} ${r2(Math.sin(a1) * R)}Z`;
    mainRays.push(
      <path key={`m${i}`} d={d} fill={i % 2 === 0 ? c1 : c2} fillOpacity={i % 2 === 0 ? 0.86 : 0.64} />,
    );
    const b0 = a0 + pitch * 0.22;
    const b1 = b0 + pitch * 0.16;
    const db = `M0 0L${r2(Math.cos(b0) * R)} ${r2(Math.sin(b0) * R)}L${r2(Math.cos(b1) * R)} ${r2(Math.sin(b1) * R)}Z`;
    subRays.push(<path key={`s${i}`} d={db} fill={c3} fillOpacity={0.28} />);
  }

  return (
    <g>
      <defs>
        <radialGradient id={`${uid}ryMask`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={1} />
          <stop offset="62%" stopColor="#ffffff" stopOpacity={0.85} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
        </radialGradient>
        <mask id={`${uid}ryM`}>
          <rect x={0} y={0} width={w} height={h} fill={`url(#${uid}ryMask)`} />
        </mask>
        <radialGradient id={`${uid}ryCore`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={0.95} />
          <stop offset="35%" stopColor={c3} stopOpacity={0.8} />
          <stop offset="100%" stopColor={c1} stopOpacity={0} />
        </radialGradient>
      </defs>
      <g mask={`url(#${uid}ryM)`}>
        <g transform={`translate(${r2(w / 2)} ${r2(h / 2)}) rotate(${r2(rotBackDeg)})`}>{subRays}</g>
        <g transform={`translate(${r2(w / 2)} ${r2(h / 2)}) rotate(${r2(rotDeg)})`}>{mainRays}</g>
      </g>
      <circle
        cx={r2(w / 2)}
        cy={r2(h / 2)}
        r={r2(Math.min(w, h) * 0.24 * scale)}
        fill={`url(#${uid}ryCore)`}
      />
    </g>
  );
}

export function ProceduralArt({ frame, fps, width: frameW, height: frameH, props }: MotionComponentProps) {
  const uid = `pr${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const labelFont = useBundledFont('Plus Jakarta Sans', 800);

  const w = clamp(num(props.width, 1920), 100, 3840);
  const h = clamp(num(props.height, 1080), 100, 3840);
  const pattern = str(props.pattern, 'spiral');
  const speed = clamp(num(props.speed, 1), 0, 4);
  const opacity = clamp(num(props.opacity, 1), 0, 1);
  const label = typeof props.label === 'string' ? props.label : '';
  const labelColor = str(props.labelColor, '#ffffff');

  const ctx: ArtCtx = {
    w,
    h,
    t: (frame / Math.max(1, fps)) * speed,
    n: clamp(Math.round(num(props.complexity, 16)), 4, 48),
    scale: clamp(num(props.scale, 1), 0.25, 4),
    c1: str(props.color1, '#ec4899'),
    c2: str(props.color2, '#6366f1'),
    c3: str(props.color3, '#22d3ee'),
    bg: str(props.bgColor, '#09090f'),
    seed: Math.round(num(props.seed, 7)),
    strokeWidth: clamp(num(props.strokeWidth, 2), 0.5, 12),
    uid,
  };

  const art =
    pattern === 'aurora'
      ? renderAurora(ctx)
      : pattern === 'blobs'
        ? renderBlobs(ctx)
        : pattern === 'particles'
          ? renderParticles(ctx)
          : pattern === 'grid'
            ? renderGrid(ctx)
            : pattern === 'rays'
              ? renderRays(ctx)
              : renderSpiral(ctx);

  const labelSize = r2(clamp(Math.min(w, h) * 0.11, 28, 132));

  return (
    <div
      data-procedural-art={pattern}
      style={{
        position: 'absolute',
        left: r2((frameW - w) / 2),
        top: r2((frameH - h) / 2),
        width: w,
        height: h,
        opacity,
        overflow: 'hidden',
        backgroundColor: ctx.bg,
      }}
    >
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${pattern} procedural artwork`}
      >
        <rect width={w} height={h} fill={ctx.bg} />
        {art}
      </svg>
      {label ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: r2(Math.min(w, h) * 0.08),
            textAlign: 'center',
            fontFamily: labelFont,
            fontWeight: 800,
            fontSize: labelSize,
            letterSpacing: r2(-labelSize * 0.03),
            lineHeight: 1.04,
            color: labelColor,
            textShadow: '0 8px 36px rgba(0,0,0,0.45)',
            pointerEvents: 'none',
          }}
        >
          {label}
        </div>
      ) : null}
    </div>
  );
}
