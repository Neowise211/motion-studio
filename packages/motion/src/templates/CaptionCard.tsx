import type { CSSProperties } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

type CaptionStyle = 'karaoke' | 'pill' | 'editorial' | 'kineticPop';
type CaptionAlign = 'left' | 'center' | 'right';
type CaptionPosition = 'bottom' | 'center' | 'top';

type IndexedWord = {
  text: string;
  index: number;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function asStyle(v: unknown): CaptionStyle {
  if (v === 'pill' || v === 'editorial' || v === 'kineticPop') return v;
  return 'karaoke';
}

function asAlign(v: unknown): CaptionAlign {
  if (v === 'left' || v === 'right') return v;
  return 'center';
}

function asPosition(v: unknown): CaptionPosition {
  if (v === 'top' || v === 'center') return v;
  return 'bottom';
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - (1 - c) ** 3;
}

/** Deterministic damped spring step (0 -> overshoot -> 1) purely from elapsed frames. */
function springStep(localFrames: number, fps: number): number {
  if (localFrames <= 0) return 0;
  const t = localFrames * (30 / Math.max(1, fps));
  return 1 - Math.exp(-0.55 * t) * Math.cos(0.95 * t);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(15, 23, 42, ${alpha})`;
  }
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Split caption text into lines while respecting explicit newlines and `wordsPerLine`. */
function groupLines(text: string, wordsPerLine: number): { lines: IndexedWord[][]; totalWords: number } {
  const limit = Math.max(1, Math.min(12, Math.round(wordsPerLine)));
  const lines: IndexedWord[][] = [];
  let index = 0;

  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    for (let i = 0; i < words.length; i += limit) {
      const chunk = words.slice(i, i + limit).map((word) => ({ text: word, index: index++ }));
      lines.push(chunk);
    }
  }
  return { lines, totalWords: index };
}

function alignmentFlex(align: CaptionAlign): CSSProperties['alignItems'] {
  if (align === 'left') return 'flex-start';
  if (align === 'right') return 'flex-end';
  return 'center';
}

function positionStyle(position: CaptionPosition, isVertical: boolean): CSSProperties {
  const sidePad = isVertical ? '7%' : '6%';
  if (position === 'top') {
    return { justifyContent: 'flex-start', padding: `${isVertical ? '11%' : '7%'} ${sidePad} 0` };
  }
  if (position === 'center') {
    return { justifyContent: 'center', padding: `0 ${sidePad}` };
  }
  return { justifyContent: 'flex-end', padding: `0 ${sidePad} ${isVertical ? '16%' : '8%'}` };
}

export function CaptionCard({ frame, duration, fps, width, height, props }: MotionComponentProps) {
  const text = str(props.text, 'Make every frame count');
  const style = asStyle(props.style);
  const fontSize = Math.max(18, Math.min(160, num(props.fontSize, 64)));
  const textColor = str(props.textColor, '#ffffff');
  const highlightColor = str(props.highlightColor, '#facc15');
  const bgColor = str(props.bgColor, '#0f172a');
  const activeTextColor = str(props.activeTextColor, '#0f172a');
  const maxWidth = Math.max(20, Math.min(100, num(props.maxWidth, 88)));
  const align = asAlign(props.align);
  const position = asPosition(props.position);
  const wordsPerLine = Math.max(1, Math.min(12, Math.round(num(props.wordsPerLine, 5))));

  const fontName = style === 'editorial' ? 'Plus Jakarta Sans' : 'Inter';
  const fontWeight = style === 'kineticPop' ? 800 : style === 'editorial' ? 600 : 700;
  const fontStack = useBundledFont(fontName, fontWeight);

  const { lines, totalWords } = groupLines(text, wordsPerLine);
  const effectiveDuration = Math.max(1, duration);
  const safeFrame = Math.max(0, frame);
  const progress = clamp01(safeFrame / effectiveDuration);
  const activeIndex =
    totalWords > 0 ? Math.min(totalWords - 1, Math.floor(Math.min(0.999999, progress) * totalWords)) : -1;

  const isVertical = height > width;
  const enterProgress = easeOutCubic(safeFrame / Math.min(8, effectiveDuration));
  const wordDuration = totalWords > 0 ? effectiveDuration / totalWords : effectiveDuration;
  const isSingleLine = lines.length <= 1;

  const baseContainerStyle: CSSProperties = {
    maxWidth: `${maxWidth}%`,
    textAlign: align,
    fontFamily: fontStack,
    fontSize,
    fontWeight,
    lineHeight: style === 'editorial' ? 1.3 : 1.24,
    letterSpacing: style === 'kineticPop' ? '-0.02em' : style === 'editorial' ? '0.01em' : '-0.01em',
    overflowWrap: 'anywhere',
  };

  if (totalWords === 0) {
    return (
      <AbsoluteFill
        data-caption-card=""
        data-style={style}
        data-position={position}
        data-active-word="-1"
        style={{
          alignItems: alignmentFlex(align),
          ...positionStyle(position, isVertical),
        }}
      />
    );
  }

  let body: React.ReactNode;

  if (style === 'karaoke') {
    body = (
      <div
        style={{
          ...baseContainerStyle,
          background: hexToRgba(bgColor, 0.78),
          borderRadius: Math.round(fontSize * 0.34),
          padding: `${Math.round(fontSize * 0.24)}px ${Math.round(fontSize * 0.42)}px`,
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.38)',
          opacity: 0.25 + 0.75 * enterProgress,
          transform: `translateY(${(1 - enterProgress) * 14}px)`,
        }}
      >
        {lines.map((line) => (
          <div
            key={`l-${line[0]?.index ?? 0}`}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
              alignItems: 'center',
              columnGap: `${Math.round(fontSize * 0.16)}px`,
              rowGap: `${Math.round(fontSize * 0.1)}px`,
            }}
          >
            {line.map(({ text: word, index }) => {
              const isActive = index === activeIndex;
              const isPast = index < activeIndex;
              const wordLocal = safeFrame - index * wordDuration;
              const pop = isActive ? springStep(wordLocal, fps) : 0;
              const scale = isActive ? 1 + 0.08 * pop : 1;
              return (
                <span
                  key={`w-${index}`}
                  data-word-index={index}
                  data-active={isActive ? 'true' : 'false'}
                  style={{
                    display: 'inline-block',
                    padding: `${Math.round(fontSize * 0.04)}px ${Math.round(fontSize * 0.14)}px`,
                    borderRadius: Math.round(fontSize * 0.2),
                    background: isActive ? highlightColor : 'transparent',
                    color: isActive ? activeTextColor : textColor,
                    opacity: isActive || isPast ? 1 : 0.72,
                    transform: `scale(${scale.toFixed(4)})`,
                    transformOrigin: 'center',
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  } else if (style === 'pill') {
    body = (
      <div
        style={{
          ...baseContainerStyle,
          background: bgColor,
          color: textColor,
          borderRadius: isSingleLine ? 999 : Math.round(fontSize * 0.42),
          padding: `${Math.round(fontSize * 0.26)}px ${Math.round(fontSize * 0.56)}px`,
          border: `1px solid ${hexToRgba('#ffffff', 0.16)}`,
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.42)',
          opacity: enterProgress,
          transform: `translateY(${(1 - enterProgress) * 18}px) scale(${(0.96 + 0.04 * enterProgress).toFixed(4)})`,
        }}
      >
        {lines.map((line) => (
          <div key={`l-${line[0]?.index ?? 0}`}>
            {line.map(({ text: word, index }, idxInLine) => {
              const isActive = index === activeIndex;
              return (
                <span
                  key={`w-${index}`}
                  data-word-index={index}
                  data-active={isActive ? 'true' : 'false'}
                  style={{
                    color: isActive ? highlightColor : textColor,
                  }}
                >
                  {idxInLine > 0 ? ' ' : ''}
                  {word}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  } else if (style === 'editorial') {
    const ruleProgress = easeOutCubic(safeFrame / Math.min(14, effectiveDuration));
    const accentOnRight = align === 'right';
    body = (
      <div
        style={{
          ...baseContainerStyle,
          position: 'relative',
          background: hexToRgba(bgColor, 0.86),
          color: textColor,
          padding: `${Math.round(fontSize * 0.28)}px ${Math.round(fontSize * 0.48)}px`,
          paddingLeft: accentOnRight ? Math.round(fontSize * 0.48) : Math.round(fontSize * 0.58),
          paddingRight: accentOnRight ? Math.round(fontSize * 0.58) : Math.round(fontSize * 0.48),
          borderRadius: 4,
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
          opacity: enterProgress,
          transform: `translateX(${((accentOnRight ? 1 : -1) * (1 - enterProgress) * 20).toFixed(2)}px)`,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            [accentOnRight ? 'right' : 'left']: 0,
            width: Math.max(4, Math.round(fontSize * 0.1)),
            background: highlightColor,
            transformOrigin: 'top',
            transform: `scaleY(${ruleProgress.toFixed(4)})`,
          }}
        />
        {lines.map((line) => (
          <div key={`l-${line[0]?.index ?? 0}`}>
            {line.map(({ text: word, index }, idxInLine) => (
              <span
                key={`w-${index}`}
                data-word-index={index}
                data-active={index === activeIndex ? 'true' : 'false'}
                style={{
                  color: textColor,
                  opacity: index <= activeIndex ? 1 : 0.78,
                }}
              >
                {idxInLine > 0 ? ' ' : ''}
                {word}
              </span>
            ))}
          </div>
        ))}
        <div
          aria-hidden="true"
          style={{
            marginTop: Math.round(fontSize * 0.16),
            height: Math.max(2, Math.round(fontSize * 0.045)),
            width: '100%',
            background: hexToRgba(textColor, 0.2),
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${(progress * 100).toFixed(2)}%`,
              background: highlightColor,
            }}
          />
        </div>
      </div>
    );
  } else {
    // kineticPop: punchy word-by-word pop-in with bold stroke outline for Shorts/Reels.
    const strokeWidth = Math.max(2, Math.round(fontSize * 0.065));
    const shadowOffset = Math.max(2, Math.round(fontSize * 0.055));
    body = (
      <div
        style={{
          ...baseContainerStyle,
          textTransform: 'uppercase',
          letterSpacing: '0.01em',
        }}
      >
        {lines.map((line) => (
          <div
            key={`l-${line[0]?.index ?? 0}`}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
              columnGap: `${Math.round(fontSize * 0.22)}px`,
              rowGap: `${Math.round(fontSize * 0.08)}px`,
            }}
          >
            {line.map(({ text: word, index }) => {
              const wordLocal = safeFrame - index * wordDuration;
              const revealed = index <= activeIndex || wordLocal >= 0;
              const pop = revealed ? springStep(Math.max(0, wordLocal), fps) : 0;
              const scale = revealed ? 0.55 + 0.45 * pop : 0.55;
              const isActive = index === activeIndex;
              return (
                <span
                  key={`w-${index}`}
                  data-word-index={index}
                  data-active={isActive ? 'true' : 'false'}
                  style={{
                    display: 'inline-block',
                    color: isActive ? highlightColor : textColor,
                    opacity: revealed ? Math.min(1, Math.max(0.15, pop * 1.4)) : 0,
                    transform: `scale(${scale.toFixed(4)}) translateY(${((1 - pop) * 14).toFixed(2)}px)`,
                    transformOrigin: 'center',
                    WebkitTextStroke: `${strokeWidth}px ${bgColor}`,
                    paintOrder: 'stroke fill',
                    textShadow: `0 ${shadowOffset}px 0 ${bgColor}, 0 ${shadowOffset + 8}px 18px rgba(0, 0, 0, 0.5)`,
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  return (
    <AbsoluteFill
      data-caption-card=""
      data-style={style}
      data-position={position}
      data-active-word={activeIndex}
      style={{
        alignItems: alignmentFlex(align),
        ...positionStyle(position, isVertical),
      }}
    >
      {body}
    </AbsoluteFill>
  );
}
