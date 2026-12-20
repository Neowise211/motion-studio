/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import {
  clamp,
  clamp01,
  easeInOutCubic,
  parseLyricLines,
  r1,
  r2,
  safeColor,
  safeNumber,
  safeString,
} from './audioMath';
import { useBundledFont } from './fonts';

const DEFAULT_LINES =
  'Turn up the quiet frequency|Let every rhythm find the room|Signals drifting into focus|Bassline rising under glass|We stay right here in the moment|Holding time between the beats';

export function LyricScroll({ frame, duration, width, height, props }: MotionComponentProps) {
  const fontName = safeString(props.fontFamily, 'Plus Jakarta Sans');
  const fontStack = useBundledFont(fontName, 700);

  const lines = parseLyricLines(safeString(props.lines, DEFAULT_LINES));
  const safeLines = lines.length > 0 ? lines : ['Listening...'];
  const accentColor = safeColor(props.accentColor, '#38bdf8');
  const textColor = safeColor(props.textColor, '#f8fafc');
  const dimColor = safeColor(props.dimColor, '#94a3b8');
  const requestedFontSize = safeNumber(props.fontSize, 52, 24, 96);
  const lineHeight = safeNumber(props.lineHeight, 1.55, 1.2, 2.2);
  const activeRatio = safeNumber(props.activeRatio, 0.45, 0.2, 0.8);
  const blurAmount = safeNumber(props.blurAmount, 3, 0, 12);
  const showProgressBar = props.showProgressBar !== false;
  const align = safeString(props.align, 'left') === 'center' ? 'center' : 'left';
  const offsetX = safeNumber(props.x, 0, -3000, 3000);
  const offsetY = safeNumber(props.y, 0, -3000, 3000);

  const isPortrait = height > width;
  const fontSize = r1(isPortrait ? Math.min(requestedFontSize, width * 0.056) : requestedFontSize);
  const rowStep = r1(fontSize * lineHeight + 18);
  const containerWidth = r1(width * (isPortrait ? 0.84 : 0.72));
  const containerHeight = r1(height * (isPortrait ? 0.68 : 0.76));

  const safeDuration = Math.max(1, Number.isFinite(duration) ? duration : 240);
  const clampedFrame = clamp(frame, 0, Math.max(0, safeDuration - 1));
  const progress = clamp01(clampedFrame / Math.max(1, safeDuration - 1));

  // Smooth stepped glide: each line holds clearly for 72% of its slot, then smoothly glides to the next.
  const count = safeLines.length;
  let scrollIndex = 0;
  if (count > 1) {
    const slotProgress = progress * (count - 1);
    const baseIdx = Math.min(count - 2, Math.floor(slotProgress));
    const localT = slotProgress - baseIdx;
    const holdEnd = 0.62;
    const glideT = localT <= holdEnd ? 0 : easeInOutCubic((localT - holdEnd) / (1 - holdEnd));
    scrollIndex = baseIdx + glideT;
  }
  const activeIndex = Math.round(clamp(scrollIndex, 0, count - 1));
  const anchorY = containerHeight * activeRatio;
  const translateY = r1(anchorY - scrollIndex * rowStep - rowStep / 2);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', overflow: 'hidden' }}>
      <div
        data-testid="lyric-scroll"
        style={{
          position: 'absolute',
          left: width / 2 + offsetX,
          top: height / 2 + offsetY,
          translate: '-50% -50%',
          width: containerWidth,
          height: containerHeight,
          overflow: 'hidden',
          WebkitMaskImage:
            'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 18%, rgba(0,0,0,1) 82%, rgba(0,0,0,0) 100%)',
          maskImage:
            'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 18%, rgba(0,0,0,1) 82%, rgba(0,0,0,0) 100%)',
        }}
      >
        <div
          data-testid="lyric-track"
          style={{
            display: 'flex',
            flexDirection: 'column',
            transform: `translateY(${translateY}px)`,
            width: '100%',
          }}
        >
          {safeLines.map((line, i) => {
            const dist = Math.abs(i - scrollIndex);
            const focus = clamp01(1 - dist);
            const isActive = i === activeIndex;
            const scale = r2(0.9 + focus * 0.16);
            const opacity = r2(clamp(1 - dist * 0.42, 0.14, 1));
            const blurPx = r2(clamp(dist * blurAmount, 0, 10));
            const origin = align === 'center' ? 'center center' : 'left center';

            return (
              <div
                key={`line-${i}`}
                data-testid="lyric-line"
                data-active={isActive ? 'true' : 'false'}
                style={{
                  height: rowStep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: align === 'center' ? 'center' : 'flex-start',
                  textAlign: align,
                  fontFamily: fontStack,
                  fontWeight: 700,
                  fontSize,
                  lineHeight: 1.18,
                  letterSpacing: isActive ? '-0.02em' : '-0.01em',
                  color: focus > 0.45 ? textColor : dimColor,
                  opacity,
                  filter: blurPx > 0.05 ? `blur(${blurPx}px)` : 'none',
                  transform: `scale(${scale})`,
                  transformOrigin: origin,
                  gap: 16,
                  paddingLeft: align === 'left' ? 12 : 0,
                  paddingRight: 12,
                  boxSizing: 'border-box',
                }}
              >
                {align === 'left' && (
                  <span
                    style={{
                      width: 6,
                      height: r1(fontSize * 0.82),
                      borderRadius: 999,
                      background: accentColor,
                      opacity: r2(focus),
                      flexShrink: 0,
                      boxShadow: focus > 0.5 ? `0 0 18px ${accentColor}` : 'none',
                    }}
                  />
                )}
                <span
                  style={{
                    textShadow: isActive ? `0 0 28px ${accentColor}55` : 'none',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '100%',
                  }}
                >
                  {line}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {showProgressBar && (
        <div
          style={{
            position: 'absolute',
            left: width / 2 + offsetX,
            top: height / 2 + offsetY + containerHeight / 2 + 12,
            translate: '-50% 0',
            width: Math.min(containerWidth, 420),
            height: 4,
            borderRadius: 999,
            background: 'rgba(148, 163, 184, 0.25)',
            overflow: 'hidden',
          }}
        >
          <div
            data-testid="lyric-progress"
            style={{
              width: `${r2(progress * 100)}%`,
              height: '100%',
              borderRadius: 999,
              background: accentColor,
            }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
}
