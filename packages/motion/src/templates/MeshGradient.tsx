import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

type OrbSpec = {
  id: string;
  color: string;
  anchorX: number;
  anchorY: number;
  driftX: number;
  driftY: number;
  freqX: number;
  freqY: number;
  radiusScale: number;
};

const ORB_ANCHORS: readonly Omit<OrbSpec, 'id' | 'color'>[] = [
  { anchorX: 0.24, anchorY: 0.28, driftX: 0.22, driftY: 0.18, freqX: 0.62, freqY: 0.48, radiusScale: 0.92 },
  { anchorX: 0.78, anchorY: 0.26, driftX: 0.2, driftY: 0.22, freqX: 0.51, freqY: 0.67, radiusScale: 0.86 },
  { anchorX: 0.28, anchorY: 0.76, driftX: 0.24, driftY: 0.17, freqX: 0.45, freqY: 0.58, radiusScale: 0.9 },
  { anchorX: 0.74, anchorY: 0.74, driftX: 0.19, driftY: 0.23, freqX: 0.57, freqY: 0.43, radiusScale: 0.88 },
];

export function MeshGradient({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `mg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const t = (num(frame, 0) / Math.max(1, num(fps, 30))) * clamp(num(props.speed, 1), 0, 4);
  const baseColor = str(props.baseColor, '#090b16');
  const colors = [
    str(props.color1, '#4f46e5'),
    str(props.color2, '#06b6d4'),
    str(props.color3, '#ec4899'),
    str(props.color4, '#8b5cf6'),
  ];
  const blur = clamp(num(props.blur, 0.65), 0.25, 1);
  const intensity = clamp(num(props.intensity, 0.9), 0.1, 1);
  const grain = clamp(num(props.grain, 0.12), 0, 1);
  const vignette = clamp(num(props.vignette, 0.25), 0, 1);
  const seed = Math.round(clamp(num(props.seed, 17), 0, 9999));

  const baseRadius = Math.max(w, h) * (0.42 + blur * 0.42);
  const orbs = ORB_ANCHORS.map((spec, index) => {
    const phaseX = hash01(seed, index, 1) * Math.PI * 2;
    const phaseY = hash01(seed, index, 2) * Math.PI * 2;
    const pulsePhase = hash01(seed, index, 3) * Math.PI * 2;
    const cx = r2(w * (spec.anchorX + spec.driftX * Math.sin(t * spec.freqX + phaseX)));
    const cy = r2(h * (spec.anchorY + spec.driftY * Math.cos(t * spec.freqY + phaseY)));
    const r = r2(baseRadius * spec.radiusScale * (1 + 0.08 * Math.sin(t * 0.55 + pulsePhase)));
    const color = colors[index] ?? '#4f46e5';
    return { id: `${uid}o${index}`, cx, cy, r, color };
  });

  // Subtle ambient counter-wash keeps deep studio contrast balanced across 16:9 and 9:16.
  const bridgeCx = r2(w * (0.5 + 0.14 * Math.cos(t * 0.34 + hash01(seed, 9, 4) * Math.PI * 2)));
  const bridgeCy = r2(h * (0.5 + 0.14 * Math.sin(t * 0.29 + hash01(seed, 9, 5) * Math.PI * 2)));
  const bridgeR = r2(Math.hypot(w, h) * 0.45);

  return (
    <AbsoluteFill style={{ backgroundColor: baseColor, overflow: 'hidden' }} data-backdrop="meshGradient">
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
        aria-hidden="true"
      >
        <defs>
          {orbs.map((orb) => (
            <radialGradient
              key={orb.id}
              id={orb.id}
              gradientUnits="userSpaceOnUse"
              cx={orb.cx}
              cy={orb.cy}
              r={orb.r}
            >
              <stop offset="0" stopColor={orb.color} stopOpacity={r2(intensity)} />
              <stop offset="0.38" stopColor={orb.color} stopOpacity={r2(intensity * 0.56)} />
              <stop offset="0.72" stopColor={orb.color} stopOpacity={r2(intensity * 0.16)} />
              <stop offset="1" stopColor={orb.color} stopOpacity={0} />
            </radialGradient>
          ))}
          <radialGradient
            id={`${uid}b`}
            gradientUnits="userSpaceOnUse"
            cx={bridgeCx}
            cy={bridgeCy}
            r={bridgeR}
          >
            <stop offset="0" stopColor="#ffffff" stopOpacity={r2(intensity * 0.08)} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </radialGradient>
          {vignette > 0 && (
            <radialGradient id={`${uid}v`} cx="50%" cy="50%" r="72%">
              <stop offset="0.45" stopColor="#000000" stopOpacity={0} />
              <stop offset="1" stopColor="#000000" stopOpacity={r2(vignette * 0.72)} />
            </radialGradient>
          )}
          {grain > 0 && (
            <filter id={`${uid}g`} x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves={2} seed={seed} />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          )}
        </defs>

        <rect width={w} height={h} fill={baseColor} />
        {orbs.map((orb) => (
          <rect key={orb.id} width={w} height={h} fill={`url(#${orb.id})`} />
        ))}
        <rect width={w} height={h} fill={`url(#${uid}b)`} />
        {vignette > 0 && <rect width={w} height={h} fill={`url(#${uid}v)`} />}
        {grain > 0 && (
          <rect
            width={w}
            height={h}
            filter={`url(#${uid}g)`}
            opacity={r2(grain * 0.24)}
            style={{ mixBlendMode: 'overlay' }}
          />
        )}
      </svg>
    </AbsoluteFill>
  );
}
