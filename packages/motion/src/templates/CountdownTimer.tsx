/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-driven lists have stable order */
import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * clamp01(t) ** 3 : 1 - (-2 * clamp01(t) + 2) ** 3 / 2);

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#f97316';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`;
}

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

export type CountdownUnit = {
  value: string;
  prevValue: string;
  label: string;
};

/** Parse `DD:HH:MM:SS` (or `HH:MM:SS` / `MM:SS`) into total seconds without using system clocks. */
export function parseTargetCountdown(raw: string): number {
  const parts = raw
    .split(':')
    .map((p) => Number.parseInt(p.trim(), 10))
    .map((n) => (Number.isFinite(n) && n >= 0 ? n : 0));
  if (parts.length === 4) {
    const [d = 0, h = 0, m = 0, s = 0] = parts;
    return d * 86400 + h * 3600 + m * 60 + s;
  }
  if (parts.length === 3) {
    const [h = 0, m = 0, s = 0] = parts;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const [m = 0, s = 0] = parts;
    return m * 60 + s;
  }
  return parts[0] ?? 0;
}

export function formatCountdownUnits(
  totalSeconds: number,
  mode: 'seconds' | 'target',
): Array<{ value: string; label: string }> {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (mode === 'target') {
    const days = Math.floor(s / 86400);
    const hours = Math.floor((s % 86400) / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return [
      { value: pad2(days), label: 'DAYS' },
      { value: pad2(hours), label: 'HRS' },
      { value: pad2(mins), label: 'MIN' },
      { value: pad2(secs), label: 'SEC' },
    ];
  }
  if (s >= 60) {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return [
      { value: pad2(mins), label: 'MIN' },
      { value: pad2(secs), label: 'SEC' },
    ];
  }
  return [{ value: pad2(s), label: 'SEC' }];
}

export type CountdownState = {
  startSeconds: number;
  remainingSeconds: number;
  prevSeconds: number;
  flipProgress: number;
  ringProgress: number;
  tickPulse: number;
  isComplete: boolean;
  displayText: string;
  units: CountdownUnit[];
};

export function countdownState(
  frame: number,
  fps: number,
  options: { mode: 'seconds' | 'target'; fromSeconds: number; targetCountdown: string },
): CountdownState {
  const safeFps = Math.max(1, fps);
  const safeFrame = Math.max(0, frame);
  const startSeconds =
    options.mode === 'target'
      ? Math.max(0, parseTargetCountdown(options.targetCountdown))
      : Math.max(1, Math.round(options.fromSeconds));

  const elapsedWhole = Math.floor(safeFrame / safeFps);
  const remainingSeconds = Math.max(0, startSeconds - elapsedWhole);
  const prevSeconds = elapsedWhole > 0 ? Math.max(0, startSeconds - (elapsedWhole - 1)) : remainingSeconds;
  const frameInSecond = safeFrame - elapsedWhole * safeFps;
  const flipFrames = Math.min(12, Math.max(4, Math.round(safeFps * 0.35)));
  const flipProgress = remainingSeconds !== prevSeconds ? clamp01(frameInSecond / flipFrames) : 1;
  const tickPulse =
    remainingSeconds !== prevSeconds ? 1 - easeOutCubic(frameInSecond / Math.max(4, safeFps * 0.3)) : 0;

  const continuousElapsed = safeFrame / safeFps;
  const ringProgress =
    options.mode === 'target'
      ? 1 - (remainingSeconds % 60) / 60
      : startSeconds > 0
        ? clamp01(continuousElapsed / startSeconds)
        : 1;

  const currentUnits = formatCountdownUnits(remainingSeconds, options.mode);
  const prevUnits = formatCountdownUnits(prevSeconds, options.mode);
  const units: CountdownUnit[] = currentUnits.map((u, idx) => ({
    value: u.value,
    prevValue: prevUnits[idx]?.value ?? u.value,
    label: u.label,
  }));

  const displayText =
    options.mode === 'target'
      ? units.map((u) => u.value).join(':')
      : startSeconds >= 60
        ? `${pad2(Math.floor(remainingSeconds / 60))}:${pad2(remainingSeconds % 60)}`
        : pad2(remainingSeconds);

  return {
    startSeconds,
    remainingSeconds,
    prevSeconds,
    flipProgress,
    ringProgress,
    tickPulse,
    isComplete: remainingSeconds === 0,
    displayText,
    units,
  };
}

function FlipTile({
  value,
  prevValue,
  flipProgress,
  tileWidth,
  tileHeight,
  fontSize,
  cardColor,
  textColor,
  accentColor,
  headingFont,
  unit,
}: {
  value: string;
  prevValue: string;
  flipProgress: number;
  tileWidth: number;
  tileHeight: number;
  fontSize: number;
  cardColor: string;
  textColor: string;
  accentColor: string;
  headingFont: string;
  unit: number;
}) {
  const changed = value !== prevValue && flipProgress < 1;
  const topAngle = changed ? Math.min(90, easeInOutCubic(Math.min(1, flipProgress * 2)) * 90) : 0;
  const bottomAngle = changed
    ? -90 + Math.min(90, easeInOutCubic(Math.max(0, (flipProgress - 0.5) * 2)) * 90)
    : 0;
  const radius = Math.max(8, 22 * unit);
  const halfH = tileHeight / 2;

  const textStyle = {
    fontFamily: headingFont,
    fontSize,
    fontWeight: 700,
    lineHeight: `${tileHeight}px`,
    letterSpacing: '-0.04em',
    fontVariantNumeric: 'tabular-nums' as const,
    color: textColor,
    textAlign: 'center' as const,
    width: '100%',
    height: tileHeight,
    userSelect: 'none' as const,
  };

  return (
    <div
      style={{
        position: 'relative',
        width: tileWidth,
        height: tileHeight,
        perspective: tileHeight * 3.2,
        borderRadius: radius,
        boxShadow: `0 ${(22 * unit).toFixed(1)}px ${(52 * unit).toFixed(1)}px rgba(0, 0, 0, 0.55), 0 0 ${(28 * unit).toFixed(1)}px ${hexAlpha(accentColor, 0.14)}`,
      }}
    >
      {/* Static upper half: shows NEW value */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: tileWidth,
          height: halfH,
          overflow: 'hidden',
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
          background: `linear-gradient(180deg, ${hexAlpha('#ffffff', 0.09)} 0%, ${cardColor} 100%)`,
          border: `1px solid ${hexAlpha('#ffffff', 0.11)}`,
          borderBottom: 'none',
          boxSizing: 'border-box',
        }}
      >
        <div style={textStyle}>{value}</div>
      </div>

      {/* Static lower half: shows OLD value during flip, NEW value once settled */}
      <div
        style={{
          position: 'absolute',
          top: halfH,
          left: 0,
          width: tileWidth,
          height: halfH,
          overflow: 'hidden',
          borderBottomLeftRadius: radius,
          borderBottomRightRadius: radius,
          background: `linear-gradient(180deg, ${cardColor} 0%, ${hexAlpha('#000000', 0.25)} 100%)`,
          border: `1px solid ${hexAlpha('#ffffff', 0.08)}`,
          borderTop: 'none',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ ...textStyle, transform: `translateY(-${halfH}px)` }}>
          {changed ? prevValue : value}
        </div>
      </div>

      {/* Animated falling top flap (OLD value) */}
      {changed && flipProgress < 0.5 && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: tileWidth,
            height: halfH,
            overflow: 'hidden',
            borderTopLeftRadius: radius,
            borderTopRightRadius: radius,
            background: `linear-gradient(180deg, ${hexAlpha('#ffffff', 0.09)} 0%, ${cardColor} 100%)`,
            border: `1px solid ${hexAlpha('#ffffff', 0.11)}`,
            borderBottom: 'none',
            boxSizing: 'border-box',
            transformOrigin: 'center bottom',
            transform: `rotateX(-${topAngle.toFixed(2)}deg)`,
            backfaceVisibility: 'hidden',
          }}
        >
          <div style={textStyle}>{prevValue}</div>
        </div>
      )}

      {/* Animated unfolding bottom flap (NEW value) */}
      {changed && flipProgress >= 0.5 && (
        <div
          style={{
            position: 'absolute',
            top: halfH,
            left: 0,
            width: tileWidth,
            height: halfH,
            overflow: 'hidden',
            borderBottomLeftRadius: radius,
            borderBottomRightRadius: radius,
            background: `linear-gradient(180deg, ${cardColor} 0%, ${hexAlpha('#000000', 0.22)} 100%)`,
            border: `1px solid ${hexAlpha('#ffffff', 0.09)}`,
            borderTop: 'none',
            boxSizing: 'border-box',
            transformOrigin: 'center top',
            transform: `rotateX(${Math.abs(bottomAngle).toFixed(2)}deg)`,
            backfaceVisibility: 'hidden',
          }}
        >
          <div style={{ ...textStyle, transform: `translateY(-${halfH}px)` }}>{value}</div>
        </div>
      )}

      {/* Mechanical center split hinge crease */}
      <div
        style={{
          position: 'absolute',
          top: halfH - Math.max(1.5, 2 * unit),
          left: 0,
          right: 0,
          height: Math.max(3, 4 * unit),
          background: 'rgba(0, 0, 0, 0.72)',
          boxShadow: `0 1px 0 ${hexAlpha('#ffffff', 0.08)}`,
          zIndex: 4,
        }}
      />
      {/* Side hinge pins */}
      {[-1, 1].map((side) => (
        <div
          key={side}
          style={{
            position: 'absolute',
            top: halfH - 7 * unit,
            left: side === -1 ? 4 * unit : undefined,
            right: side === 1 ? 4 * unit : undefined,
            width: 5 * unit,
            height: 14 * unit,
            borderRadius: 3 * unit,
            background: hexAlpha('#ffffff', 0.2),
            zIndex: 5,
          }}
        />
      ))}
    </div>
  );
}

export function CountdownTimer({ frame, fps, width, height, props }: MotionComponentProps) {
  const gradId = `cd-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isPortrait = height > width;
  const unit = isPortrait ? width / 1080 : Math.min(width / 1920, height / 1080);

  const styleRaw = str(props.style, 'flipCard');
  const style = styleRaw === 'radialRing' || styleRaw === 'minimalBold' ? styleRaw : 'flipCard';
  const mode = str(props.mode, 'seconds') === 'target' ? 'target' : 'seconds';
  const fromSeconds = Math.max(1, Math.round(num(props.fromSeconds, 10)));
  const targetCountdown = str(props.targetCountdown, '03:14:25:09');
  const label = str(props.label, 'LAUNCHING IN');
  const sublabel = str(props.sublabel, 'Live release begins when the clock hits zero');
  const showSublabel = props.showSublabel !== false;
  const finishLabel = str(props.finishLabel, 'WE ARE LIVE');

  const fontFamily = str(props.fontFamily, 'Inter');
  const bodyFont = useBundledFont(fontFamily, 500);
  const headingFont = useBundledFont(fontFamily, 700);

  const bgColor = str(props.bgColor, '#09090b');
  const cardColor = str(props.cardColor, '#18181b');
  const textColor = str(props.textColor, '#fafafa');
  const accentColor = str(props.accentColor, '#f97316');
  const showBackground = props.showBackground !== false;

  const state = countdownState(frame, fps, { mode, fromSeconds, targetCountdown });
  const enter = easeOutCubic(frame / 14);
  const dotPulse = 0.55 + 0.45 * Math.sin(frame * 0.16);

  const padX = (isPortrait ? 64 : 112) * unit;
  const padY = (isPortrait ? 96 : 80) * unit;

  const unitCount = state.units.length;
  const useTwoByTwo = isPortrait && unitCount === 4;
  const tileWidth =
    (useTwoByTwo
      ? 330
      : isPortrait
        ? unitCount === 1
          ? 520
          : 340
        : unitCount === 4
          ? 275
          : unitCount === 2
            ? 340
            : 400) * unit;
  const tileHeight = tileWidth * 1.12;
  const tileFontSize = tileWidth * 0.56;

  // Radial ring geometry
  const ringSize = (isPortrait ? 640 : 540) * unit;
  const ringStroke = 22 * unit;
  const ringRadius = (ringSize - ringStroke * 2) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - state.ringProgress);
  const tipAngle = -Math.PI / 2 + state.ringProgress * Math.PI * 2;
  const tipX = ringSize / 2 + Math.cos(tipAngle) * ringRadius;
  const tipY = ringSize / 2 + Math.sin(tipAngle) * ringRadius;

  return (
    <AbsoluteFill
      data-testid="countdown-timer"
      data-style={style}
      data-mode={mode}
      data-remaining={String(state.remainingSeconds)}
      data-display={state.displayText}
      style={{
        background: showBackground
          ? `radial-gradient(circle at 50% 45%, ${hexAlpha(accentColor, 0.2)} 0%, ${bgColor} 60%)`
          : 'transparent',
        color: textColor,
        fontFamily: bodyFont,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: `${padY}px ${padX}px`,
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: (isPortrait ? 48 : 42) * unit,
          opacity: enter,
          transform: `translateY(${((1 - enter) * 20 * unit).toFixed(2)}px)`,
        }}
      >
        {label && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 14 * unit,
              padding: `${10 * unit}px ${26 * unit}px`,
              borderRadius: 999,
              background: hexAlpha(accentColor, 0.14),
              border: `1px solid ${hexAlpha(accentColor, 0.38)}`,
            }}
          >
            <span
              style={{
                width: 11 * unit,
                height: 11 * unit,
                borderRadius: '50%',
                background: accentColor,
                opacity: state.isComplete ? 1 : dotPulse,
                boxShadow: `0 0 ${14 * unit}px ${accentColor}`,
              }}
            />
            <span
              style={{
                fontFamily: headingFont,
                fontSize: (isPortrait ? 24 : 22) * unit,
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: textColor,
              }}
            >
              {state.isComplete && finishLabel ? finishLabel : label}
            </span>
          </div>
        )}

        {style === 'flipCard' && (
          <div
            style={{
              display: useTwoByTwo ? 'grid' : 'flex',
              gridTemplateColumns: useTwoByTwo ? 'repeat(2, auto)' : undefined,
              alignItems: 'center',
              justifyContent: 'center',
              gap: (useTwoByTwo ? 36 : isPortrait ? 28 : 30) * unit,
            }}
          >
            {state.units.map((u, idx) => (
              <div
                key={u.label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: (isPortrait ? 20 : 30) * unit,
                }}
              >
                <div
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 * unit }}
                >
                  <FlipTile
                    value={u.value}
                    prevValue={u.prevValue}
                    flipProgress={state.flipProgress}
                    tileWidth={tileWidth}
                    tileHeight={tileHeight}
                    fontSize={tileFontSize}
                    cardColor={cardColor}
                    textColor={textColor}
                    accentColor={accentColor}
                    headingFont={headingFont}
                    unit={unit}
                  />
                  <div
                    style={{
                      fontFamily: headingFont,
                      fontSize: (isPortrait ? 20 : 19) * unit,
                      fontWeight: 700,
                      letterSpacing: '0.2em',
                      color: hexAlpha(textColor, 0.58),
                    }}
                  >
                    {u.label}
                  </div>
                </div>
                {!useTwoByTwo && idx < state.units.length - 1 && (
                  <div
                    style={{
                      fontFamily: headingFont,
                      fontSize: tileFontSize * 0.65,
                      fontWeight: 700,
                      color: accentColor,
                      transform: `translateY(-${22 * unit}px)`,
                      opacity: 0.45 + 0.55 * (1 - state.tickPulse * 0.35),
                    }}
                  >
                    :
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {style === 'radialRing' && (
          <div
            style={{
              position: 'relative',
              width: ringSize,
              height: ringSize,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg
              aria-hidden="true"
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
            >
              <defs>
                <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={accentColor} />
                  <stop offset="100%" stopColor={textColor} />
                </linearGradient>
              </defs>
              {/* Subtle dial ticks */}
              {Array.from({ length: 24 }, (_, i) => {
                const a = (i / 24) * Math.PI * 2;
                const rIn = ringRadius - 26 * unit;
                const rOut = ringRadius - (i % 6 === 0 ? 12 : 18) * unit;
                return (
                  <line
                    key={i}
                    x1={(ringSize / 2 + Math.cos(a) * rIn).toFixed(2)}
                    y1={(ringSize / 2 + Math.sin(a) * rIn).toFixed(2)}
                    x2={(ringSize / 2 + Math.cos(a) * rOut).toFixed(2)}
                    y2={(ringSize / 2 + Math.sin(a) * rOut).toFixed(2)}
                    stroke={hexAlpha(textColor, i % 6 === 0 ? 0.32 : 0.14)}
                    strokeWidth={Math.max(1.5, (i % 6 === 0 ? 3 : 2) * unit)}
                    strokeLinecap="round"
                  />
                );
              })}
              {/* Base track */}
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill={hexAlpha(cardColor, 0.55)}
                stroke={hexAlpha(textColor, 0.12)}
                strokeWidth={ringStroke}
              />
              {/* Progress arc */}
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth={ringStroke}
                strokeLinecap="round"
                strokeDasharray={ringCircumference.toFixed(2)}
                strokeDashoffset={ringOffset.toFixed(2)}
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
              {/* Arc tip beacon */}
              <circle
                cx={tipX.toFixed(2)}
                cy={tipY.toFixed(2)}
                r={(ringStroke * 0.62).toFixed(2)}
                fill={accentColor}
              />
            </svg>
            <div
              style={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8 * unit,
                transform: `scale(${(1 + state.tickPulse * 0.04).toFixed(4)})`,
              }}
            >
              <div
                style={{
                  fontFamily: headingFont,
                  fontSize: (mode === 'target' ? ringSize * 0.16 : ringSize * 0.3) * 1,
                  fontWeight: 700,
                  lineHeight: 1,
                  letterSpacing: '-0.04em',
                  fontVariantNumeric: 'tabular-nums',
                  color: textColor,
                }}
              >
                {state.displayText}
              </div>
              <div
                style={{
                  fontSize: 20 * unit,
                  fontWeight: 600,
                  letterSpacing: '0.18em',
                  color: accentColor,
                }}
              >
                {mode === 'target' ? 'DD : HH : MM : SS' : state.startSeconds >= 60 ? 'MIN : SEC' : 'SECONDS'}
              </div>
            </div>
          </div>
        )}

        {style === 'minimalBold' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 28 * unit,
            }}
          >
            <div
              style={{
                fontFamily: headingFont,
                fontSize: (mode === 'target' ? (isPortrait ? 120 : 196) : isPortrait ? 260 : 300) * unit,
                fontWeight: 700,
                lineHeight: 0.96,
                letterSpacing: '-0.05em',
                fontVariantNumeric: 'tabular-nums',
                color: textColor,
                transform: `scale(${(1 + state.tickPulse * 0.05).toFixed(4)})`,
                textShadow: `0 0 ${48 * unit}px ${hexAlpha(accentColor, 0.25)}`,
              }}
            >
              {state.displayText}
            </div>
            <div
              style={{
                width: (isPortrait ? 640 : 720) * unit,
                height: Math.max(6, 10 * unit),
                borderRadius: 999,
                background: hexAlpha(textColor, 0.12),
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${(state.ringProgress * 100).toFixed(2)}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: accentColor,
                  boxShadow: `0 0 ${20 * unit}px ${hexAlpha(accentColor, 0.7)}`,
                }}
              />
            </div>
          </div>
        )}

        {showSublabel && sublabel && (
          <div
            style={{
              fontSize: (isPortrait ? 28 : 26) * unit,
              fontWeight: 500,
              color: hexAlpha(textColor, 0.68),
              textAlign: 'center',
              maxWidth: 820 * unit,
              lineHeight: 1.4,
            }}
          >
            {sublabel}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}
