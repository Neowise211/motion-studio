/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, harmonicBandEnergy, peakHoldLevel, r1, safeColor, safeNumber, safeString } from './audioMath';

type SpectrumStyle = 'mirrored' | 'bottom' | 'roundedPills' | 'peakCaps';

export function SpectrumBars({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `sb-grad-${uid}`;
  const glowId = `sb-glow-${uid}`;

  const rawStyle = safeString(props.style, 'mirrored');
  const style: SpectrumStyle =
    rawStyle === 'bottom' || rawStyle === 'roundedPills' || rawStyle === 'peakCaps' ? rawStyle : 'mirrored';
  const barCount = Math.round(safeNumber(props.barCount, 32, 12, 48));
  const bpm = safeNumber(props.bpm, 120, 40, 220);
  const energy = safeNumber(props.energy, 0.85, 0, 1);
  const seed = Math.floor(safeNumber(props.seed, 42, 0, 2147483647));
  const color1 = safeColor(props.color1, '#6366f1');
  const color2 = safeColor(props.color2, '#22d3ee');
  const peakColor = safeColor(props.peakColor, '#f8fafc');
  const showPeaks = props.showPeaks !== false;
  const gap = safeNumber(props.gap, 8, 2, 24);
  const glow = props.glow !== false;
  const offsetX = safeNumber(props.x, 0, -3000, 3000);
  const offsetY = safeNumber(props.y, 0, -3000, 3000);

  const isPortrait = height > width;
  const safeSpan = width * (isPortrait ? 0.86 : 0.72);
  const rawMaxHeight = safeNumber(props.maxHeight, 360, 80, 900);
  const maxSpanY = Math.min(rawMaxHeight, height * (isPortrait ? 0.42 : 0.62));
  const totalGap = gap * Math.max(0, barCount - 1);
  const barWidth = Math.max(4, (safeSpan - totalGap) / barCount);
  const totalWidth = barWidth * barCount + totalGap;
  const startX = -totalWidth / 2;

  const halfHeight = maxSpanY / 2;
  const baselineY = maxSpanY / 2;
  const svgPadX = 48;
  const svgPadY = 64;
  const viewW = Math.max(100, totalWidth + svgPadX * 2);
  const viewH = Math.max(100, maxSpanY + svgPadY * 2);

  const gradY1 = style === 'mirrored' || style === 'roundedPills' ? -halfHeight : -baselineY;
  const gradY2 = baselineY;

  const bars: React.ReactNode[] = [];
  const peaks: React.ReactNode[] = [];

  for (let i = 0; i < barCount; i++) {
    const level = harmonicBandEnergy(frame, fps, i, barCount, bpm, energy, seed);
    const peak = peakHoldLevel(frame, fps, i, barCount, bpm, energy, seed, 14);
    const x = r1(startX + i * (barWidth + gap));
    const centerX = r1(x + barWidth / 2);

    if (style === 'mirrored' || style === 'roundedPills') {
      const h = r1(Math.max(style === 'roundedPills' ? barWidth : 8, level * maxSpanY));
      const y = r1(-h / 2);
      const rx = r1(style === 'roundedPills' ? barWidth / 2 : Math.min(barWidth / 2, 8));
      bars.push(
        <rect
          key={`bar-${i}`}
          data-testid="spectrum-bar"
          x={x}
          y={y}
          width={r1(barWidth)}
          height={h}
          rx={rx}
          ry={rx}
          fill={`url(#${gradId})`}
        />,
      );
      if (style === 'roundedPills' && h > barWidth * 1.4) {
        bars.push(
          <rect
            key={`pill-hi-${i}`}
            x={r1(x + barWidth * 0.24)}
            y={r1(y + Math.min(10, barWidth * 0.35))}
            width={r1(Math.max(2, barWidth * 0.22))}
            height={r1(Math.max(4, h * 0.28))}
            rx={r1(barWidth * 0.12)}
            fill="#ffffff"
            opacity={0.28}
          />,
        );
      }
      if (showPeaks) {
        const peakHalf = Math.max(h / 2, (peak * maxSpanY) / 2);
        const dotR = r1(clamp(barWidth * 0.28, 2.5, 6));
        const topY = r1(-peakHalf - dotR - 6);
        const botY = r1(peakHalf + dotR + 6);
        peaks.push(
          <circle
            key={`pt-${i}`}
            data-testid="spectrum-peak"
            cx={centerX}
            cy={topY}
            r={dotR}
            fill={peakColor}
            opacity={0.92}
          />,
          <circle
            key={`pb-${i}`}
            data-testid="spectrum-peak"
            cx={centerX}
            cy={botY}
            r={dotR}
            fill={peakColor}
            opacity={0.65}
          />,
        );
      }
    } else if (style === 'peakCaps') {
      const h = r1(Math.max(8, level * maxSpanY));
      const y = r1(baselineY - h);
      const rx = r1(Math.min(barWidth / 3, 6));
      bars.push(
        <rect
          key={`bar-${i}`}
          data-testid="spectrum-bar"
          x={x}
          y={y}
          width={r1(barWidth)}
          height={h}
          rx={rx}
          fill={`url(#${gradId})`}
        />,
      );
      if (showPeaks) {
        const capH = r1(clamp(barWidth * 0.24, 4, 8));
        const peakSpan = Math.max(h, peak * maxSpanY);
        const capY = r1(baselineY - peakSpan - capH - 6);
        peaks.push(
          <rect
            key={`cap-${i}`}
            data-testid="spectrum-peak"
            x={x}
            y={capY}
            width={r1(barWidth)}
            height={capH}
            rx={r1(capH / 2)}
            fill={peakColor}
          />,
        );
      }
    } else {
      // bottom
      const h = r1(Math.max(8, level * maxSpanY));
      const y = r1(baselineY - h);
      const rx = r1(Math.min(barWidth / 2, 8));
      bars.push(
        <rect
          key={`bar-${i}`}
          data-testid="spectrum-bar"
          x={x}
          y={y}
          width={r1(barWidth)}
          height={h}
          rx={rx}
          fill={`url(#${gradId})`}
        />,
        <rect
          key={`ref-${i}`}
          x={x}
          y={r1(baselineY + 6)}
          width={r1(barWidth)}
          height={r1(Math.min(36, h * 0.24))}
          rx={rx}
          fill={`url(#${gradId})`}
          opacity={0.22}
        />,
      );
      if (showPeaks) {
        const dotR = r1(clamp(barWidth * 0.26, 2.5, 5.5));
        const peakSpan = Math.max(h, peak * maxSpanY);
        peaks.push(
          <circle
            key={`pbdot-${i}`}
            data-testid="spectrum-peak"
            cx={centerX}
            cy={r1(baselineY - peakSpan - dotR - 7)}
            r={dotR}
            fill={peakColor}
            opacity={0.9}
          />,
        );
      }
    }
  }

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', overflow: 'hidden' }}>
      <div
        data-testid="spectrum-bars"
        data-style={style}
        style={{
          position: 'absolute',
          left: width / 2 + offsetX,
          top: height / 2 + offsetY,
          translate: '-50% -50%',
          width: r1(viewW),
          height: r1(viewH),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width={r1(viewW)}
          height={r1(viewH)}
          viewBox={`${r1(-viewW / 2)} ${r1(-viewH / 2)} ${r1(viewW)} ${r1(viewH)}`}
          aria-label="Spectrum bars audio visualizer"
          style={{ overflow: 'visible' }}
        >
          <defs>
            <linearGradient
              id={gradId}
              gradientUnits="userSpaceOnUse"
              x1={0}
              y1={r1(gradY1)}
              x2={0}
              y2={r1(gradY2)}
            >
              <stop offset="0%" stopColor={color1} />
              <stop offset="100%" stopColor={color2} />
            </linearGradient>
            {glow && (
              <filter id={glowId} x="-30%" y="-40%" width="160%" height="180%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            )}
          </defs>
          {(style === 'mirrored' || style === 'roundedPills') && (
            <line
              x1={r1(startX - 12)}
              y1={0}
              x2={r1(startX + totalWidth + 12)}
              y2={0}
              stroke={color2}
              strokeOpacity={0.28}
              strokeWidth={2}
              strokeLinecap="round"
            />
          )}
          {(style === 'bottom' || style === 'peakCaps') && (
            <line
              x1={r1(startX - 12)}
              y1={r1(baselineY + 1)}
              x2={r1(startX + totalWidth + 12)}
              y2={r1(baselineY + 1)}
              stroke={color2}
              strokeOpacity={0.45}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          )}
          <g filter={glow ? `url(#${glowId})` : undefined}>{bars}</g>
          {peaks.length > 0 && <g filter={glow ? `url(#${glowId})` : undefined}>{peaks}</g>}
        </svg>
      </div>
    </AbsoluteFill>
  );
}
