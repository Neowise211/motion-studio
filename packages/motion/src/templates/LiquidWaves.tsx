import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, mix, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

type WavePaths = {
  fill: string;
  crest: string;
};

function buildHarmonicWave(
  spanW: number,
  baselineY: number,
  bottomY: number,
  amplitude: number,
  frequency: number,
  phase: number,
  segments = 48,
): WavePaths {
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = u * spanW;
    const theta = u * Math.PI * 2 * frequency + phase;
    const y =
      baselineY +
      amplitude *
        (0.68 * Math.sin(theta) +
          0.22 * Math.sin(theta * 1.9 + phase * 0.6) +
          0.1 * Math.cos(theta * 0.55 - phase * 0.8));
    pts.push([r2(x), r2(y)]);
  }

  const first = pts[0] ?? [0, baselineY];
  const last = pts[pts.length - 1] ?? [spanW, baselineY];

  // Midpoint quadratic smoothing produces crisp silk curves without sharp corners.
  let crest = `M${first[0]} ${first[1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    if (!curr || !next) continue;
    const mx = r2((curr[0] + next[0]) / 2);
    const my = r2((curr[1] + next[1]) / 2);
    crest += ` Q${curr[0]} ${curr[1]} ${mx} ${my}`;
  }
  crest += ` T${last[0]} ${last[1]}`;

  const fill = `${crest} L${r2(spanW)} ${r2(bottomY)} L0 ${r2(bottomY)} Z`;
  return { fill, crest };
}

export function LiquidWaves({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `lw${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const t = (num(frame, 0) / Math.max(1, num(fps, 30))) * clamp(num(props.speed, 1), 0, 4);

  const layers = Math.round(clamp(num(props.layers, 4), 2, 5));
  const amplitude = clamp(num(props.amplitude, 72), 10, 240);
  const frequency = clamp(num(props.frequency, 1.6), 0.5, 5);
  const primaryColor = str(props.primaryColor, '#38bdf8');
  const secondaryColor = str(props.secondaryColor, '#6366f1');
  const bgColor = str(props.bgColor, '#080d1a');
  const orientation = str(props.orientation, 'bottom');
  const opacity = clamp(num(props.opacity, 0.78), 0.1, 1);
  const seed = Math.round(clamp(num(props.seed, 11), 0, 9999));

  const isDiagonal = orientation === 'diagonal';
  const spanW = isDiagonal ? r2(Math.hypot(w, h) * 1.25) : w;
  const spanH = isDiagonal ? r2(Math.hypot(w, h) * 1.25) : h;
  const bottomY = r2(spanH + amplitude * 1.2);

  const startFrac = orientation === 'full' ? 0.22 : orientation === 'diagonal' ? 0.34 : 0.52;
  const endFrac = orientation === 'full' ? 0.84 : orientation === 'diagonal' ? 0.74 : 0.86;

  const waveLayers = Array.from({ length: layers }, (_, i) => {
    const k = layers === 1 ? 0.5 : i / (layers - 1);
    const baselineY = spanH * (startFrac + (endFrac - startFrac) * k);
    const layerAmp = amplitude * (0.78 + 0.34 * (1 - k * 0.45));
    const layerFreq = frequency * (0.86 + 0.14 * i);
    const direction = i % 2 === 0 ? 1 : -1;
    const phase = hash01(seed, i, 3) * Math.PI * 2 + t * (0.8 + i * 0.18) * direction;
    const paths = buildHarmonicWave(spanW, baselineY, bottomY, layerAmp, layerFreq, phase);
    const color = mix(secondaryColor, primaryColor, k);
    const crestColor = mix(color, '#ffffff', 0.38);
    const layerOpacity = r2(clamp(opacity * (0.58 + 0.42 * k), 0.12, 1));
    return { id: `${uid}l${i}`, color, crestColor, layerOpacity, ...paths };
  });

  const bgGlow = mix(bgColor, secondaryColor, 0.22);
  const groupTransform = isDiagonal
    ? `translate(${r2(w / 2)} ${r2(h / 2)}) rotate(-18) translate(${r2(-spanW / 2)} ${r2(-spanH / 2)})`
    : undefined;

  return (
    <AbsoluteFill style={{ backgroundColor: bgColor, overflow: 'hidden' }} data-backdrop="liquidWaves">
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`${uid}bg`} cx="50%" cy="28%" r="78%">
            <stop offset="0" stopColor={bgGlow} stopOpacity={0.65} />
            <stop offset="1" stopColor={bgColor} stopOpacity={1} />
          </radialGradient>
          {waveLayers.map((layer) => (
            <linearGradient key={layer.id} id={layer.id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={layer.color} stopOpacity={layer.layerOpacity} />
              <stop offset="0.58" stopColor={layer.color} stopOpacity={r2(layer.layerOpacity * 0.48)} />
              <stop offset="1" stopColor={bgColor} stopOpacity={r2(layer.layerOpacity * 0.18)} />
            </linearGradient>
          ))}
        </defs>

        <rect width={w} height={h} fill={bgColor} />
        <rect width={w} height={h} fill={`url(#${uid}bg)`} />

        <g transform={groupTransform}>
          {waveLayers.map((layer) => (
            <g key={layer.id}>
              <path d={layer.fill} fill={`url(#${layer.id})`} />
              <path
                d={layer.crest}
                fill="none"
                stroke={layer.crestColor}
                strokeWidth={1.6}
                strokeOpacity={r2(clamp(layer.layerOpacity * 0.6, 0.1, 0.8))}
              />
            </g>
          ))}
        </g>
      </svg>
    </AbsoluteFill>
  );
}
