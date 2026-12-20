/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated glitch slices */
import type { CSSProperties } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';
import { useBundledFont } from './fonts';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

export function GlitchHeadline({ frame, props }: MotionComponentProps) {
  const text = str(props.text, 'SIGNAL LOST');
  const subtext = str(props.subtext, 'TRANSMISSION INTERRUPTED // 04');
  const fontSize = clamp(num(props.fontSize, 104), 24, 240);
  const weight = Number(str(props.fontWeight, '700')) === 600 ? 600 : 700;
  const stack = useBundledFont(str(props.fontFamily, 'Inter'), weight);
  const intensity = clamp(num(props.intensity, 0.75), 0, 1);
  const glitchEveryFrames = Math.max(4, Math.round(num(props.glitchEveryFrames, 24)));
  const burstDuration = Math.max(1, Math.round(num(props.burstDuration, 7)));
  const sliceCount = Math.round(clamp(num(props.slices, 6), 2, 12));
  const seed = num(props.seed, 17);
  const textColor = str(props.textColor, '#f8fafc');
  const subtextColor = str(props.subtextColor, '#94a3b8');
  const cyanColor = str(props.cyanColor, '#22d3ee');
  const magentaColor = str(props.magentaColor, '#f43f5e');
  const scanlines = props.scanlines !== false;
  const align = str(props.align, 'center') as 'left' | 'center' | 'right';
  const padding = clamp(num(props.padding, 64), 0, 300);
  const transparent = props.transparent !== false;
  const background = str(props.background, '#09090b');

  // Purely frame-driven burst envelope: intro kick + periodic glitch windows.
  const cyclePos = ((frame % glitchEveryFrames) + glitchEveryFrames) % glitchEveryFrames;
  const burstIndex = Math.floor(frame / glitchEveryFrames);
  const inPeriodicBurst = cyclePos < Math.min(burstDuration, glitchEveryFrames);
  const inIntroBurst = frame >= 0 && frame < Math.min(8, burstDuration + 2);
  const isBurst = intensity > 0 && (inPeriodicBurst || inIntroBurst);

  const burstPeak = inIntroBurst
    ? 1 - frame / Math.max(1, Math.min(8, burstDuration + 2))
    : inPeriodicBurst
      ? 1 - (cyclePos / Math.max(1, burstDuration)) * 0.45
      : 0;

  const energyHash = hash01(seed, frame, 11);
  const burstStrength = isBurst ? clamp((0.55 + energyHash * 0.55) * burstPeak * intensity, 0, 1) : 0;

  // Ambient chromatic micro-fringe stays subtle during calm frames.
  const ambientShift = r2(intensity * 1.4);
  const rgbShift = r2(ambientShift + burstStrength * fontSize * 0.14);
  const rgbVertical = isBurst ? r2((hash01(seed, frame, 23) - 0.5) * 6 * burstStrength) : 0;
  const baseJitterX = isBurst ? r2((hash01(seed, frame, 31) - 0.5) * 14 * burstStrength) : 0;
  const baseSkew = isBurst ? r2((hash01(seed, frame, 41) - 0.5) * 5 * burstStrength) : 0;

  const headlineStyle: CSSProperties = {
    fontFamily: stack,
    fontSize,
    fontWeight: weight,
    lineHeight: 0.98,
    letterSpacing: r2(-fontSize * 0.03),
    textAlign: align,
    whiteSpace: 'pre-wrap',
    margin: 0,
    maxWidth: '100%',
  };

  // Build deterministic horizontal slice bands when bursting.
  const slices = Array.from({ length: sliceCount }, (_, i) => {
    const topPct = r2((i / sliceCount) * 100);
    const bottomPct = r2(100 - ((i + 1) / sliceCount) * 100);
    const trigger = hash01(seed, burstIndex * 37 + frame * 7 + i, 53);
    const active = isBurst && trigger > 0.34;
    const dx = active
      ? r2((hash01(seed, frame * 13 + i, 67) - 0.5) * 2 * fontSize * 0.28 * burstStrength)
      : 0;
    const tintRoll = hash01(seed, frame * 5 + i, 79);
    const sliceColor =
      active && tintRoll > 0.78 ? cyanColor : active && tintRoll < 0.2 ? magentaColor : textColor;
    return { topPct, bottomPct, dx, active, sliceColor };
  });

  const subtextShift = isBurst ? r2((hash01(seed, frame, 97) - 0.5) * 12 * burstStrength) : 0;
  const alignItems = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';

  return (
    <AbsoluteFill
      data-template="glitchHeadline"
      data-seed={String(seed)}
      data-burst={isBurst ? 'true' : 'false'}
      style={{
        background: transparent ? 'transparent' : background,
        padding,
        justifyContent: 'center',
        alignItems,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems,
          gap: Math.max(16, Math.round(fontSize * 0.24)),
          maxWidth: '100%',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'relative',
            maxWidth: '100%',
            transform: `translate3d(${baseJitterX}px, 0, 0) skewX(${baseSkew}deg)`,
          }}
        >
          {/* Cyan chromatic split layer */}
          <div
            aria-hidden="true"
            style={{
              ...headlineStyle,
              position: 'absolute',
              inset: 0,
              color: cyanColor,
              opacity: r2(intensity > 0 ? 0.42 + burstStrength * 0.48 : 0),
              transform: `translate3d(${-rgbShift}px, ${-rgbVertical}px, 0)`,
              mixBlendMode: 'screen',
              pointerEvents: 'none',
            }}
          >
            {text}
          </div>

          {/* Magenta chromatic split layer */}
          <div
            aria-hidden="true"
            style={{
              ...headlineStyle,
              position: 'absolute',
              inset: 0,
              color: magentaColor,
              opacity: r2(intensity > 0 ? 0.42 + burstStrength * 0.48 : 0),
              transform: `translate3d(${rgbShift}px, ${rgbVertical}px, 0)`,
              mixBlendMode: 'screen',
              pointerEvents: 'none',
            }}
          >
            {text}
          </div>

          {/* Primary clean base headline */}
          <div
            style={{
              ...headlineStyle,
              position: 'relative',
              color: textColor,
              opacity: isBurst ? 0.86 : 1,
            }}
          >
            {text}
          </div>

          {/* Deterministic horizontal slice-shift overlays */}
          {slices.map(
            (slice, i) =>
              slice.active && (
                <div
                  key={`s-${i}`}
                  aria-hidden="true"
                  data-glitch-slice={String(i)}
                  style={{
                    ...headlineStyle,
                    position: 'absolute',
                    inset: 0,
                    color: slice.sliceColor,
                    clipPath: `inset(${slice.topPct}% 0 ${slice.bottomPct}% 0)`,
                    transform: `translate3d(${slice.dx}px, 0, 0)`,
                    pointerEvents: 'none',
                  }}
                >
                  {text}
                </div>
              ),
          )}

          {/* Subtle horizontal scanlines during glitch frames */}
          {scanlines && isBurst && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: '-8px -16px',
                backgroundImage:
                  'repeating-linear-gradient(0deg, rgba(0,0,0,0.42) 0px, rgba(0,0,0,0.42) 2px, transparent 2px, transparent 6px)',
                opacity: r2(0.25 + burstStrength * 0.45),
                pointerEvents: 'none',
              }}
            />
          )}
        </div>

        {/* Tracked editorial subtext */}
        {subtext.trim().length > 0 && (
          <div
            style={{
              fontFamily: stack,
              fontSize: Math.max(18, Math.round(fontSize * 0.24)),
              fontWeight: 500,
              letterSpacing: r2(Math.max(2, fontSize * 0.045)),
              textTransform: 'uppercase',
              color: subtextColor,
              textAlign: align,
              maxWidth: '100%',
              transform: `translate3d(${subtextShift}px, 0, 0)`,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                width: Math.max(12, Math.round(fontSize * 0.22)),
                height: 2,
                background: isBurst ? cyanColor : magentaColor,
                flexShrink: 0,
              }}
            />
            <span>{subtext}</span>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}
