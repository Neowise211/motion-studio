import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, mix, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

function beamAnchors(count: number): number[] {
  if (count === 1) return [0.5];
  if (count === 2) return [0.28, 0.72];
  return [0.2, 0.5, 0.8];
}

export function SpotlightStage({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `ss${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const t = (num(frame, 0) / Math.max(1, num(fps, 30))) * clamp(num(props.speed, 1), 0, 4);

  const beamCount = Math.round(clamp(num(props.beamCount, 2), 1, 3));
  const bgColor = str(props.bgColor, '#06080f');
  const beamColor = str(props.beamColor, '#8fb4ff');
  const accentColor = str(props.accentColor, '#e6f0ff');
  const floorColor = str(props.floorColor, '#141c30');
  const horizonY = clamp(num(props.horizonY, 0.74), 0.45, 0.9);
  const beamIntensity = clamp(num(props.beamIntensity, 0.55), 0.1, 1);
  const beamSpread = clamp(num(props.beamSpread, 0.38), 0.15, 0.9);
  const sway = clamp(num(props.sway, 0.45), 0, 1);
  const dustCount = Math.round(clamp(num(props.dustCount, 28), 0, 60));
  const seed = Math.round(clamp(num(props.seed, 42), 0, 9999));

  const floorY = r2(h * horizonY);
  const apexY = r2(-h * 0.12);
  const baseY = r2(h * 1.04);
  const beamHeight = baseY - apexY;
  const maxHalfSpread = w * (0.14 + beamSpread * 0.28);

  const anchors = beamAnchors(beamCount);
  const beams = anchors.map((anchorX, i) => {
    const phase = hash01(seed, i, 1) * Math.PI * 2;
    const freq = 0.42 + hash01(seed, i, 2) * 0.26;
    const ox = w * anchorX;
    // Slight inward aim toward center stage plus smooth sinusoidal sweep.
    const restTarget = w * (0.5 + (anchorX - 0.5) * 0.35);
    const targetX = restTarget + Math.sin(t * freq + phase) * w * 0.22 * sway;
    const coreHalf = maxHalfSpread * 0.46;
    const topHalf = Math.max(8, w * 0.018);

    const outerPoints = [
      `${r2(ox - topHalf)},${apexY}`,
      `${r2(ox + topHalf)},${apexY}`,
      `${r2(targetX + maxHalfSpread)},${baseY}`,
      `${r2(targetX - maxHalfSpread)},${baseY}`,
    ].join(' ');

    const innerPoints = [
      `${r2(ox - topHalf * 0.55)},${apexY}`,
      `${r2(ox + topHalf * 0.55)},${apexY}`,
      `${r2(targetX + coreHalf)},${baseY}`,
      `${r2(targetX - coreHalf)},${baseY}`,
    ].join(' ');

    const hitRatio = clamp((floorY - apexY) / Math.max(1, beamHeight), 0, 1);
    const poolX = r2(ox + (targetX - ox) * hitRatio);
    const poolRx = r2(maxHalfSpread * hitRatio * 1.05);
    const poolRy = r2(Math.max(16, h * 0.055));

    return {
      id: `${uid}b${i}`,
      ox: r2(ox),
      targetX: r2(targetX),
      outerPoints,
      innerPoints,
      poolX,
      poolRx,
      poolRy,
    };
  });

  const motes = Array.from({ length: dustCount }, (_, i) => {
    const startX = hash01(seed, i, 10) * w;
    const startY = hash01(seed, i, 11) * h;
    const driftX = (hash01(seed, i, 12) - 0.5) * 26;
    const driftY = -(10 + hash01(seed, i, 13) * 22);
    const rawX = startX + driftX * t + Math.sin(t * 0.7 + i) * 14;
    const rawY = startY + driftY * t;
    const x = ((rawX % w) + w) % w;
    const y = ((rawY % h) + h) % h;
    const isBokeh = hash01(seed, i, 14) > 0.76;
    const r = r2(isBokeh ? 4.5 + hash01(seed, i, 15) * 8.5 : 1.1 + hash01(seed, i, 16) * 2.2);
    const twinkle = 0.45 + 0.55 * Math.sin(t * (0.9 + hash01(seed, i, 17) * 1.4) + i * 1.9);

    // Brighten dust motes when passing through a volumetric beam cone.
    let lit = 0;
    const pyRatio = clamp((y - apexY) / Math.max(1, beamHeight), 0, 1);
    for (const beam of beams) {
      const centerAtY = beam.ox + (beam.targetX - beam.ox) * pyRatio;
      const halfAtY = Math.max(20, maxHalfSpread * pyRatio);
      const d = Math.abs(x - centerAtY) / halfAtY;
      if (d < 1.25) lit = Math.max(lit, 1 - d / 1.25);
    }

    const baseOp = isBokeh ? 0.12 : 0.24;
    const opacity = r2(clamp((baseOp + lit * 0.52) * twinkle * (0.55 + beamIntensity * 0.45), 0.04, 0.9));
    return {
      key: `${uid}d${i}`,
      x: r2(x),
      y: r2(y),
      r,
      opacity,
      color: lit > 0.35 ? accentColor : beamColor,
    };
  });

  const wallBottom = mix(bgColor, floorColor, 0.55);
  const floorDeep = mix(floorColor, '#000000', 0.45);

  return (
    <AbsoluteFill style={{ backgroundColor: bgColor, overflow: 'hidden' }} data-backdrop="spotlightStage">
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${uid}wall`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={bgColor} />
            <stop offset="1" stopColor={wallBottom} />
          </linearGradient>
          <linearGradient id={`${uid}floor`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={floorColor} />
            <stop offset="0.35" stopColor={mix(floorColor, bgColor, 0.45)} />
            <stop offset="1" stopColor={floorDeep} />
          </linearGradient>
          <linearGradient id={`${uid}beam`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={accentColor} stopOpacity={r2(beamIntensity * 0.72)} />
            <stop offset="0.32" stopColor={beamColor} stopOpacity={r2(beamIntensity * 0.38)} />
            <stop offset="0.78" stopColor={beamColor} stopOpacity={r2(beamIntensity * 0.1)} />
            <stop offset="1" stopColor={beamColor} stopOpacity={0} />
          </linearGradient>
          <linearGradient id={`${uid}core`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={accentColor} stopOpacity={r2(beamIntensity * 0.52)} />
            <stop offset="0.5" stopColor={accentColor} stopOpacity={r2(beamIntensity * 0.14)} />
            <stop offset="1" stopColor={accentColor} stopOpacity={0} />
          </linearGradient>
          <radialGradient id={`${uid}pool`} cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor={accentColor} stopOpacity={r2(beamIntensity * 0.48)} />
            <stop offset="0.45" stopColor={beamColor} stopOpacity={r2(beamIntensity * 0.22)} />
            <stop offset="1" stopColor={beamColor} stopOpacity={0} />
          </radialGradient>
          <linearGradient id={`${uid}horizon`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={beamColor} stopOpacity={0} />
            <stop offset="0.5" stopColor={accentColor} stopOpacity={r2(beamIntensity * 0.42)} />
            <stop offset="1" stopColor={beamColor} stopOpacity={0} />
          </linearGradient>
        </defs>

        <rect width={w} height={floorY} fill={`url(#${uid}wall)`} />
        <rect y={floorY} width={w} height={r2(h - floorY)} fill={`url(#${uid}floor)`} />

        {beams.map((beam) => (
          <g key={beam.id}>
            <polygon points={beam.outerPoints} fill={`url(#${uid}beam)`} />
            <polygon points={beam.innerPoints} fill={`url(#${uid}core)`} />
            <ellipse
              cx={beam.poolX}
              cy={r2(floorY + beam.poolRy * 0.2)}
              rx={beam.poolRx}
              ry={beam.poolRy}
              fill={`url(#${uid}pool)`}
            />
          </g>
        ))}

        <rect y={r2(floorY - 1.5)} width={w} height={3} fill={`url(#${uid}horizon)`} />

        <g>
          {motes.map((mote) => (
            <circle
              key={mote.key}
              cx={mote.x}
              cy={mote.y}
              r={mote.r}
              fill={mote.color}
              opacity={mote.opacity}
            />
          ))}
        </g>
      </svg>
    </AbsoluteFill>
  );
}
