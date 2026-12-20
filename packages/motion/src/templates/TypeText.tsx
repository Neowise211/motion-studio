/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { useMemo, useRef } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { fontReady, useBundledFont } from './fonts';
import {
  AnnotationLayer,
  annotateConfig,
  annotatePhrases,
  findPhraseRanges,
  type PhraseRange,
  splitPhrases,
  usePhraseBoxes,
} from './textLayout';
import { annotationOpacity, MotionText, motionActive, motionConfig, motionLastFrame } from './textMotion';
import { cutPieces, type HighlightGroup, highlightParts, useWordFx, WaveCursor } from './WordFx';

/** `hide` ranges (word effects draw those words themselves) stay laid out but invisible; `offset` is text[0]'s index. */
function highlighted(
  text: string,
  groups: HighlightGroup[],
  active: boolean,
  base: string,
  hide: PhraseRange[] = [],
  offset = 0,
) {
  const parts = highlightParts(text, groups, active, base);
  if (hide.length > 0)
    return (
      <>
        {cutPieces(text, parts, hide, offset).map((p) => (
          <span key={p.key} style={{ color: p.color, visibility: p.hidden ? 'hidden' : undefined }}>
            {p.text}
          </span>
        ))}
      </>
    );
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => (
        <span key={part.text + i} style={{ color: part.color }}>
          {part.text}
        </span>
      ))}
    </>
  );
}

export function TypeText({ frame, fps, width, height, props, assetUrls }: MotionComponentProps) {
  const text = String(props.text ?? '');
  const motion = motionConfig(props);
  const moving = motionActive(motion);
  // Any enter move other than `inherit` replaces the reveal mode (and its cursor).
  const mode = motion.enter !== 'inherit' ? 'none' : String(props.mode ?? 'type');
  const start = Number(props.startFrame ?? 0);
  const weight = Number(props.fontWeight ?? 600);
  const stack = useBundledFont(String(props.fontFamily ?? 'Figtree'), weight);
  const progress = Math.max(0, frame - start);
  const cps = Number(props.charsPerSecond ?? 24);
  const visible = mode === 'type' ? Math.min(text.length, Math.floor((progress * cps) / fps)) : text.length;
  const shown = mode === 'type' ? text.slice(0, visible) : text;
  const fade = mode === 'fade' ? Math.min(1, progress / Math.max(1, fps * 0.5)) : 1;
  const groups: HighlightGroup[] = [
    { terms: splitPhrases(String(props.highlight ?? '')), color: String(props.highlightColor) },
    {
      terms: splitPhrases(String(props.highlight2 ?? '')),
      color: String(props.highlightColor2 ?? '#4cc9f0'),
    },
  ];
  const highlightUntil = Number(props.highlightUntil ?? 0);
  const activeHighlight = highlightUntil === 0 || frame < highlightUntil;
  const align = String(props.align ?? 'center') as 'left' | 'center' | 'right';
  const vertical = String(props.vertical ?? 'center');
  // The moving renderer paints the gradient per word, because transformed children drop out of background-clip.
  const gradient = Boolean(props.gradient) && !moving;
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
  const waveform = String(props.cursorStyle ?? 'bar') === 'waveform';
  const cursorVisible =
    Boolean(props.cursor) &&
    motion.enter === 'inherit' &&
    !(motion.exit !== 'none' && frame >= motion.exitStart) &&
    (mode === 'type' ? visible < text.length : true) &&
    (mode === 'type' || waveform || Math.floor(frame / 15) % 2 === 0);
  const words = shown.split(/(\s+)/);
  const annotation = annotateConfig(props);
  const measureRef = useRef<HTMLDivElement>(null);
  const annotateList = annotation
    ? annotatePhrases(
        props,
        groups.flatMap((g) => g.terms),
      )
    : [];
  const listKey = annotateList.join('\u0000');
  // biome-ignore lint/correctness/useExhaustiveDependencies: listKey stands for annotateList
  const flatRanges = useMemo(() => findPhraseRanges(text, annotateList).flat(), [text, listKey]);
  const stagger = Number(props.stagger ?? 5);
  const movingFrame = moving
    ? Math.min(frame, motionLastFrame(motion, text, mode === 'words' ? { stagger, fps } : null))
    : 0;
  const layoutKey = [
    text,
    mode,
    // Measure moving words until the last one settles.
    mode === 'words' ? Math.min(progress, Math.ceil(words.length * stagger + fps * 0.35)) : 0,
    stagger,
    fps,
    fontReady(stack, weight),
    stack,
    weight,
    props.fontSize,
    props.letterSpacing,
    align,
    width,
    height,
    props.padding,
    movingFrame,
    // Typing swaps hidden suffix text for visible (possibly enlarged) words after the motion has settled.
    moving ? visible : 0,
    moving ? JSON.stringify(motion) : '',
  ].join('|');
  const boxes = usePhraseBoxes(
    measureRef,
    flatRanges,
    layoutKey,
    annotation !== null && flatRanges.length > 0,
  );
  const charColors: (string | undefined)[] = [];
  if (moving && activeHighlight)
    for (const g of groups)
      for (const ranges of findPhraseRanges(text, g.terms))
        for (const r of ranges) for (let i = r.start; i < r.end; i++) charColors[i] ??= g.color;
  const wordFx = useWordFx({
    props,
    frame,
    visible: mode === 'type' ? visible : text.length,
    text,
    measureRef,
    layoutKey,
    groups,
    activeHighlight,
    assetUrls,
    // Moving words are followed by the overlay; the legacy word reveal still needs the effect to wait.
    minStart: !moving && mode === 'words' ? Math.ceil(words.length * stagger + fps * 0.35) : 0,
    motion: moving
      ? {
          cfg: motion,
          fps,
          fontSize: Number(props.fontSize ?? 64),
          legacyStagger: mode === 'words' ? stagger : null,
        }
      : undefined,
  });
  const measuring = annotation !== null || wordFx.stable;
  const wordStart = words.map((_, i) => words.slice(0, i).join('').length);
  const content = (
    <>
      {moving ? (
        <MotionText
          shown={shown}
          fullText={text}
          frame={frame}
          fps={fps}
          cfg={motion}
          fontSize={Number(props.fontSize ?? 64)}
          legacyWords={mode === 'words' ? { stagger } : null}
          charColors={charColors}
          gradient={
            props.gradient || String(props.fill) === 'gradient'
              ? { from: String(props.gradientFrom), to: String(props.gradientTo) }
              : null
          }
          hidden={wordFx.hidden}
          fillStyle={wordFx.wordFill}
        />
      ) : mode === 'words' ? (
        words.map((word, i) =>
          word.trim() ? (
            <span
              key={word + i}
              style={{
                display: 'inline-block',
                opacity: Math.min(1, Math.max(0, (progress - i * stagger) / Math.max(1, fps * 0.35))),
                transform: `translateY(${24 * (1 - Math.min(1, Math.max(0, (progress - i * stagger) / Math.max(1, fps * 0.35))))}px)`,
              }}
            >
              {highlighted(word, groups, activeHighlight, color, wordFx.hidden, wordStart[i])}
            </span>
          ) : (
            <span key={word + i}>{word}</span>
          ),
        )
      ) : (
        highlighted(shown, groups, activeHighlight, color, wordFx.hidden)
      )}
      {cursorVisible && waveform && (
        <WaveCursor
          frame={frame}
          bars={Number(props.cursorBars ?? 7)}
          fontSize={Number(props.fontSize ?? 64)}
          color={String(props.cursorColor ?? '#fff')}
          gradient={gradient ? { from: String(props.gradientFrom), to: String(props.gradientTo) } : null}
          absolute={measuring}
        />
      )}
      {cursorVisible && !waveform && (
        <span
          style={{
            position: measuring ? 'absolute' : undefined,
            display: 'inline-block',
            width: Math.max(2, Number(props.fontSize ?? 64) * 0.045),
            height: '1.05em',
            backgroundColor: String(props.cursorColor ?? '#fff'),
            verticalAlign: 'text-bottom',
            marginLeft: 4,
          }}
        />
      )}
      {measuring && visible < text.length && (
        <span aria-hidden="true" style={{ visibility: 'hidden' }}>
          {text.slice(visible)}
        </span>
      )}
    </>
  );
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
        ref={measureRef}
        style={{
          ...textStyle,
          ...wordFx.fillStyle,
          textAlign: align,
          whiteSpace: 'pre-wrap',
          opacity: fade,
          maxWidth: '100%',
          position: 'relative',
        }}
      >
        {content}
        {annotation &&
          (moving ? (
            <div style={{ opacity: annotationOpacity(frame, motion) }}>
              <AnnotationLayer frame={frame} boxes={boxes} config={annotation} />
            </div>
          ) : (
            <AnnotationLayer frame={frame} boxes={boxes} config={annotation} />
          ))}
        {wordFx.layer}
        {wordFx.probe}
      </div>
    </AbsoluteFill>
  );
}
