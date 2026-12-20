import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

const SQRT3 = Math.sqrt(3);

function PatternGeometry({
  pattern,
  cellSize,
  strokeWidth,
  color,
}: {
  pattern: string;
  cellSize: number;
  strokeWidth: number;
  color: string;
}) {
  if (pattern === 'lines') {
    return (
      <path
        d={`M${r2(cellSize)} 0 L0 0 L0 ${r2(cellSize)}`}
        fill="none"
        stroke={color}
        strokeWidth={r2(strokeWidth)}
      />
    );
  }
  if (pattern === 'crosshairs') {
    const mid = r2(cellSize / 2);
    const arm = r2(Math.max(4, Math.min(cellSize * 0.16, 4 + strokeWidth * 2.4)));
    return (
      <path
        d={`M${r2(mid - arm)} ${mid} H${r2(mid + arm)} M${mid} ${r2(mid - arm)} V${r2(mid + arm)}`}
        fill="none"
        stroke={color}
        strokeWidth={r2(strokeWidth)}
        strokeLinecap="round"
      />
    );
  }
  if (pattern === 'isometric') {
    const iw = r2(cellSize * SQRT3);
    const ih = r2(cellSize);
    const hw = r2(iw / 2);
    const hh = r2(ih / 2);
    return (
      <g fill="none" stroke={color} strokeWidth={r2(strokeWidth)}>
        <path d={`M0 ${hh} L${hw} 0 L${iw} ${hh} L${hw} ${ih} Z`} />
        <circle cx={hw} cy={0} r={r2(Math.max(1.2, strokeWidth * 1.1))} fill={color} stroke="none" />
        <circle cx={0} cy={hh} r={r2(Math.max(1.2, strokeWidth * 1.1))} fill={color} stroke="none" />
      </g>
    );
  }
  const mid = r2(cellSize / 2);
  return <circle cx={mid} cy={mid} r={r2(Math.max(1.2, strokeWidth * 1.25))} fill={color} />;
}

export function KineticGrid({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `kg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const t = (num(frame, 0) / Math.max(1, num(fps, 30))) * clamp(num(props.speed, 1), 0, 4);

  const pattern = str(props.pattern, 'dots');
  const bgColor = str(props.bgColor, '#090b12');
  const gridColor = str(props.gridColor, '#2a3248');
  const accentColor = str(props.accentColor, '#6366f1');
  const cellSize = clamp(num(props.cellSize, 56), 24, 160);
  const strokeWidth = clamp(num(props.strokeWidth, 1.5), 0.5, 4);
  const sweep = str(props.sweep, 'diagonal');
  const spotlightFraction = clamp(num(props.spotlightRadius, 0.44), 0.15, 1.2);
  const baseOpacity = clamp(num(props.baseOpacity, 0.45), 0, 1);
  const fadeEdges = clamp(num(props.fadeEdges, 0.55), 0, 1);

  const diag = Math.hypot(w, h);
  let spotX = w * 0.5;
  let spotY = h * 0.5;
  if (sweep === 'diagonal') {
    const phase = Math.sin(t * 0.72);
    spotX = w * (0.5 + 0.34 * phase);
    spotY = h * (0.5 + 0.3 * Math.sin(t * 0.72 + 0.35));
  } else if (sweep === 'orbit') {
    spotX = w * (0.5 + 0.32 * Math.cos(t * 0.78));
    spotY = h * (0.5 + 0.28 * Math.sin(t * 0.78));
  } else if (sweep === 'horizontal') {
    spotX = w * (0.5 + 0.38 * Math.sin(t * 0.85));
    spotY = h * (0.5 + 0.08 * Math.cos(t * 0.5));
  } else if (sweep === 'pulse') {
    spotX = w * 0.5;
    spotY = h * 0.5;
  }

  const breathing = 1 + 0.12 * Math.sin(t * 1.15);
  const spotR = r2(diag * spotlightFraction * breathing);
  const cx = r2(spotX);
  const cy = r2(spotY);

  // Repeating radial pulse wave radiating from the spotlight center.
  const pulseCycle = (((t * 0.45) % 1) + 1) % 1;
  const pulseR = r2(Math.max(4, diag * 0.58 * pulseCycle));
  const pulseOpacity = r2((1 - pulseCycle) * 0.78);

  const patW = r2(pattern === 'isometric' ? cellSize * SQRT3 : cellSize);
  const patH = r2(cellSize);

  return (
    <AbsoluteFill style={{ backgroundColor: bgColor, overflow: 'hidden' }} data-backdrop="kineticGrid">
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', width: '100%', height: '100%' }}
        aria-hidden="true"
      >
        <defs>
          <pattern id={`${uid}base`} width={patW} height={patH} patternUnits="userSpaceOnUse">
            <PatternGeometry
              pattern={pattern}
              cellSize={cellSize}
              strokeWidth={strokeWidth}
              color={gridColor}
            />
          </pattern>
          <pattern id={`${uid}accent`} width={patW} height={patH} patternUnits="userSpaceOnUse">
            <PatternGeometry
              pattern={pattern}
              cellSize={cellSize}
              strokeWidth={strokeWidth * 1.15}
              color={accentColor}
            />
          </pattern>
          <radialGradient id={`${uid}glow`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={spotR}>
            <stop offset="0" stopColor={accentColor} stopOpacity={0.22} />
            <stop offset="0.52" stopColor={accentColor} stopOpacity={0.07} />
            <stop offset="1" stopColor={accentColor} stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`${uid}spot`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={spotR}>
            <stop offset="0" stopColor="#ffffff" stopOpacity={1} />
            <stop offset="0.45" stopColor="#ffffff" stopOpacity={0.62} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </radialGradient>
          <mask id={`${uid}spotMask`} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={h}>
            <rect width={w} height={h} fill={`url(#${uid}spot)`} />
            <circle
              cx={cx}
              cy={cy}
              r={pulseR}
              fill="none"
              stroke="#ffffff"
              strokeOpacity={pulseOpacity}
              strokeWidth={r2(Math.max(18, cellSize * 0.9))}
            />
          </mask>
          {fadeEdges > 0 && (
            <>
              <radialGradient id={`${uid}edgeGrad`} cx="50%" cy="50%" r="68%">
                <stop offset="0.4" stopColor="#ffffff" stopOpacity={1} />
                <stop offset="1" stopColor="#ffffff" stopOpacity={r2(1 - fadeEdges * 0.88)} />
              </radialGradient>
              <mask id={`${uid}edgeMask`} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={h}>
                <rect width={w} height={h} fill={`url(#${uid}edgeGrad)`} />
              </mask>
            </>
          )}
        </defs>

        <rect width={w} height={h} fill={bgColor} />
        <rect width={w} height={h} fill={`url(#${uid}glow)`} />

        <g mask={fadeEdges > 0 ? `url(#${uid}edgeMask)` : undefined}>
          <rect width={w} height={h} fill={`url(#${uid}base)`} opacity={r2(baseOpacity)} />
          <rect width={w} height={h} fill={`url(#${uid}accent)`} mask={`url(#${uid}spotMask)`} />
        </g>
      </svg>
    </AbsoluteFill>
  );
}
