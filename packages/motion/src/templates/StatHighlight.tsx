/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated tick marks have stable order */
import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#2dd4bf';
  const n = Number.parseInt(clean.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

export function formatStatValue(value: number, decimals: number, prefix: string, suffix: string): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const d = Math.min(3, Math.max(0, Math.round(Number.isFinite(decimals) ? decimals : 0)));
  const fixed = safeVal.toFixed(d);
  const [intPart = '0', fracPart] = fixed.split('.');
  const neg = intPart.startsWith('-');
  const digits = neg ? intPart.slice(1) : intPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const formatted = `${neg ? '-' : ''}${grouped}${fracPart !== undefined ? `.${fracPart}` : ''}`;
  return `${prefix}${formatted}${suffix}`;
}

export function StatHighlight({ frame, width, height, props }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1920);
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1080);
  const isPortrait = safeHeight > safeWidth;
  const unit = Math.min(safeWidth, safeHeight) / 1080;
  const scale = clamp(Number(props.scale ?? 1) || 1, 0.5, 1.5);

  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Plus Jakarta Sans';
  const stack = useBundledFont(family, 700);

  const eyebrow = String(props.eyebrow ?? '');
  const headline = String(props.headline ?? 'Render Consistency');
  const targetValue = Number(props.targetValue ?? 98.4);
  const decimals = Number(props.decimals ?? 1);
  const prefix = String(props.prefix ?? '');
  const suffix = String(props.suffix ?? '%');
  const ringPercent = clamp(Number(props.ringPercent ?? 98), 0, 100);
  const footnote = String(props.footnote ?? '');

  const bgColor = String(props.bgColor ?? '#0a0c12');
  const cardColor = String(props.cardColor ?? '#131722');
  const textColor = String(props.textColor ?? '#f8fafc');
  const mutedColor = String(props.mutedColor ?? '#94a3b8');
  const accentColor = String(props.accentColor ?? '#2dd4bf');
  const accentColor2 = String(props.accentColor2 ?? '#38bdf8');
  const trackColor = String(props.trackColor ?? '#242b3b');

  const startFrame = Number(props.startFrame ?? 0) || 0;
  const animateFrames = Math.max(1, Number(props.animateFrames ?? 48) || 48);

  const cardT = easeOutCubic(windowProgress(frame, startFrame, 18));
  const rawT = windowProgress(frame, startFrame + 4, animateFrames);
  const progressT = easeOutCubic(rawT);

  const currentValue = (Number.isFinite(targetValue) ? targetValue : 0) * progressT;
  const displayValue = formatStatValue(currentValue, decimals, prefix, suffix);
  const finalLabel = formatStatValue(targetValue, decimals, prefix, suffix);
  const currentRing = (ringPercent / 100) * progressT;

  // Ring geometry in SVG viewBox units (420 x 420)
  const vb = 420;
  const center = vb / 2;
  const radius = 166;
  const strokeW = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = r2(circumference * (1 - currentRing));

  // Tip dot coordinates in unrotated space (-90 deg start)
  const tipAngle = -Math.PI / 2 + currentRing * Math.PI * 2;
  const tipX = r2(center + radius * Math.cos(tipAngle));
  const tipY = r2(center + radius * Math.sin(tipAngle));

  const ringPx = r2((isPortrait ? 560 : 480) * unit);
  const charCount = Math.max(1, finalLabel.length);
  const numberFontPx = r2(Math.min(ringPx * 0.25, (ringPx * 0.68) / Math.max(3.2, charCount * 0.64)));

  const cardW = r2(isPortrait ? Math.min(safeWidth * 0.88, 920) : Math.min(safeWidth * 0.78, 1340));
  const padX = r2((isPortrait ? 54 : 88) * unit);
  const padY = r2((isPortrait ? 72 : 76) * unit);
  const eyebrowSize = r2((isPortrait ? 24 : 21) * unit);
  const headlineSize = r2((isPortrait ? 62 : 66) * unit);
  const footnoteSize = r2((isPortrait ? 26 : 24) * unit);

  const glowStrength = 0.22 + 0.08 * Math.sin((frame - startFrame) * 0.07);

  return (
    <div
      data-template="statHighlight"
      data-testid="stat-highlight"
      data-orientation={isPortrait ? 'vertical' : 'horizontal'}
      style={{
        position: 'absolute',
        inset: 0,
        width: safeWidth,
        height: safeHeight,
        background: `radial-gradient(ellipse 70% 60% at ${isPortrait ? '50% 38%' : '32% 50%'}, ${hexToRgba(accentColor, glowStrength * cardT)}, ${bgColor} 72%)`,
        fontFamily: stack,
        color: textColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: cardW,
          boxSizing: 'border-box',
          padding: `${padY}px ${padX}px`,
          borderRadius: r2(36 * unit),
          background: `linear-gradient(155deg, ${hexToRgba(accentColor, 0.07)} 0%, ${cardColor} 45%, ${cardColor} 100%)`,
          border: `1.5px solid ${hexToRgba(textColor, 0.1)}`,
          boxShadow: `0 ${r2(32 * unit)}px ${r2(80 * unit)}px rgba(0, 0, 0, 0.48)`,
          display: 'flex',
          flexDirection: isPortrait ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: r2((isPortrait ? 52 : 76) * unit),
          transform: `scale(${r2(scale * (0.94 + 0.06 * cardT))}) translateY(${r2((1 - cardT) * 26)}px)`,
          opacity: r2(cardT),
        }}
      >
        {/* Animated SVG circular progress ring with centered giant counter */}
        <div
          style={{
            position: 'relative',
            width: ringPx,
            height: ringPx,
            flex: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            data-testid="stat-ring"
            width={ringPx}
            height={ringPx}
            viewBox={`0 0 ${vb} ${vb}`}
            role="img"
            aria-label={`${headline}: ${displayValue}`}
            style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
          >
            <defs>
              <linearGradient id={`stat-grad-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={accentColor} />
                <stop offset="100%" stopColor={accentColor2} />
              </linearGradient>
              <filter id={`stat-glow-${uid}`} x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer decorative clock ticks */}
            {Array.from({ length: 12 }, (_, i) => {
              const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
              const r1 = radius + 28;
              const r2Tick = radius + 38;
              return (
                <line
                  key={i}
                  x1={r2(center + Math.cos(ang) * r1)}
                  y1={r2(center + Math.sin(ang) * r1)}
                  x2={r2(center + Math.cos(ang) * r2Tick)}
                  y2={r2(center + Math.sin(ang) * r2Tick)}
                  stroke={mutedColor}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  opacity={r2(0.32 * cardT)}
                />
              );
            })}

            {/* Track circle */}
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={trackColor}
              strokeWidth={strokeW}
            />

            {/* Progress arc */}
            <circle
              data-testid="stat-ring-progress"
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={`url(#stat-grad-${uid})`}
              strokeWidth={strokeW}
              strokeLinecap="round"
              strokeDasharray={`${r2(circumference)}`}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${center} ${center})`}
              filter={`url(#stat-glow-${uid})`}
              opacity={currentRing > 0 ? 1 : 0}
            />

            {/* Glowing tip marker */}
            {currentRing > 0.005 ? (
              <circle
                data-testid="stat-ring-tip"
                cx={tipX}
                cy={tipY}
                r={strokeW * 0.36}
                fill={textColor}
                opacity={r2(clamp(progressT * 2, 0, 1))}
              />
            ) : null}
          </svg>

          {/* Giant counting value */}
          <div
            data-testid="stat-value"
            style={{
              position: 'relative',
              fontSize: numberFontPx,
              fontWeight: 800,
              letterSpacing: '-0.035em',
              lineHeight: 1,
              fontVariantNumeric: 'tabular-nums',
              color: textColor,
              textAlign: 'center',
              userSelect: 'none',
            }}
          >
            {displayValue}
          </div>
        </div>

        {/* Copy block */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: isPortrait ? 'center' : 'flex-start',
            textAlign: isPortrait ? 'center' : 'left',
            gap: r2(20 * unit),
            flex: 1,
            minWidth: 0,
            opacity: r2(easeOutCubic(windowProgress(frame, startFrame + 8, 20))),
            transform: `translateY(${r2((1 - easeOutCubic(windowProgress(frame, startFrame + 8, 20))) * 18)}px)`,
          }}
        >
          {eyebrow ? (
            <div
              style={{
                fontSize: eyebrowSize,
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: accentColor,
              }}
            >
              {eyebrow}
            </div>
          ) : null}
          <div
            style={{
              fontSize: headlineSize,
              fontWeight: 800,
              letterSpacing: '-0.03em',
              lineHeight: 1.06,
              color: textColor,
            }}
          >
            {headline}
          </div>
          {/* Expanding accent bar */}
          <div
            style={{
              width: r2(84 * unit * progressT),
              height: r2(5 * unit),
              borderRadius: '9999px',
              background: `linear-gradient(90deg, ${accentColor}, ${accentColor2})`,
            }}
          />
          {footnote ? (
            <div
              style={{
                fontSize: footnoteSize,
                fontWeight: 400,
                lineHeight: 1.45,
                color: mutedColor,
                maxWidth: isPortrait ? '90%' : '100%',
              }}
            >
              {footnote}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
