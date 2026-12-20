/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { type ReactNode, useId } from 'react';
import type { MotionComponentProps } from '../index';
import { finPoints, hash01, mix, mix3, pointsToPath, r2, wavePath } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];
const BLACK = '#000000';
const WHITE = '#ffffff';

const STRIPS = 9;

type Art = {
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** Artwork radius in px. */
  R: number;
  n: number;
  finWidth: number;
  twist: number;
  /** Rotation in radians, from the frame. */
  rot: number;
  a: string;
  b: string;
  c: string;
  seed: number;
  uid: string;
};

const stops = (list: [number, string, number?][]) =>
  list.map(([o, color, opacity], i) => (
    <stop key={i} offset={o} stopColor={color} stopOpacity={opacity ?? 1} />
  ));

function spiral(p: Art): ReactNode {
  const { n, R, twist, rot, a, b, c, uid } = p;
  const pitch = (Math.PI * 2) / n;
  const halfWidth = pitch * p.finWidth;
  const fins: ReactNode[] = [];
  const defs: ReactNode[] = [];
  const tw = (twist * Math.PI) / 180;
  const at = (r: number, ang: number) => [r2(r * Math.cos(ang)), r2(r * Math.sin(ang))] as const;
  for (let i = 0; i < n; i++) {
    const theta = i * pitch;
    // Each fin reaches a little further than the last, so the rim steps outward like a nautilus, not a circle.
    const Ri = R * (0.88 + 0.12 * (i / Math.max(1, n - 1)));
    const [gx1, gy1] = at(Ri, theta);
    const [gx2, gy2] = at(R * 0.04, theta + tw);
    defs.push(
      <linearGradient
        key={i}
        id={`${uid}g${i}`}
        gradientUnits="userSpaceOnUse"
        x1={gx1}
        y1={gy1}
        x2={gx2}
        y2={gy2}
      >
        {stops([
          [0.05, a],
          [0.6, b],
          [1, c],
        ])}
      </linearGradient>,
    );
    const steps = 32;
    const whole = pointsToPath(finPoints(Ri, theta, tw, halfWidth, 0.6, steps));
    // Shade across the width in strips: the leading edge catches light, the trailing edge falls into shadow.
    const strips: ReactNode[] = [];
    for (let k = 0; k < STRIPS; k++) {
      const t = (k + 0.5) / STRIPS;
      const from = -1 + (2 * k) / STRIPS;
      const to = Math.min(1, -1 + (2 * (k + 1)) / STRIPS + 0.03);
      const light = t < 0.4;
      const amount = light ? (0.4 - t) / 0.4 : (t - 0.4) / 0.6;
      strips.push(
        <path
          key={k}
          d={pointsToPath(finPoints(Ri, theta, tw, halfWidth, 0.6, steps, from, to))}
          fill={light ? WHITE : BLACK}
          fillOpacity={r2(light ? amount * 0.38 : amount ** 1.3 * 0.62)}
        />,
      );
    }
    fins.push(
      <g key={i}>
        <path d={whole} fill={`url(#${uid}g${i})`} />
        {strips}
        <path d={whole} fill="none" stroke={BLACK} strokeOpacity={0.22} strokeWidth={1} />
      </g>,
    );
  }
  return (
    <g transform={`translate(${r2(p.cx)} ${r2(p.cy)}) rotate(${r2((rot * 180) / Math.PI)})`}>
      <defs>{defs}</defs>
      {fins}
      <circle r={R * 0.03} fill={c} />
    </g>
  );
}

function rings(p: Art): ReactNode {
  const { n, R, twist, rot, a, b, c, uid } = p;
  const out: ReactNode[] = [];
  const defs: ReactNode[] = [];
  const shift = (twist / 720) * R * 0.5;
  for (let i = 0; i < n; i++) {
    const k = i / Math.max(1, n - 1);
    const r = R * (1 - i / n);
    const dist = shift * (i / n);
    const x = Math.cos(rot) * dist;
    const y = Math.sin(rot) * dist;
    const col = mix3(a, b, c, k);
    defs.push(
      <radialGradient
        key={i}
        id={`${uid}r${i}`}
        gradientUnits="userSpaceOnUse"
        cx={r2(x)}
        cy={r2(y)}
        r={r2(r)}
        fx={r2(x - r * 0.18)}
        fy={r2(y - r * 0.18)}
      >
        {stops([
          [0, mix(col, WHITE, 0.3)],
          [0.8, col],
          [1, mix(col, BLACK, 0.4)],
        ])}
      </radialGradient>,
    );
    out.push(<circle key={i} cx={r2(x)} cy={r2(y)} r={r2(r)} fill={`url(#${uid}r${i})`} />);
  }
  return (
    <g transform={`translate(${r2(p.cx)} ${r2(p.cy)})`}>
      <defs>{defs}</defs>
      {out}
    </g>
  );
}

function rays(p: Art): ReactNode {
  const { n, twist, rot, a, b, c, uid } = p;
  const R = Math.hypot(p.w, p.h) * 0.9;
  const pitch = (Math.PI * 2) / n;
  const tw = (twist * Math.PI) / 180;
  const out: ReactNode[] = [];
  const defs: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const theta = i * pitch;
    const d = pointsToPath(finPoints(R, theta, tw, pitch * 0.25, 0, 24));
    const k = i % 2 ? 0 : 1;
    const x1 = r2(R * Math.cos(theta));
    const y1 = r2(R * Math.sin(theta));
    defs.push(
      <linearGradient key={i} id={`${uid}y${i}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={0} y2={0}>
        {stops([
          [0, k ? a : mix(a, BLACK, 0.2)],
          [0.5, k ? b : mix(b, BLACK, 0.15)],
          [1, k ? c : mix(c, WHITE, 0.3)],
        ])}
      </linearGradient>,
    );
    out.push(<path key={i} d={d} fill={`url(#${uid}y${i})`} />);
  }
  return (
    <g transform={`translate(${r2(p.cx)} ${r2(p.cy)}) rotate(${r2((rot * 180) / Math.PI)})`}>
      <defs>{defs}</defs>
      {out}
      <circle r={p.R * 0.12} fill={c} />
    </g>
  );
}

function waves(p: Art): ReactNode {
  const { n, w, h, twist, rot, a, b, c, uid } = p;
  const out: ReactNode[] = [];
  const defs: ReactNode[] = [];
  const top = p.cy - p.R * 0.9;
  const span = p.R * 1.8;
  for (let i = 0; i < n; i++) {
    const k = i / Math.max(1, n - 1);
    const col = mix3(a, b, c, k);
    const base = top + span * (i / n);
    const amp = h * 0.03 * (1 + twist / 240) * (0.6 + 0.4 * k);
    const d = wavePath(w, base, amp, w * (0.9 - 0.4 * k), rot * 1.5 + i * 1.1, h);
    defs.push(
      <linearGradient
        key={i}
        id={`${uid}w${i}`}
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={r2(base - amp)}
        x2={0}
        y2={r2(base + (span / n) * 2.6)}
      >
        {stops([
          [0, mix(col, WHITE, 0.25)],
          [0.35, col],
          [1, mix(col, BLACK, 0.45)],
        ])}
      </linearGradient>,
    );
    out.push(<path key={i} d={d} fill={`url(#${uid}w${i})`} />);
  }
  return (
    <g>
      <defs>{defs}</defs>
      {out}
    </g>
  );
}

function blobs(p: Art): ReactNode {
  const { n, R, rot, a, b, c, seed, uid } = p;
  const out: ReactNode[] = [];
  const defs: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const k = hash01(seed, i, 1);
    const ang = hash01(seed, i, 2) * Math.PI * 2 + rot;
    const dist = R * 0.75 * Math.sqrt(hash01(seed, i, 3));
    const r = R * (0.16 + 0.26 * hash01(seed, i, 4));
    const x = Math.cos(ang) * dist;
    const y = Math.sin(ang) * dist;
    const col = mix3(a, b, c, k);
    defs.push(
      <radialGradient
        key={i}
        id={`${uid}b${i}`}
        gradientUnits="userSpaceOnUse"
        cx={r2(x)}
        cy={r2(y)}
        r={r2(r)}
        fx={r2(x - r * 0.35)}
        fy={r2(y - r * 0.4)}
      >
        {stops([
          [0, mix(col, WHITE, 0.5)],
          [0.55, col],
          [1, mix(col, BLACK, 0.5)],
        ])}
      </radialGradient>,
    );
    out.push(<circle key={i} cx={r2(x)} cy={r2(y)} r={r2(r)} fill={`url(#${uid}b${i})`} />);
  }
  return (
    <g transform={`translate(${r2(p.cx)} ${r2(p.cy)})`}>
      <defs>{defs}</defs>
      {out}
    </g>
  );
}

/** Title font size that fits the poster width: big, but never wider than ~62 % of the sheet. */
export function titleSize(title: string, width: number, height: number): number {
  return Math.min(height * 0.1, (width * 0.62) / Math.max(1, title.length * 0.62));
}

export function PosterArt({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `pa${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Plus Jakarta Sans';
  const heavy = useBundledFont(family, 800);
  const light = useBundledFont(family, 500);
  const pw = Number(props.width ?? 500);
  const ph = Number(props.height ?? 650);
  const rot = (Number(props.rotateSpeed ?? 0) * (frame / Math.max(1, fps)) * Math.PI) / 180;
  const art: Art = {
    w: pw,
    h: ph,
    cx: Number(props.centerX ?? 0.5) * pw,
    cy: Number(props.centerY ?? 0.62) * ph,
    R: (pw / 2) * Number(props.scale ?? 1.3),
    n: Math.max(3, Math.round(Number(props.fins ?? 12))),
    finWidth: Number(props.finWidth ?? 1),
    twist: Number(props.twist ?? 230),
    rot,
    a: String(props.colorA),
    b: String(props.colorB),
    c: String(props.colorC),
    seed: Number(props.seed ?? 7),
    uid,
  };
  const pattern = String(props.pattern ?? 'spiral');
  const drawn =
    pattern === 'rings'
      ? rings(art)
      : pattern === 'rays'
        ? rays(art)
        : pattern === 'waves'
          ? waves(art)
          : pattern === 'blobs'
            ? blobs(art)
            : spiral(art);
  const title = String(props.title ?? '');
  const lines = String(props.subtitle ?? '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  const tSize = titleSize(title, pw, ph);
  const sSize = Math.max(9, ph * 0.02);
  const pad = pw * 0.055;
  const grain = Number(props.grain ?? 0);
  const shadow = Number(props.shadow ?? 0);
  const radius = Number(props.radius ?? 0);
  const titleColor = String(props.titleColor);
  return (
    <div
      style={{
        position: 'absolute',
        left: width / 2 + Number(props.x ?? 0) - pw / 2,
        top: height / 2 + Number(props.y ?? 0) - ph / 2,
        width: pw,
        height: ph,
        borderRadius: radius,
        overflow: 'hidden',
        boxShadow:
          shadow > 0
            ? `0 ${r2(shadow * 24)}px ${r2(shadow * 60)}px rgba(0,0,0,${r2(shadow * 0.55)}), 0 2px 6px rgba(0,0,0,${r2(shadow * 0.3)})`
            : 'none',
      }}
    >
      <svg width={pw} height={ph} viewBox={`0 0 ${pw} ${ph}`} role="img" aria-label={`${title} poster`}>
        <defs>
          <filter id={`${uid}n`} x="0" y="0" width="100%" height="100%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.8"
              numOctaves={2}
              seed={Math.round(art.seed)}
            />
            <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.6 -0.3" />
          </filter>
          <radialGradient id={`${uid}v`} cx="50%" cy="45%" r="75%">
            <stop offset="0.6" stopColor={BLACK} stopOpacity={0} />
            <stop offset="1" stopColor={BLACK} stopOpacity={0.22} />
          </radialGradient>
        </defs>
        <rect width={pw} height={ph} fill={String(props.paper)} />
        {drawn}
        <rect width={pw} height={ph} fill={`url(#${uid}v)`} />
        {grain > 0 ? (
          <rect
            width={pw}
            height={ph}
            filter={`url(#${uid}n)`}
            opacity={r2(grain * 0.55)}
            style={{ mixBlendMode: 'multiply' }}
          />
        ) : null}
        <text
          x={pad}
          y={pad + tSize * 0.78}
          fontFamily={heavy}
          fontWeight={800}
          fontSize={tSize}
          letterSpacing={-tSize * 0.03}
          fill={titleColor}
        >
          {title}
        </text>
        {lines.map((line, i) => (
          <text
            key={i}
            x={pw - pad}
            y={pad + sSize * (0.85 + i * 1.35)}
            textAnchor="end"
            fontFamily={light}
            fontWeight={500}
            fontSize={sSize}
            fill={titleColor}
          >
            {line}
          </text>
        ))}
      </svg>
    </div>
  );
}
