import { type ReactNode, useMemo, useRef } from 'react';
import type { MotionComponentProps } from '../index';
import { fontReady, useBundledFont } from './fonts';
import {
  AnnotationLayer,
  annotateConfig,
  annotatePhrases,
  findPhraseRanges,
  usePhraseBoxes,
} from './textLayout';

export const TICK_FRAMES = 8;
const TICK_PATH = 'M5 12.5 L10 17.5 L19 7';
const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];

/** Tick draw progress 0..1 at a frame. checkAt 0 means no animation: the final state shows from frame 0. */
export function tickProgress(frame: number, checked: boolean, checkAt: number): number {
  if (!checked) return 0;
  if (checkAt <= 0) return 1;
  return Math.min(1, Math.max(0, (frame - checkAt) / TICK_FRAMES));
}

function labelParts(label: string, highlight: string, color: string): ReactNode[] {
  const words = new Set(
    highlight
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
  );
  if (words.size === 0) return [label];
  return label.split(/(\s+)/).map((part) => {
    const bare = part.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    return words.has(bare) ? (
      <span key={`${part}-${bare}`} style={{ color }}>
        {part}
      </span>
    ) : (
      part
    );
  });
}

export function Checkbox({ frame, width, height, props }: MotionComponentProps) {
  const fontSize = Number(props.fontSize);
  const box = fontSize * 1.1;
  const progress = tickProgress(frame, Boolean(props.checked), Number(props.checkAt));
  const fillOn = Boolean(props.fillWhenChecked) && progress > 0;
  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Figtree';
  const stack = useBundledFont(family, Number(props.fontWeight));
  const label = String(props.label);
  const annotation = annotateConfig(props);
  const labelRef = useRef<HTMLSpanElement>(null);
  const flatRanges = useMemo(
    () => findPhraseRanges(label, annotation ? annotatePhrases(props) : []).flat(),
    [label, annotation, props],
  );
  const layoutKey = [
    label,
    fontReady(stack, Number(props.fontWeight)),
    stack,
    fontSize,
    props.fontWeight,
    width,
    height,
  ].join('|');
  const boxes = usePhraseBoxes(labelRef, flatRanges, layoutKey, annotation !== null && flatRanges.length > 0);
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: fontSize * 0.4 }}>
        <svg
          data-testid="checkbox-box"
          width={box}
          height={box}
          viewBox="0 0 24 24"
          aria-label="Checkbox"
          style={{ flex: 'none' }}
        >
          <rect
            x={1.5}
            y={1.5}
            width={21}
            height={21}
            rx={5}
            fill={fillOn ? String(props.boxColor) : 'none'}
            stroke={String(props.boxColor)}
            strokeWidth={2}
          />
          <path
            data-testid="checkbox-tick"
            d={TICK_PATH}
            fill="none"
            stroke={String(props.tickColor)}
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 2"
            strokeDashoffset={Math.round((1 - progress) * 10000) / 10000}
            opacity={progress > 0 ? 1 : 0}
          />
        </svg>
        <span
          ref={labelRef}
          style={{
            position: 'relative',
            color: String(props.color),
            fontFamily: stack,
            fontSize,
            fontWeight: Number(props.fontWeight),
            lineHeight: 1.2,
            whiteSpace: 'pre-wrap',
          }}
        >
          {labelParts(label, String(props.highlight), String(props.highlightColor))}
          {annotation && <AnnotationLayer frame={frame} boxes={boxes} config={annotation} />}
        </span>
      </div>
    </div>
  );
}
