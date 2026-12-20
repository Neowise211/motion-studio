import { useId } from 'react';
import { interpolate, spring } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fontWeightFor = (family: string, weight: number) =>
  family === 'Lato' ? (weight >= 600 ? 700 : 400) : weight;

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6366f1';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function deriveInitials(name: string, override: string): string {
  const clean = override.trim();
  if (clean) return clean.slice(0, 3).toUpperCase();
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MS';
  if (parts.length === 1) return (parts[0] as string).slice(0, 2).toUpperCase();
  return `${(parts[0] as string)[0] ?? ''}${(parts[parts.length - 1] as string)[0] ?? ''}`.toUpperCase();
}

const STAR_PATH =
  'M12 2.2l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.1l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.2z';
const EASE_OUT = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 4;
const EASE_IN = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * c;
};

export function TestimonialCard({ width, height, frame, fps, duration, props }: MotionComponentProps) {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const safeW = Math.max(1, n(width, 1920));
  const safeH = Math.max(1, n(height, 1080));
  const safeFps = Math.max(1, n(fps, 30));
  const safeDuration = Math.max(1, n(duration, 150));
  const safeFrame = n(frame, 0);
  const isPortrait = safeH > safeW;
  const scale = isPortrait ? safeW / 1080 : Math.min(safeW / 1920, safeH / 1080);

  const quote = s(
    props.quote,
    'This workflow cut our weekly edit time in half while making every launch reel look studio-made.',
  );
  const authorName = s(props.authorName, 'Morgan Patel');
  const authorRole = s(props.authorRole, 'Creative Director, Demo Studio');
  const initials = deriveInitials(authorName, s(props.initials, ''));
  const rating = clamp(n(props.rating, 5), 0, 5);
  const showBackdrop = props.showBackdrop !== false;
  const background = s(props.background, '#0b1020');
  const cardColor = s(props.cardColor, '#151c2f');
  const textColor = s(props.textColor, '#f8fafc');
  const mutedColor = s(props.mutedColor, '#94a3b8');
  const accentColor = s(props.accentColor, '#6366f1');
  const starColor = s(props.starColor, '#f59e0b');
  const quoteSize = n(props.quoteSize, 38) * scale * (isPortrait ? 1.02 : 1);
  const radius = n(props.radius, 32) * scale;
  const fontFamily = s(props.fontFamily, 'Plus Jakarta Sans');
  const enterStart = n(props.enterStart, 0);
  const exitFrames = Math.max(0, Math.min(n(props.exitFrames, 12), safeDuration - 1));

  const boldStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 700));
  const bodyStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 500));

  // Spring pop entrance
  const cardSpring = spring({
    frame: Math.max(0, safeFrame - enterStart),
    fps: safeFps,
    config: { damping: 14, stiffness: 140, mass: 0.9 },
  });
  const cardEnter = safeFrame < enterStart ? 0 : cardSpring;

  const quoteIn = interpolate(safeFrame, [enterStart + 8, enterStart + 26], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const authorIn = interpolate(safeFrame, [enterStart + 18, enterStart + 34], [0, 1], {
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

  const floatY = Math.sin(safeFrame * 0.045) * 4 * scale;
  const cardScale = (0.88 + cardEnter * 0.12) * (1 - exitT * 0.06);
  const cardOpacity = clamp(
    interpolate(safeFrame, [enterStart, enterStart + 10], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }) *
      (1 - exitT),
    0,
    1,
  );
  const cardTranslateY = (1 - cardEnter) * 32 * scale + floatY + exitT * 18 * scale;

  const cardWidth = isPortrait ? safeW * 0.86 : Math.min(safeW * 0.72, 1140 * scale);
  const cardPadX = isPortrait ? 52 * scale : 68 * scale;
  const cardPadY = isPortrait ? 58 * scale : 56 * scale;
  const starSize = 32 * scale;
  const avatarSize = 68 * scale;

  return (
    <div
      data-template="testimonialCard"
      data-rating={rating.toFixed(1)}
      style={{
        position: 'relative',
        width: safeW,
        height: safeH,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: showBackdrop ? background : 'transparent',
        fontFamily: bodyStack,
      }}
    >
      {/* Optional ambient studio backdrop */}
      {showBackdrop && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(ellipse at 25% 20%, ${hexAlpha(accentColor, 0.24)} 0%, transparent 56%), radial-gradient(ellipse at 82% 85%, ${hexAlpha(starColor, 0.12)} 0%, transparent 54%)`,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Elevated card */}
      <div
        data-testid="testimonial-card-surface"
        style={{
          position: 'relative',
          width: cardWidth,
          boxSizing: 'border-box',
          borderRadius: radius,
          padding: `${cardPadY}px ${cardPadX}px`,
          background: `linear-gradient(155deg, ${cardColor} 0%, ${hexAlpha(cardColor, 0.94)} 100%)`,
          border: `1px solid ${hexAlpha(textColor, 0.12)}`,
          boxShadow: `0 ${(20 + 20 * cardEnter) * scale}px ${(56 + 38 * cardEnter) * scale}px rgba(0, 0, 0, ${(0.24 + 0.22 * cardEnter).toFixed(3)}), 0 0 ${40 * scale}px ${hexAlpha(accentColor, 0.14 * cardEnter)}, inset 0 1px 0 ${hexAlpha(textColor, 0.12)}`,
          opacity: cardOpacity,
          transform: `translateY(${cardTranslateY}px) scale(${cardScale})`,
          transformOrigin: 'center',
          overflow: 'hidden',
        }}
      >
        {/* Subtle inner corner highlight */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -80 * scale,
            right: -80 * scale,
            width: 280 * scale,
            height: 280 * scale,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${hexAlpha(accentColor, 0.18)} 0%, transparent 70%)`,
            pointerEvents: 'none',
          }}
        />

        {/* Stylized decorative quote mark */}
        <svg
          aria-hidden="true"
          data-testid="testimonial-quote-mark"
          width={120 * scale}
          height={96 * scale}
          viewBox="0 0 120 96"
          fill="none"
          style={{
            position: 'absolute',
            top: 28 * scale,
            right: 40 * scale,
            opacity: 0.22 * cardEnter,
            transform: `scale(${0.86 + 0.14 * cardEnter})`,
            pointerEvents: 'none',
          }}
        >
          <path
            d="M27.4 92C12.2 92 3 81.8 3 66.2 3 41.8 18.8 17.8 43.2 4L50.8 15.8C34.4 25.4 25.8 37.8 24.4 51.2 26.8 50.4 29.6 50 32.6 50 44.6 50 53.2 58.6 53.2 70.8 53.2 83.4 42.2 92 27.4 92ZM91.4 92C76.2 92 67 81.8 67 66.2 67 41.8 82.8 17.8 107.2 4L114.8 15.8C98.4 25.4 89.8 37.8 88.4 51.2 90.8 50.4 93.6 50 96.6 50 108.6 50 117.2 58.6 117.2 70.8 117.2 83.4 106.2 92 91.4 92Z"
            fill={accentColor}
          />
        </svg>

        {/* Animated 5-star rating fill */}
        <div
          role="img"
          aria-label={`Rated ${rating.toFixed(1)} out of 5 stars`}
          data-testid="testimonial-stars"
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 8 * scale,
            marginBottom: 30 * scale,
          }}
        >
          {[0, 1, 2, 3, 4].map((index) => {
            const starDelay = enterStart + 6 + index * 4;
            const starPop =
              safeFrame < starDelay
                ? 0
                : spring({
                    frame: safeFrame - starDelay,
                    fps: safeFps,
                    config: { damping: 12, stiffness: 200, mass: 0.7 },
                  });
            const targetFill = clamp(rating - index, 0, 1);
            const animatedFill = clamp(targetFill * starPop, 0, 1);
            const clipId = `tp-star-${uid}-${index}`;

            return (
              <svg
                key={index}
                aria-hidden="true"
                width={starSize}
                height={starSize}
                viewBox="0 0 24 24"
                data-testid={`testimonial-star-${index}`}
                data-fill={animatedFill.toFixed(3)}
                style={{
                  transform: `scale(${0.72 + 0.28 * clamp(starPop, 0, 1.15)})`,
                  overflow: 'visible',
                }}
              >
                <defs>
                  <clipPath id={clipId}>
                    <rect x={0} y={0} width={24 * animatedFill} height={24} />
                  </clipPath>
                </defs>
                {/* Unfilled track star */}
                <path d={STAR_PATH} fill={hexAlpha(mutedColor, 0.28)} />
                {/* Animated filled portion */}
                <path d={STAR_PATH} fill={starColor} clipPath={`url(#${clipId})`} />
              </svg>
            );
          })}
          {rating > 0 && (
            <span
              style={{
                marginLeft: 10 * scale,
                fontFamily: boldStack,
                fontWeight: fontWeightFor(fontFamily, 700),
                fontSize: 20 * scale,
                color: textColor,
                fontVariantNumeric: 'tabular-nums',
                opacity: quoteIn * 0.9,
              }}
            >
              {rating.toFixed(1)}
            </span>
          )}
        </div>

        {/* Large legible quote copy */}
        <blockquote
          style={{
            position: 'relative',
            margin: 0,
            fontFamily: bodyStack,
            fontWeight: fontWeightFor(fontFamily, 500),
            fontSize: quoteSize,
            lineHeight: 1.38,
            letterSpacing: '-0.02em',
            color: textColor,
            whiteSpace: 'pre-wrap',
            textWrap: 'pretty',
            opacity: quoteIn,
            transform: `translateY(${(1 - quoteIn) * 18 * scale}px)`,
          }}
        >
          “{quote}”
        </blockquote>

        {/* Subtle divider */}
        <div
          aria-hidden="true"
          style={{
            width: '100%',
            height: 1,
            background: `linear-gradient(90deg, ${hexAlpha(textColor, 0.16)} 0%, transparent 100%)`,
            marginBlock: `${36 * scale}px ${28 * scale}px`,
            opacity: authorIn,
          }}
        />

        {/* Author monogram avatar + name + role */}
        <div
          data-testid="testimonial-author"
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 20 * scale,
            opacity: authorIn,
            transform: `translateY(${(1 - authorIn) * 16 * scale}px)`,
          }}
        >
          <div
            data-testid="testimonial-avatar"
            style={{
              width: avatarSize,
              height: avatarSize,
              borderRadius: '50%',
              background: `linear-gradient(135deg, ${accentColor} 0%, ${hexAlpha(starColor, 0.85)} 100%)`,
              boxShadow: `0 ${8 * scale}px ${22 * scale}px ${hexAlpha(accentColor, 0.35)}`,
              border: `2px solid ${hexAlpha(textColor, 0.25)}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              fontFamily: boldStack,
              fontWeight: fontWeightFor(fontFamily, 700),
              fontSize: 24 * scale,
              letterSpacing: '0.02em',
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontFamily: boldStack,
                fontWeight: fontWeightFor(fontFamily, 700),
                fontSize: 26 * scale,
                lineHeight: 1.2,
                letterSpacing: '-0.015em',
                color: textColor,
              }}
            >
              {authorName}
            </div>
            {authorRole && (
              <div
                style={{
                  marginTop: 4 * scale,
                  fontFamily: bodyStack,
                  fontWeight: fontWeightFor(fontFamily, 500),
                  fontSize: 19 * scale,
                  lineHeight: 1.25,
                  color: mutedColor,
                }}
              >
                {authorRole}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
