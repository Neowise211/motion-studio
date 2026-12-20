/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const esc = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function highlighted(text: string, terms: string[], color: string, active: boolean, base: string) {
  if (!active || terms.length === 0) return <>{text}</>;
  const pattern = terms
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(esc)
    .join('|');
  if (!pattern) return <>{text}</>;
  const re = new RegExp(`\\b(${pattern})\\b`, 'g');
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) =>
        terms.some((term) => term === part) ? (
          <span key={part + i} style={{ color }}>
            {part}
          </span>
        ) : (
          <span key={part + i} style={{ color: base }}>
            {part}
          </span>
        ),
      )}
    </>
  );
}

export function TypeText({ frame, fps, props }: MotionComponentProps) {
  const text = String(props.text ?? '');
  const mode = String(props.mode ?? 'type');
  const start = Number(props.startFrame ?? 0);
  const weight = Number(props.fontWeight ?? 600);
  const stack = useBundledFont(String(props.fontFamily ?? 'Figtree'), weight);
  const progress = Math.max(0, frame - start);
  const cps = Number(props.charsPerSecond ?? 24);
  const visible = mode === 'type' ? Math.min(text.length, Math.floor((progress * cps) / fps)) : text.length;
  const shown = mode === 'type' ? text.slice(0, visible) : text;
  const fade = mode === 'fade' ? Math.min(1, progress / Math.max(1, fps * 0.5)) : 1;
  const terms = String(props.highlight ?? '')
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean);
  const highlightUntil = Number(props.highlightUntil ?? 0);
  const activeHighlight = highlightUntil === 0 || frame < highlightUntil;
  const align = String(props.align ?? 'center') as 'left' | 'center' | 'right';
  const vertical = String(props.vertical ?? 'center');
  const gradient = Boolean(props.gradient);
  const color = String(props.color ?? '#fff');
  const textStyle = {
    fontFamily: stack,
    fontSize: Number(props.fontSize ?? 64),
    fontWeight: weight,
    letterSpacing: Number(props.letterSpacing ?? 0),
    color: gradient ? 'transparent' : color,
    ...(gradient
      ? {
          backgroundImage: `linear-gradient(90deg, ${props.gradientFrom}, ${props.gradientTo})`,
          backgroundClip: 'text',
          WebkitBackgroundClip: 'text',
        }
      : {}),
  } as React.CSSProperties;
  const cursorVisible =
    Boolean(props.cursor) &&
    (mode === 'type' ? visible < text.length : true) &&
    (mode === 'type' || Math.floor(frame / 15) % 2 === 0);
  const words = shown.split(/(\s+)/);
  return (
    <AbsoluteFill
      style={{
        background: props.transparent ? 'transparent' : String(props.background ?? '#101014'),
        padding: Number(props.padding ?? 64),
        justifyContent: vertical === 'top' ? 'flex-start' : vertical === 'bottom' ? 'flex-end' : 'center',
        alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
      }}
    >
      <div
        style={{ ...textStyle, textAlign: align, whiteSpace: 'pre-wrap', opacity: fade, maxWidth: '100%' }}
      >
        {mode === 'words'
          ? words.map((word, i) =>
              word.trim() ? (
                <span
                  key={part + i}
                  style={{
                    display: 'inline-block',
                    opacity: Math.min(
                      1,
                      Math.max(0, (progress - i * Number(props.stagger ?? 5)) / Math.max(1, fps * 0.35)),
                    ),
                    transform: `translateY(${24 * (1 - Math.min(1, Math.max(0, (progress - i * Number(props.stagger ?? 5)) / Math.max(1, fps * 0.35))))}px)`,
                  }}
                >
                  {highlighted(word, terms, String(props.highlightColor), activeHighlight, color)}{' '}
                </span>
              ) : (
                <span key={part + i}>{word}</span>
              ),
            )
          : highlighted(shown, terms, String(props.highlightColor), activeHighlight, color)}
        {cursorVisible && (
          <span
            style={{
              display: 'inline-block',
              width: Math.max(2, Number(props.fontSize ?? 64) * 0.045),
              height: '1.05em',
              backgroundColor: String(props.cursorColor ?? '#fff'),
              verticalAlign: 'text-bottom',
              marginLeft: 4,
            }}
          />
        )}
      </div>
    </AbsoluteFill>
  );
}
