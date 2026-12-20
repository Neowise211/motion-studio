import { interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fontWeightFor = (family: string, weight: number) =>
  family === 'Lato' ? (weight >= 600 ? 700 : 400) : weight;

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#f97316';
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

export function ChapterCard({ width, height, frame, duration, props }: MotionComponentProps) {
  const safeW = Math.max(1, n(width, 1920));
  const safeH = Math.max(1, n(height, 1080));
  const safeDuration = Math.max(1, n(duration, 120));
  const safeFrame = n(frame, 0);
  const isPortrait = safeH > safeW;
  const scale = isPortrait ? safeW / 1080 : Math.min(safeW / 1920, safeH / 1080);

  const chapterNumber = s(props.chapterNumber, '01');
  const eyebrow = s(props.eyebrow, 'CHAPTER');
  const title = s(props.title, 'Building with Intent');
  const subtitle = s(props.subtitle, 'How thoughtful pacing and structure turn ideas into stories.');
  const align = s(props.align, 'left') === 'center' ? 'center' : 'left';
  const background = s(props.background, '#0b0d14');
  const textColor = s(props.textColor, '#f8fafc');
  const mutedColor = s(props.mutedColor, '#94a3b8');
  const accentColor = s(props.accentColor, '#f97316');
  const numeralOpacity = clamp(n(props.numeralOpacity, 0.09), 0, 0.4);
  const titleSize = n(props.titleSize, 92) * scale * (isPortrait ? 0.96 : 1);
  const subtitleSize = n(props.subtitleSize, 30) * scale * (isPortrait ? 1.04 : 1);
  const ruleWidth = n(props.ruleWidth, 140) * scale;
  const fontFamily = s(props.fontFamily, 'Plus Jakarta Sans');
  const enterStart = n(props.enterStart, 0);
  const enterFrames = Math.max(6, n(props.enterFrames, 28));
  const exitFrames = Math.max(0, Math.min(n(props.exitFrames, 14), safeDuration - 1));

  const titleStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 800));
  const bodyStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 500));

  const seg = (delayRatio: number, spanRatio: number) => {
    const start = enterStart + enterFrames * delayRatio;
    const end = start + Math.max(1, enterFrames * spanRatio);
    return interpolate(safeFrame, [start, end], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: EASE_OUT,
    });
  };

  const numeralIn = seg(0, 1.05);
  const ruleIn = seg(0.06, 0.68);
  const eyebrowIn = seg(0.14, 0.56);
  const titleIn = seg(0.22, 0.72);
  const subtitleIn = seg(0.42, 0.66);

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

  const progressLine = clamp(safeFrame / Math.max(1, safeDuration - 1), 0, 1);
  const outerOpacity = 1 - exitT;
  const contentShift = exitT * -18 * scale;

  const padX = isPortrait ? safeW * 0.09 : safeW * 0.095;
  const maxTextW = align === 'center' ? safeW * 0.8 : isPortrait ? safeW * 0.82 : safeW * 0.68;
  const numeralSize = isPortrait ? safeW * 0.64 : Math.min(safeH * 0.68, safeW * 0.36);

  const glowX = align === 'center' ? '50%' : '82%';
  const glowY = isPortrait ? '30%' : '52%';

  return (
    <div
      data-template="chapterCard"
      data-align={align}
      style={{
        position: 'relative',
        width: safeW,
        height: safeH,
        overflow: 'hidden',
        boxSizing: 'border-box',
        backgroundColor: background,
        opacity: outerOpacity,
        fontFamily: bodyStack,
      }}
    >
      {/* Subtle studio ambient radial glow */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at ${glowX} ${glowY}, ${hexAlpha(accentColor, 0.16 * numeralIn)} 0%, ${hexAlpha(accentColor, 0.04 * numeralIn)} 34%, transparent 68%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Subtle top-left atmospheric vignette */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background: `linear-gradient(135deg, ${hexAlpha(textColor, 0.03)} 0%, transparent 45%, rgba(0,0,0,0.28) 100%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Oversized faint background chapter numeral */}
      {chapterNumber && (
        <div
          aria-hidden="true"
          data-testid="chapter-numeral"
          style={{
            position: 'absolute',
            ...(isPortrait || align === 'center'
              ? {
                  left: '50%',
                  top: isPortrait ? '22%' : '48%',
                  transform: `translate(-50%, calc(-50% + ${(1 - numeralIn) * 44 * scale + contentShift * 0.4}px)) scale(${0.94 + 0.06 * numeralIn})`,
                }
              : {
                  right: padX * 0.55,
                  top: '50%',
                  transform: `translate(${(1 - numeralIn) * 48 * scale}px, calc(-50% + ${contentShift * 0.4}px)) scale(${0.95 + 0.05 * numeralIn})`,
                }),
            fontFamily: titleStack,
            fontWeight: fontWeightFor(fontFamily, 800),
            fontSize: numeralSize,
            lineHeight: 0.86,
            letterSpacing: '-0.06em',
            fontVariantNumeric: 'tabular-nums',
            color: textColor,
            opacity: numeralOpacity * numeralIn,
            userSelect: 'none',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {chapterNumber}
        </div>
      )}

      {/* Main editorial stack */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          paddingInline: padX,
          paddingBlock: isPortrait ? safeH * 0.12 : safeH * 0.1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: align === 'center' ? 'center' : 'flex-start',
          textAlign: align,
          transform: `translateY(${contentShift}px)`,
        }}
      >
        {/* Crisp animated accent rule wipe */}
        <div
          data-testid="chapter-rule"
          style={{
            position: 'relative',
            width: ruleWidth,
            height: Math.max(3, 5 * scale),
            borderRadius: 999,
            backgroundColor: hexAlpha(accentColor, 0.18),
            marginBottom: 28 * scale,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 999,
              background: `linear-gradient(90deg, ${accentColor}, ${hexAlpha(textColor, 0.92)})`,
              transform: `scaleX(${ruleIn})`,
              transformOrigin: align === 'center' ? 'center' : 'left',
              boxShadow: `0 0 ${16 * scale}px ${hexAlpha(accentColor, 0.5)}`,
            }}
          />
        </div>

        {/* Eyebrow masked reveal */}
        {eyebrow && (
          <div
            style={{
              overflow: 'hidden',
              marginBottom: 18 * scale,
              clipPath: `inset(0% 0% ${((1 - eyebrowIn) * 100).toFixed(2)}% 0%)`,
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10 * scale,
                fontSize: Math.max(11, 20 * scale),
                fontWeight: fontWeightFor(fontFamily, 700),
                letterSpacing: '0.24em',
                textTransform: 'uppercase',
                color: accentColor,
                transform: `translateY(${(1 - eyebrowIn) * 110}%)`,
                opacity: eyebrowIn,
              }}
            >
              <span>{eyebrow}</span>
              {chapterNumber && (
                <span style={{ color: mutedColor, fontVariantNumeric: 'tabular-nums' }}>{chapterNumber}</span>
              )}
            </div>
          </div>
        )}

        {/* Title masked clip-path slide-up */}
        <div
          data-testid="chapter-title-mask"
          style={{
            maxWidth: maxTextW,
            clipPath: `inset(0% 0% ${((1 - titleIn) * 100).toFixed(2)}% 0%)`,
            paddingBottom: 6 * scale,
          }}
        >
          <h1
            style={{
              margin: 0,
              fontFamily: titleStack,
              fontWeight: fontWeightFor(fontFamily, 800),
              fontSize: titleSize,
              lineHeight: 1.03,
              letterSpacing: '-0.035em',
              color: textColor,
              whiteSpace: 'pre-wrap',
              textWrap: 'balance',
              transform: `translateY(${(1 - titleIn) * 46 * scale}px)`,
              opacity: titleIn,
            }}
          >
            {title}
          </h1>
        </div>

        {/* Subtitle masked clip-path slide-up */}
        {subtitle && (
          <div
            data-testid="chapter-subtitle-mask"
            style={{
              maxWidth:
                align === 'center' ? Math.min(maxTextW, 920 * scale) : Math.min(maxTextW, 860 * scale),
              marginTop: 26 * scale,
              clipPath: `inset(0% 0% ${((1 - subtitleIn) * 100).toFixed(2)}% 0%)`,
              paddingBottom: 4 * scale,
            }}
          >
            <p
              style={{
                margin: 0,
                fontFamily: bodyStack,
                fontWeight: fontWeightFor(fontFamily, 500),
                fontSize: subtitleSize,
                lineHeight: 1.44,
                letterSpacing: '-0.01em',
                color: mutedColor,
                whiteSpace: 'pre-wrap',
                textWrap: 'pretty',
                transform: `translateY(${(1 - subtitleIn) * 32 * scale}px)`,
                opacity: subtitleIn,
              }}
            >
              {subtitle}
            </p>
          </div>
        )}
      </div>

      {/* Subtle bottom hairline progress track */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: padX,
          right: padX,
          bottom: isPortrait ? safeH * 0.06 : safeH * 0.065,
          height: Math.max(1, 2 * scale),
          backgroundColor: hexAlpha(textColor, 0.09),
          borderRadius: 999,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            backgroundColor: accentColor,
            opacity: 0.72,
            transform: `scaleX(${progressLine})`,
            transformOrigin: 'left',
          }}
        />
      </div>
    </div>
  );
}
