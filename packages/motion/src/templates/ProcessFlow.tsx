/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { Fragment, useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, mix, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];

export type ProcessStep = {
  title: string;
  caption: string;
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#818cf8';
  const n = Number.parseInt(clean.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

export function parseProcessSteps(raw: string): ProcessStep[] {
  const parsed = raw
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((entry, idx) => {
      const [titlePart, ...rest] = entry.split('::');
      return {
        title: titlePart?.trim() || `Step ${idx + 1}`,
        caption: rest.join('::').trim(),
      };
    });
  return parsed;
}

function StepConnector({
  horizontal,
  progress,
  length,
  thickness,
  accentA,
  accentB,
  gradId,
}: {
  horizontal: boolean;
  progress: number;
  length: number;
  thickness: number;
  accentA: string;
  accentB: string;
  gradId: string;
}) {
  const drawT = easeOutCubic(progress);
  const headT = clamp((drawT - 0.65) / 0.35, 0, 1);
  const headSize = r2(Math.max(8, thickness * 3.4));
  const svgW = horizontal ? r2(length) : r2(headSize * 2.4);
  const svgH = horizontal ? r2(headSize * 2.4) : r2(length);

  const cx = r2(svgW / 2);
  const cy = r2(svgH / 2);
  const pad = r2(thickness + 2);
  const d = horizontal
    ? `M ${pad} ${cy} L ${r2(svgW - pad - headSize * 0.6)} ${cy}`
    : `M ${cx} ${pad} L ${cx} ${r2(svgH - pad - headSize * 0.6)}`;

  const arrowPoints = horizontal
    ? `${r2(svgW - pad - headSize)} ${r2(cy - headSize * 0.65)} ${r2(svgW - pad)} ${cy} ${r2(svgW - pad - headSize)} ${r2(cy + headSize * 0.65)}`
    : `${r2(cx - headSize * 0.65)} ${r2(svgH - pad - headSize)} ${cx} ${r2(svgH - pad)} ${r2(cx + headSize * 0.65)} ${r2(svgH - pad - headSize)}`;

  return (
    <svg
      data-testid="process-arrow"
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      aria-hidden="true"
      style={{ flex: 'none', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2={horizontal ? '1' : '0'} y2={horizontal ? '0' : '1'}>
          <stop offset="0%" stopColor={accentA} />
          <stop offset="100%" stopColor={accentB} />
        </linearGradient>
      </defs>
      {/* Subtle dashed guide rail */}
      <path
        d={d}
        fill="none"
        stroke={hexToRgba(accentA, 0.2)}
        strokeWidth={r2(Math.max(1.5, thickness * 0.75))}
        strokeDasharray="4 6"
        strokeLinecap="round"
      />
      {/* Self-drawing arrow shaft */}
      <path
        data-testid="process-arrow-path"
        d={d}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={r2(thickness)}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={r2(1 - drawT)}
        opacity={drawT > 0 ? 1 : 0}
      />
      {/* Arrowhead */}
      <polyline
        points={arrowPoints}
        fill="none"
        stroke={accentB}
        strokeWidth={r2(thickness)}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={r2(headT)}
      />
    </svg>
  );
}

export function ProcessFlow({ frame, width, height, props }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1920);
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1080);
  const isPortrait = safeHeight > safeWidth;
  const horizontal = !isPortrait;
  const unit = Math.min(safeWidth, safeHeight) / 1080;
  const scale = clamp(Number(props.scale ?? 1) || 1, 0.5, 1.5);

  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Inter';
  const stack = useBundledFont(family, 600);

  const bgColor = String(props.bgColor ?? '#0b0e14');
  const cardColor = String(props.cardColor ?? '#151a25');
  const textColor = String(props.textColor ?? '#f8fafc');
  const mutedColor = String(props.mutedColor ?? '#94a3b8');
  const accentColor = String(props.accentColor ?? '#818cf8');
  const secondaryAccent = String(props.secondaryAccent ?? '#38bdf8');
  const showNumbers = Boolean(props.showNumbers ?? true);

  const title = String(props.title ?? 'Production Workflow');
  const subtitle = String(props.subtitle ?? '');
  const steps = parseProcessSteps(String(props.steps ?? ''));
  const count = Math.max(1, steps.length);

  const startFrame = Number(props.startFrame ?? 0) || 0;
  const stepFrames = Math.max(6, Number(props.stepFrames ?? 22) || 22);

  const headerT = easeOutCubic(windowProgress(frame, startFrame, 18));

  // Responsive card and connector geometry.
  const arrowLen = r2(
    horizontal
      ? Math.max(48, (count >= 5 ? 56 : count === 4 ? 72 : 96) * unit)
      : Math.max(44, (count >= 5 ? 48 : 64) * unit),
  );
  const outerW = r2(horizontal ? Math.min(safeWidth * 0.9, 1680) : Math.min(safeWidth * 0.86, 860));
  const cardW = r2(horizontal ? (outerW - arrowLen * (count - 1)) / count : outerW);
  const cardH = r2(horizontal ? (count >= 5 ? 320 : 300) * unit : (count >= 5 ? 190 : 210) * unit);
  const titleSize = r2((isPortrait ? 58 : 54) * unit);
  const subtitleSize = r2((isPortrait ? 26 : 24) * unit);
  const stepTitleSize = r2((isPortrait ? 34 : count >= 5 ? 28 : 32) * unit);
  const stepCaptionSize = r2((isPortrait ? 24 : count >= 5 ? 20 : 22) * unit);
  const numSize = r2((isPortrait ? 22 : 20) * unit);
  const cardRadius = r2(24 * unit);
  const strokeThickness = r2(Math.max(2.5, 4 * unit));

  // Continuous sequential highlight pulse after cards finish entering.
  const allEnteredAt = startFrame + 10 + (count - 1) * stepFrames + stepFrames;
  const cycleFrames = Math.max(24, stepFrames * 1.15);
  const cycleIdx = frame >= allEnteredAt ? ((frame - allEnteredAt) / cycleFrames) % count : -1;

  return (
    <div
      data-template="processFlow"
      data-testid="process-flow"
      data-orientation={horizontal ? 'horizontal' : 'vertical'}
      style={{
        position: 'absolute',
        inset: 0,
        width: safeWidth,
        height: safeHeight,
        background: `radial-gradient(ellipse 75% 55% at 50% 42%, ${hexToRgba(accentColor, 0.14)}, ${bgColor} 72%)`,
        fontFamily: stack,
        color: textColor,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: outerW,
          transform: `scale(${r2(scale)})`,
          transformOrigin: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: r2((isPortrait ? 44 : 56) * unit),
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: r2(12 * unit),
            opacity: r2(headerT),
            transform: `translateY(${r2((1 - headerT) * 20)}px)`,
          }}
        >
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 800,
              letterSpacing: '-0.025em',
              lineHeight: 1.08,
            }}
          >
            {title}
          </div>
          {subtitle ? (
            <div
              style={{
                fontSize: subtitleSize,
                fontWeight: 500,
                color: mutedColor,
                lineHeight: 1.35,
              }}
            >
              {subtitle}
            </div>
          ) : null}
        </div>

        {/* Diagram row / column */}
        {steps.length === 0 ? (
          <div style={{ fontSize: stepCaptionSize, color: mutedColor }}>
            Add steps using &ldquo;Title :: Caption | Title :: Caption&rdquo;
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: horizontal ? 'row' : 'column',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
            }}
          >
            {steps.map((step, idx) => {
              const cardStart = startFrame + 10 + idx * stepFrames;
              const enterT = easeOutCubic(windowProgress(frame, cardStart, Math.min(18, stepFrames)));
              const arrowStart = cardStart + Math.floor(stepFrames * 0.45);
              const arrowProgress = windowProgress(frame, arrowStart, Math.max(8, stepFrames * 0.7));

              // Sequential highlight pulse: peaks as each card enters, then loops cleanly.
              const enterPulse = Math.exp(
                -(((frame - (cardStart + stepFrames * 0.35)) / (stepFrames * 0.45)) ** 2),
              );
              let loopPulse = 0;
              if (cycleIdx >= 0) {
                const rawDist = Math.abs(cycleIdx - idx);
                const wrapDist = Math.min(rawDist, count - rawDist);
                loopPulse = Math.max(0, 1 - wrapDist * 1.45);
              }
              const pulse = r2(clamp(Math.max(enterPulse, loopPulse), 0, 1) * enterT);

              const stepAccent = mix(accentColor, secondaryAccent, count > 1 ? idx / (count - 1) : 0);
              const shiftX = horizontal ? r2((1 - enterT) * 24 * unit) : 0;
              const shiftY = horizontal ? r2((1 - enterT) * 16 * unit) : r2((1 - enterT) * 22 * unit);
              const cardScale = r2(0.94 + 0.06 * enterT + 0.025 * pulse);

              return (
                <Fragment key={idx}>
                  <div
                    data-testid="process-step"
                    data-pulse={pulse}
                    style={{
                      width: cardW,
                      minHeight: cardH,
                      boxSizing: 'border-box',
                      padding: `${r2((horizontal ? 28 : 24) * unit)}px ${r2((horizontal ? 26 : 32) * unit)}px`,
                      borderRadius: cardRadius,
                      background: `linear-gradient(160deg, ${hexToRgba(stepAccent, 0.08 + pulse * 0.12)} 0%, ${cardColor} 65%)`,
                      border: `1.5px solid ${hexToRgba(stepAccent, 0.24 + pulse * 0.66)}`,
                      boxShadow: `0 ${r2(18 * unit)}px ${r2(44 * unit)}px rgba(0, 0, 0, 0.38), 0 0 ${r2(32 * unit)}px ${hexToRgba(stepAccent, pulse * 0.28)}`,
                      display: 'flex',
                      flexDirection: horizontal ? 'column' : 'row',
                      alignItems: horizontal ? 'flex-start' : 'center',
                      justifyContent: horizontal ? 'space-between' : 'flex-start',
                      gap: r2((horizontal ? 20 : 28) * unit),
                      opacity: r2(enterT),
                      transform: `translate(${shiftX}px, ${shiftY}px) scale(${cardScale})`,
                      flex: 'none',
                    }}
                  >
                    {showNumbers ? (
                      <div
                        style={{
                          minWidth: r2(56 * unit),
                          height: r2(42 * unit),
                          padding: `0 ${r2(14 * unit)}px`,
                          borderRadius: '9999px',
                          background: hexToRgba(stepAccent, 0.16 + pulse * 0.18),
                          border: `1px solid ${hexToRgba(stepAccent, 0.45 + pulse * 0.4)}`,
                          color: stepAccent,
                          fontSize: numSize,
                          fontWeight: 800,
                          letterSpacing: '0.06em',
                          fontVariantNumeric: 'tabular-nums',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flex: 'none',
                        }}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </div>
                    ) : null}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: r2(10 * unit),
                      }}
                    >
                      <div
                        style={{
                          fontSize: stepTitleSize,
                          fontWeight: 800,
                          letterSpacing: '-0.02em',
                          color: textColor,
                          lineHeight: 1.15,
                        }}
                      >
                        {step.title}
                      </div>
                      {step.caption ? (
                        <div
                          style={{
                            fontSize: stepCaptionSize,
                            fontWeight: 400,
                            color: mutedColor,
                            lineHeight: 1.4,
                          }}
                        >
                          {step.caption}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {idx < steps.length - 1 ? (
                    <StepConnector
                      horizontal={horizontal}
                      progress={arrowProgress}
                      length={arrowLen}
                      thickness={strokeThickness}
                      accentA={stepAccent}
                      accentB={mix(accentColor, secondaryAccent, count > 1 ? (idx + 1) / (count - 1) : 1)}
                      gradId={`pf-arr-${uid}-${idx}`}
                    />
                  ) : null}
                </Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
