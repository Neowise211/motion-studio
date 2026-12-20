/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated line masks */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

const easeOutQuint = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 5;
const easeInCubic = (t: number) => clamp(t, 0, 1) ** 3;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedLine(line: string, highlightWord: string, accentColor: string) {
  const needle = highlightWord.trim();
  if (!needle) return line;
  const pattern = new RegExp(`(${escapeRegExp(needle)})`, 'gi');
  const parts = line.split(pattern);
  const lowerNeedle = needle.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerNeedle ? (
      <span key={`h-${idx}`} style={{ color: accentColor }}>
        {part}
      </span>
    ) : (
      <span key={`t-${idx}`}>{part}</span>
    ),
  );
}

function offsetTransform(direction: string, hiddenFraction: number): string {
  const pct = r2(clamp(hiddenFraction, 0, 1) * 118);
  if (direction === 'down') return `translate3d(0, ${-pct}%, 0)`;
  if (direction === 'left') return `translate3d(${pct}%, 0, 0)`;
  if (direction === 'right') return `translate3d(${-pct}%, 0, 0)`;
  return `translate3d(0, ${pct}%, 0)`;
}

export function MaskedRevealText({ frame, duration, props }: MotionComponentProps) {
  const rawLines = str(props.lines, 'Design in motion.|Built for precision.|Every frame counts.');
  const lines = rawLines
    .split('|')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const safeLines = lines.length > 0 ? lines : [' '];

  const direction = str(props.direction, 'up');
  const startFrame = Math.max(0, num(props.startFrame, 4));
  const staggerFrames = Math.max(0, num(props.staggerFrames, 7));
  const revealFrames = Math.max(4, num(props.revealFrames, 22));
  const exitMode = str(props.exitMode, 'none');
  const exitFrames = Math.max(4, num(props.exitFrames, 18));

  const weight = Number(str(props.fontWeight, '600'));
  const safeWeight = [400, 500, 600, 700].includes(weight) ? weight : 600;
  const stack = useBundledFont(str(props.fontFamily, 'Inter'), safeWeight);
  const fontSize = clamp(num(props.fontSize, 96), 24, 240);
  const lineHeight = clamp(num(props.lineHeight, 1.08), 0.85, 1.8);
  const letterSpacing = clamp(num(props.letterSpacing, -2), -10, 20);
  const textColor = str(props.textColor, '#f8fafc');
  const highlightWord = str(props.highlightWord, 'precision');
  const accentColor = str(props.accentColor, '#38bdf8');
  const align = str(props.align, 'left') as 'left' | 'center' | 'right';
  const vertical = str(props.vertical, 'center');
  const padding = clamp(num(props.padding, 80), 0, 300);
  const transparent = props.transparent !== false;
  const background = str(props.background, '#09090b');

  const safeDuration = Math.max(1, num(duration, 120));
  const totalExitWindow = exitFrames + staggerFrames * Math.max(0, safeLines.length - 1);
  const exitBaseStart = Math.max(0, safeDuration - 1 - totalExitWindow);
  const fadeExitProgress =
    exitMode === 'fade' ? easeInCubic(windowProgress(frame, safeDuration - 1 - exitFrames, exitFrames)) : 0;

  const justifyContent = vertical === 'top' ? 'flex-start' : vertical === 'bottom' ? 'flex-end' : 'center';
  const alignItems = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';

  return (
    <AbsoluteFill
      data-template="maskedRevealText"
      data-direction={direction}
      data-exit-mode={exitMode}
      style={{
        background: transparent ? 'transparent' : background,
        padding,
        justifyContent,
        alignItems,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems,
          maxWidth: '100%',
          opacity: r2(1 - fadeExitProgress),
          transform: exitMode === 'fade' ? `translate3d(0, ${r2(-16 * fadeExitProgress)}px, 0)` : undefined,
        }}
      >
        {safeLines.map((line, i) => {
          const enterT = easeOutQuint(windowProgress(frame, startFrame + i * staggerFrames, revealFrames));
          const reverseIdx = safeLines.length - 1 - i;
          const exitT =
            exitMode === 'reverse'
              ? easeInCubic(windowProgress(frame, exitBaseStart + reverseIdx * staggerFrames, exitFrames))
              : 0;
          const hiddenFraction = clamp(1 - enterT + exitT, 0, 1);

          return (
            <div
              key={`mask-${i}`}
              data-line-mask={String(i)}
              style={{
                overflow: 'hidden',
                maxWidth: '100%',
                paddingBottom: '0.12em',
                marginBottom: '-0.06em',
              }}
            >
              <div
                data-line-content={String(i)}
                style={{
                  fontFamily: stack,
                  fontSize,
                  fontWeight: safeWeight,
                  lineHeight,
                  letterSpacing,
                  color: textColor,
                  textAlign: align,
                  transform: offsetTransform(direction, hiddenFraction),
                  willChange: 'transform',
                }}
              >
                {renderHighlightedLine(line, highlightWord, accentColor)}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}
