/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-driven lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#f59e0b';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`;
}

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
}

/** Find contiguous word indices that match the optional emphasized phrase. */
export function findEmphasisIndices(words: string[], emphasis: string): Set<number> {
  const target = emphasis.trim().split(/\s+/).map(normalizeWord).filter(Boolean);
  const result = new Set<number>();
  if (target.length === 0 || words.length < target.length) return result;
  const normalized = words.map(normalizeWord);
  for (let i = 0; i <= normalized.length - target.length; i++) {
    let matched = true;
    for (let j = 0; j < target.length; j++) {
      if (normalized[i + j] !== target[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      for (let j = 0; j < target.length; j++) result.add(i + j);
    }
  }
  return result;
}

/** Deterministic equalizer bar heights (0.18..1) derived solely from `frame` and bar index. */
export function equalizerLevels(frame: number, count: number): number[] {
  const n = Math.max(1, Math.min(24, Math.round(count)));
  const levels: number[] = [];
  for (let i = 0; i < n; i++) {
    const waveA = Math.sin(frame * 0.21 + i * 0.85);
    const waveB = Math.cos(frame * 0.13 - i * 1.4);
    const waveC = Math.sin(frame * 0.07 + i * 0.42);
    const envelope = 0.65 + 0.35 * Math.sin((i / Math.max(1, n - 1)) * Math.PI);
    const raw = (0.5 + 0.26 * waveA + 0.16 * waveB + 0.08 * waveC) * envelope;
    levels.push(Math.min(1, Math.max(0.18, raw)));
  }
  return levels;
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Q';
  if (parts.length === 1) return (parts[0] ?? 'Q').slice(0, 2).toUpperCase();
  return `${(parts[0]?.[0] ?? '').toUpperCase()}${(parts[parts.length - 1]?.[0] ?? '').toUpperCase()}`;
}

export function QuoteReel({ frame, fps, width, height, props }: MotionComponentProps) {
  const isPortrait = height > width;
  const unit = isPortrait ? width / 1080 : Math.min(width / 1920, height / 1080);

  const quote = str(
    props.quote,
    'Great motion design feels effortless because every single frame serves the story.',
  );
  const emphasis = str(props.emphasis, 'every single frame');
  const author = str(props.author, 'Alex Rivera');
  const role = str(props.role, 'Creative Director · Episode 42');
  const tag = str(props.tag, 'CLIP OF THE WEEK');
  const revealMode = str(props.revealMode, 'wordMask') === 'fadeUp' ? 'fadeUp' : 'wordMask';
  const wordsPerSecond = Math.max(1, num(props.wordsPerSecond, 4));
  const showEqualizer = props.showEqualizer !== false;
  const equalizerBars = Math.max(5, Math.min(24, Math.round(num(props.equalizerBars, 12))));

  const fontFamily = str(props.fontFamily, 'Plus Jakarta Sans');
  const bodyFont = useBundledFont(fontFamily, 500);
  const headingFont = useBundledFont(fontFamily, 700);

  const bgColor = str(props.bgColor, '#0c0f14');
  const surfaceColor = str(props.surfaceColor, '#141923');
  const textColor = str(props.textColor, '#f8fafc');
  const mutedColor = str(props.mutedColor, '#94a3b8');
  const accentColor = str(props.accentColor, '#f59e0b');
  const showBackground = props.showBackground !== false;

  const safeFps = Math.max(1, fps);
  const words = quote.trim().split(/\s+/).filter(Boolean);
  const emphasisSet = findEmphasisIndices(words, emphasis);
  const framesPerWord = safeFps / wordsPerSecond;

  const cardEnter = easeOutCubic(frame / 16);
  const railHeight = easeOutCubic((frame - 2) / 26) * 100;
  const footerEnter = easeOutCubic((frame - 10) / 16);
  const levels = equalizerLevels(frame, equalizerBars);

  const cardWidth = (isPortrait ? 920 : 1480) * unit;
  const cardPadX = (isPortrait ? 72 : 96) * unit;
  const cardPadY = (isPortrait ? 92 : 84) * unit;
  const quoteSize = (isPortrait ? (words.length > 20 ? 52 : 64) : words.length > 22 ? 50 : 62) * unit;
  const railWidth = Math.max(6, 9 * unit);

  return (
    <AbsoluteFill
      data-testid="quote-reel"
      data-layout={isPortrait ? 'portrait' : 'landscape'}
      style={{
        background: showBackground
          ? `radial-gradient(circle at 18% 22%, ${hexAlpha(accentColor, 0.19)} 0%, ${bgColor} 58%), radial-gradient(circle at 85% 82%, ${hexAlpha(accentColor, 0.1)} 0%, transparent 45%)`
          : 'transparent',
        color: textColor,
        fontFamily: bodyFont,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: `${(isPortrait ? 120 : 72) * unit}px ${(isPortrait ? 64 : 112) * unit}px`,
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: cardWidth,
          borderRadius: 32 * unit,
          background: `linear-gradient(155deg, ${hexAlpha('#ffffff', 0.05)} 0%, ${surfaceColor} 45%, ${hexAlpha(surfaceColor, 0.96)} 100%)`,
          border: `1px solid ${hexAlpha('#ffffff', 0.1)}`,
          boxShadow: `0 ${(32 * unit).toFixed(1)}px ${(84 * unit).toFixed(1)}px rgba(0, 0, 0, 0.55), inset 0 1px 0 ${hexAlpha('#ffffff', 0.09)}`,
          padding: `${cardPadY}px ${cardPadX}px ${cardPadY * 0.85}px ${cardPadX + 26 * unit}px`,
          display: 'flex',
          flexDirection: 'column',
          gap: (isPortrait ? 52 : 44) * unit,
          opacity: cardEnter,
          transform: `translateY(${((1 - cardEnter) * 26 * unit).toFixed(2)}px)`,
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {/* Animated vertical accent highlight rail */}
        <div
          data-testid="quote-accent-bar"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: railWidth,
            height: `${railHeight.toFixed(2)}%`,
            background: `linear-gradient(180deg, ${accentColor} 0%, ${hexAlpha(accentColor, 0.55)} 100%)`,
            boxShadow: `0 0 ${24 * unit}px ${hexAlpha(accentColor, 0.5)}`,
          }}
        />

        {/* Decorative oversized opening quote mark */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: (isPortrait ? 36 : 64) * unit,
            top: (isPortrait ? 12 : -18) * unit,
            fontFamily: 'Georgia, serif',
            fontSize: (isPortrait ? 260 : 300) * unit,
            lineHeight: 1,
            color: hexAlpha(accentColor, 0.12),
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          “
        </div>

        {/* Eyebrow tag */}
        {tag && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12 * unit,
              alignSelf: 'flex-start',
              padding: `${8 * unit}px ${18 * unit}px`,
              borderRadius: 999,
              background: hexAlpha(accentColor, 0.14),
              border: `1px solid ${hexAlpha(accentColor, 0.35)}`,
              fontFamily: headingFont,
              fontSize: (isPortrait ? 18 : 17) * unit,
              fontWeight: 700,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: accentColor,
            }}
          >
            <span
              style={{
                width: 9 * unit,
                height: 9 * unit,
                borderRadius: '50%',
                background: accentColor,
              }}
            />
            {tag}
          </div>
        )}

        {/* Word-by-word masked reveal quote */}
        <div
          data-testid="quote-text"
          style={{
            position: 'relative',
            display: 'flex',
            flexWrap: 'wrap',
            columnGap: '0.26em',
            rowGap: '0.12em',
            fontFamily: headingFont,
            fontSize: quoteSize,
            fontWeight: 700,
            lineHeight: 1.24,
            letterSpacing: '-0.025em',
            color: textColor,
            zIndex: 1,
          }}
        >
          {words.map((word, idx) => {
            const wordStart = 6 + idx * framesPerWord;
            const rawT = clamp01((frame - wordStart) / 10);
            const p = easeOutCubic(rawT);
            const isEmph = emphasisSet.has(idx);
            const underlineProgress = isEmph ? easeOutCubic((frame - (wordStart + 3)) / 10) : 0;

            if (revealMode === 'fadeUp') {
              return (
                <span
                  key={`${idx}-${word}`}
                  data-testid="quote-word"
                  data-emphasized={isEmph ? 'true' : 'false'}
                  style={{
                    position: 'relative',
                    display: 'inline-block',
                    color: isEmph ? accentColor : textColor,
                    opacity: p,
                    transform: `translateY(${((1 - p) * 20 * unit).toFixed(2)}px)`,
                  }}
                >
                  {word}
                  {isEmph && (
                    <span
                      style={{
                        position: 'absolute',
                        left: 0,
                        bottom: '0.02em',
                        height: Math.max(3, 5 * unit),
                        width: `${(underlineProgress * 100).toFixed(2)}%`,
                        borderRadius: 999,
                        background: accentColor,
                        opacity: 0.75,
                      }}
                    />
                  )}
                </span>
              );
            }

            return (
              <span
                key={`${idx}-${word}`}
                style={{
                  display: 'inline-block',
                  overflow: 'hidden',
                  verticalAlign: 'top',
                  paddingBottom: '0.08em',
                  marginBottom: '-0.08em',
                }}
              >
                <span
                  data-testid="quote-word"
                  data-emphasized={isEmph ? 'true' : 'false'}
                  style={{
                    position: 'relative',
                    display: 'inline-block',
                    color: isEmph ? accentColor : textColor,
                    transform: `translateY(${((1 - p) * 115).toFixed(2)}%)`,
                    opacity: rawT > 0 ? 1 : 0,
                  }}
                >
                  {word}
                  {isEmph && (
                    <span
                      style={{
                        position: 'absolute',
                        left: 0,
                        bottom: 0,
                        height: Math.max(3, 5 * unit),
                        width: `${(underlineProgress * 100).toFixed(2)}%`,
                        borderRadius: 999,
                        background: accentColor,
                        opacity: 0.75,
                      }}
                    />
                  )}
                </span>
              </span>
            );
          })}
        </div>

        {/* Hairline separator */}
        <div
          style={{
            width: '100%',
            height: 1,
            background: hexAlpha('#ffffff', 0.1),
            opacity: footerEnter,
          }}
        />

        {/* Attribution footer with deterministic equalizer */}
        <div
          style={{
            display: 'flex',
            flexDirection: isPortrait ? 'column' : 'row',
            alignItems: isPortrait ? 'flex-start' : 'center',
            justifyContent: 'space-between',
            gap: 24 * unit,
            opacity: footerEnter,
            transform: `translateY(${((1 - footerEnter) * 16 * unit).toFixed(2)}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 * unit }}>
            <div
              style={{
                width: (isPortrait ? 72 : 68) * unit,
                height: (isPortrait ? 72 : 68) * unit,
                borderRadius: '50%',
                background: hexAlpha(accentColor, 0.2),
                border: `2px solid ${hexAlpha(accentColor, 0.65)}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: headingFont,
                fontSize: (isPortrait ? 28 : 26) * unit,
                fontWeight: 700,
                color: accentColor,
                flex: 'none',
              }}
            >
              {initialsFrom(author)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 * unit }}>
              <div
                data-testid="quote-author"
                style={{
                  fontFamily: headingFont,
                  fontSize: (isPortrait ? 30 : 28) * unit,
                  fontWeight: 700,
                  color: textColor,
                  lineHeight: 1.2,
                }}
              >
                {author}
              </div>
              {role && (
                <div
                  style={{
                    fontSize: (isPortrait ? 22 : 21) * unit,
                    fontWeight: 500,
                    color: mutedColor,
                    lineHeight: 1.25,
                  }}
                >
                  {role}
                </div>
              )}
            </div>
          </div>

          {showEqualizer && (
            <div
              data-testid="quote-equalizer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: (isPortrait ? 8 : 7) * unit,
                height: (isPortrait ? 52 : 48) * unit,
              }}
            >
              {levels.map((lv, idx) => (
                <div
                  key={idx}
                  data-testid="eq-bar"
                  style={{
                    width: Math.max(4, (isPortrait ? 7 : 6) * unit),
                    height: `${(lv * 100).toFixed(2)}%`,
                    borderRadius: 999,
                    background: `linear-gradient(180deg, ${accentColor} 0%, ${hexAlpha(accentColor, 0.45)} 100%)`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
}
