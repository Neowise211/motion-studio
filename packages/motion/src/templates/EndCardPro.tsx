import { interpolate, spring } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fontWeightFor = (family: string, weight: number) =>
  family === 'Lato' ? (weight >= 600 ? 700 : 400) : weight;

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

const EASE_OUT = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 4;
const EASE_IN = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * c;
};
const EASE_IN_OUT = (t: number) => {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
};

export function EndCardPro({ width, height, frame, fps, duration, props }: MotionComponentProps) {
  const safeW = Math.max(1, n(width, 1920));
  const safeH = Math.max(1, n(height, 1080));
  const safeFps = Math.max(1, n(fps, 30));
  const safeDuration = Math.max(1, n(duration, 150));
  const safeFrame = n(frame, 0);
  const isPortrait = safeH > safeW;
  const scale = isPortrait ? safeW / 1080 : Math.min(safeW / 1920, safeH / 1080);

  const monogram = s(props.monogram, 'MS').slice(0, 4);
  const headline = s(props.headline, 'Ready to ship faster?');
  const tagline = s(props.tagline, 'Turn raw ideas into frame-accurate stories in minutes.');
  const ctaText = s(props.ctaText, 'Start Building');
  const ctaUrl = s(props.ctaUrl, 'example.com/start');
  const background = s(props.background, '#090d16');
  const textColor = s(props.textColor, '#f8fafc');
  const mutedColor = s(props.mutedColor, '#94a3b8');
  const accentColor = s(props.accentColor, '#38bdf8');
  const accentColor2 = s(props.accentColor2, '#818cf8');
  const headlineSize = n(props.headlineSize, 96) * scale * (isPortrait ? 0.94 : 1);
  const taglineSize = n(props.taglineSize, 30) * scale * (isPortrait ? 1.05 : 1);
  const fontFamily = s(props.fontFamily, 'Plus Jakarta Sans');
  const showGrid = props.showGrid !== false;
  const enterStart = n(props.enterStart, 0);
  const sheenStart = n(props.sheenStart, 32);
  const exitFrames = Math.max(0, Math.min(n(props.exitFrames, 0), safeDuration - 1));

  const titleStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 800));
  const bodyStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 500));

  const emblemIn =
    safeFrame < enterStart
      ? 0
      : spring({
          frame: safeFrame - enterStart,
          fps: safeFps,
          config: { damping: 14, stiffness: 150, mass: 0.85 },
        });
  const headlineIn = interpolate(safeFrame, [enterStart + 6, enterStart + 28], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const taglineIn = interpolate(safeFrame, [enterStart + 14, enterStart + 34], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const ctaIn =
    safeFrame < enterStart + 18
      ? 0
      : spring({
          frame: safeFrame - (enterStart + 18),
          fps: safeFps,
          config: { damping: 14, stiffness: 165, mass: 0.8 },
        });
  const urlIn = interpolate(safeFrame, [enterStart + 28, enterStart + 44], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  const exitT =
    exitFrames > 0
      ? interpolate(
          safeFrame,
          [safeDuration - exitFrames, Math.max(safeDuration - 1, safeDuration - exitFrames + 1)],
          [0, 1],
          {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: EASE_IN,
          },
        )
      : 0;

  // Frame-driven rotating conic ring accent & ambient drift
  const ringAngle = (safeFrame * 1.4) % 360;
  const orbDriftX = Math.sin(safeFrame * 0.03) * 38 * scale;
  const orbDriftY = Math.cos(safeFrame * 0.025) * 28 * scale;

  // Specular sheen sweep repeating cleanly every 75 frames after sheenStart
  const sheenPeriod = 75;
  const sheenActive = safeFrame >= sheenStart;
  const sheenCycle = sheenActive ? (safeFrame - sheenStart) % sheenPeriod : -1;
  const sheenT =
    sheenActive && sheenCycle >= 0 && sheenCycle <= 32
      ? interpolate(sheenCycle, [0, 32], [-1, 2], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: EASE_IN_OUT,
        })
      : -1;
  const sheenGlowPulse = 0.78 + 0.22 * Math.sin(safeFrame * 0.09);
  const arrowNudge =
    sheenActive && sheenCycle >= 8 && sheenCycle <= 26
      ? Math.sin(((sheenCycle - 8) / 18) * Math.PI) * 5 * scale
      : 0;

  const badgeSize = (isPortrait ? 132 : 112) * scale;
  const gridStep = 72 * scale;
  const padX = isPortrait ? safeW * 0.08 : safeW * 0.09;

  return (
    <div
      data-template="endCardPro"
      data-orientation={isPortrait ? 'portrait' : 'landscape'}
      style={{
        position: 'relative',
        width: safeW,
        height: safeH,
        overflow: 'hidden',
        boxSizing: 'border-box',
        backgroundColor: background,
        opacity: 1 - exitT,
        fontFamily: bodyStack,
      }}
    >
      {/* Subtle geometric studio grid */}
      {showGrid && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage: `linear-gradient(${hexAlpha(textColor, 0.055)} 1px, transparent 1px), linear-gradient(90deg, ${hexAlpha(textColor, 0.055)} 1px, transparent 1px)`,
            backgroundSize: `${gridStep}px ${gridStep}px`,
            maskImage: 'radial-gradient(ellipse at 50% 50%, black 18%, transparent 72%)',
            WebkitMaskImage: 'radial-gradient(ellipse at 50% 50%, black 18%, transparent 72%)',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Animated ambient gradient orbs */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '26%',
          top: '30%',
          width: (isPortrait ? 700 : 820) * scale,
          height: (isPortrait ? 700 : 820) * scale,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${hexAlpha(accentColor, 0.24)} 0%, transparent 65%)`,
          transform: `translate(calc(-50% + ${orbDriftX}px), calc(-50% + ${orbDriftY}px))`,
          pointerEvents: 'none',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '74%',
          top: '72%',
          width: (isPortrait ? 660 : 760) * scale,
          height: (isPortrait ? 660 : 760) * scale,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${hexAlpha(accentColor2, 0.24)} 0%, transparent 65%)`,
          transform: `translate(calc(-50% - ${orbDriftX}px), calc(-50% - ${orbDriftY}px))`,
          pointerEvents: 'none',
        }}
      />

      {/* Centered closing stack */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          paddingInline: padX,
          paddingBlock: isPortrait ? safeH * 0.1 : safeH * 0.08,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          transform: `translateY(${exitT * -16 * scale}px)`,
        }}
      >
        {/* Animated monogram / emblem badge */}
        <div
          data-testid="endcard-badge"
          style={{
            position: 'relative',
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize * 0.28,
            padding: Math.max(2, 3 * scale),
            boxSizing: 'border-box',
            background: `conic-gradient(from ${ringAngle.toFixed(1)}deg, ${accentColor}, ${accentColor2}, ${hexAlpha(textColor, 0.5)}, ${accentColor})`,
            boxShadow: `0 ${14 * scale}px ${44 * scale}px ${hexAlpha(accentColor, 0.32)}, 0 0 ${28 * scale}px ${hexAlpha(accentColor2, 0.22)}`,
            transform: `scale(${0.6 + 0.4 * emblemIn}) rotate(${(1 - emblemIn) * -14}deg)`,
            opacity: clamp(emblemIn, 0, 1),
            marginBottom: (isPortrait ? 44 : 36) * scale,
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: badgeSize * 0.26,
              background: `linear-gradient(145deg, ${hexAlpha(background, 0.94)} 0%, ${hexAlpha(accentColor2, 0.16)} 100%)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: textColor,
              fontFamily: titleStack,
              fontWeight: fontWeightFor(fontFamily, 800),
              fontSize: badgeSize * (monogram.length > 2 ? 0.3 : 0.38),
              letterSpacing: '-0.04em',
            }}
          >
            {monogram}
          </div>
        </div>

        {/* Bold headline masked slide-up */}
        <div
          style={{
            maxWidth: isPortrait ? safeW * 0.88 : safeW * 0.82,
            clipPath: `inset(0% 0% ${((1 - headlineIn) * 100).toFixed(2)}% 0%)`,
            paddingBottom: 8 * scale,
          }}
        >
          <h1
            style={{
              margin: 0,
              fontFamily: titleStack,
              fontWeight: fontWeightFor(fontFamily, 800),
              fontSize: headlineSize,
              lineHeight: 1.03,
              letterSpacing: '-0.04em',
              color: textColor,
              whiteSpace: 'pre-wrap',
              textWrap: 'balance',
              transform: `translateY(${(1 - headlineIn) * 42 * scale}px)`,
              opacity: headlineIn,
            }}
          >
            {headline}
          </h1>
        </div>

        {/* Tagline */}
        {tagline && (
          <p
            style={{
              margin: `${24 * scale}px 0 0`,
              maxWidth: isPortrait ? safeW * 0.8 : Math.min(safeW * 0.65, 860 * scale),
              fontFamily: bodyStack,
              fontWeight: fontWeightFor(fontFamily, 500),
              fontSize: taglineSize,
              lineHeight: 1.42,
              letterSpacing: '-0.01em',
              color: mutedColor,
              whiteSpace: 'pre-wrap',
              textWrap: 'pretty',
              opacity: taglineIn,
              transform: `translateY(${(1 - taglineIn) * 20 * scale}px)`,
            }}
          >
            {tagline}
          </p>
        )}

        {/* Glowing animated CTA pill with specular sheen sweep */}
        {ctaText && (
          <div
            data-testid="endcard-cta"
            style={{
              position: 'relative',
              marginTop: (isPortrait ? 52 : 44) * scale,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 14 * scale,
              padding: `${(isPortrait ? 22 : 20) * scale}px ${(isPortrait ? 48 : 44) * scale}px`,
              borderRadius: 999,
              background: `linear-gradient(135deg, ${accentColor} 0%, ${accentColor2} 100%)`,
              color: '#ffffff',
              fontFamily: titleStack,
              fontWeight: fontWeightFor(fontFamily, 700),
              fontSize: (isPortrait ? 32 : 28) * scale,
              letterSpacing: '-0.015em',
              boxShadow: `0 ${14 * scale}px ${42 * scale}px ${hexAlpha(accentColor, 0.36 * sheenGlowPulse)}, 0 0 ${32 * scale}px ${hexAlpha(accentColor2, 0.3 * sheenGlowPulse)}, inset 0 1px 0 rgba(255,255,255,0.42)`,
              transform: `scale(${0.78 + 0.22 * ctaIn})`,
              opacity: clamp(ctaIn, 0, 1),
              overflow: 'hidden',
            }}
          >
            {/* Specular sheen sweep band */}
            <div
              aria-hidden="true"
              data-testid="endcard-sheen"
              data-sheen-progress={sheenT.toFixed(3)}
              style={{
                position: 'absolute',
                top: '-30%',
                bottom: '-30%',
                left: 0,
                width: '36%',
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.48) 50%, transparent 100%)',
                transform: `translateX(${(sheenT * 280).toFixed(1)}%) skewX(-22deg)`,
                opacity: sheenT >= -0.9 && sheenT <= 1.9 ? 1 : 0,
                pointerEvents: 'none',
              }}
            />
            <span style={{ position: 'relative', zIndex: 1 }}>{ctaText}</span>
            <svg
              aria-hidden="true"
              width={24 * scale}
              height={24 * scale}
              viewBox="0 0 24 24"
              fill="none"
              style={{
                position: 'relative',
                zIndex: 1,
                transform: `translateX(${arrowNudge}px)`,
              }}
            >
              <path
                d="M5 12h14m-6-6l6 6-6 6"
                stroke="#ffffff"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        {/* Display URL label */}
        {ctaUrl && (
          <div
            data-testid="endcard-url"
            style={{
              marginTop: 24 * scale,
              fontFamily: bodyStack,
              fontWeight: fontWeightFor(fontFamily, 500),
              fontSize: (isPortrait ? 24 : 21) * scale,
              letterSpacing: '0.06em',
              color: mutedColor,
              opacity: urlIn,
              transform: `translateY(${(1 - urlIn) * 12 * scale}px)`,
            }}
          >
            {ctaUrl}
          </div>
        )}
      </div>
    </div>
  );
}
