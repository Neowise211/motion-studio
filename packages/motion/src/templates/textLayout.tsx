import { type RefObject, useLayoutEffect, useState } from 'react';
import { cancelRender, continueRender, delayRender } from 'remotion';
import { scribblePath, scribbleReveal } from './Scribble';

/** A measured rectangle in CSS pixels, relative to the measured root element. */
export type Box = { x: number; y: number; width: number; height: number };
/** Character range [start, end) of a phrase inside the text. */
export type PhraseRange = { start: number; end: number };

export type AnnotateKind = 'circle' | 'underline' | 'box';

export type AnnotateConfig = {
  kind: AnnotateKind;
  color: string;
  strokeWidth: number;
  start: number;
  frames: number;
  eraseStart: number;
  eraseFrames: number;
  padding: number;
  seed: number;
};

export function splitPhrases(list: string): string[] {
  return list
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Phrases to annotate: `annotateWords`, or the highlight list when it is empty. */
export function annotatePhrases(
  props: Record<string, unknown>,
  fallback: string[] = splitPhrases(String(props.highlight ?? '')),
): string[] {
  const own = splitPhrases(String(props.annotateWords ?? ''));
  return own.length > 0 ? own : fallback;
}

export function annotateConfig(props: Record<string, unknown>): AnnotateConfig | null {
  const kind = String(props.annotate ?? 'none');
  if (kind !== 'circle' && kind !== 'underline' && kind !== 'box') return null;
  const num = (key: string, fallback: number) => {
    const n = Number(props[key]);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    kind,
    color: String(props.annotateColor ?? '#e5484d'),
    strokeWidth: num('annotateWidth', 6),
    start: num('annotateStart', 20),
    frames: num('annotateFrames', 24),
    eraseStart: num('annotateEraseStart', 0),
    eraseFrames: num('annotateEraseFrames', 15),
    padding: num('annotatePadding', 8),
    seed: num('annotateSeed', 7),
  };
}

/** Case-insensitive, non-overlapping occurrences of each phrase, grouped per phrase and ordered by position. */
export function findPhraseRanges(text: string, phrases: string[]): PhraseRange[][] {
  const taken: PhraseRange[] = [];
  return phrases.map((phrase) => {
    const found: PhraseRange[] = [];
    if (!phrase) return found;
    // Lookarounds instead of \b, so phrases that end in punctuation ("thread.") still match.
    const re = new RegExp(
      `(?<![\\p{L}\\p{N}_])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`,
      'giu',
    );
    for (const m of text.matchAll(re)) {
      const range = { start: m.index, end: m.index + m[0].length };
      if (taken.some((t) => range.start < t.end && range.end > t.start)) continue;
      taken.push(range);
      found.push(range);
    }
    return found;
  });
}

/** Merge the client rects of one phrase into one box per visual line. */
export function mergeLineRects(rects: Box[]): Box[] {
  const lines: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const r of rects) {
    if (r.width <= 0.5 || r.height <= 0.5) continue;
    const mid = r.y + r.height / 2;
    const line = lines.find((l) => mid > l.top && mid < l.bottom);
    if (line) {
      line.top = Math.min(line.top, r.y);
      line.bottom = Math.max(line.bottom, r.y + r.height);
      line.left = Math.min(line.left, r.x);
      line.right = Math.max(line.right, r.x + r.width);
    } else lines.push({ top: r.y, bottom: r.y + r.height, left: r.x, right: r.x + r.width });
  }
  return lines
    .sort((a, b) => a.top - b.top)
    .map((l) => ({ x: l.left, y: l.top, width: l.right - l.left, height: l.bottom - l.top }));
}

/** Measure phrase boxes (one array of per-line boxes per range) from the rendered text nodes under `root`. */
export function measurePhraseBoxes(root: HTMLElement, ranges: PhraseRange[]): Box[][] {
  // Range rectangles are axis-aligned in viewport space. A rotated rectangle
  // loses information, so measure the same layout outside all Player transforms.
  const copy = root.cloneNode(true) as HTMLElement;
  const style = getComputedStyle(root);
  Object.assign(copy.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    visibility: 'hidden',
    width: style.width,
    maxWidth: 'none',
    lineHeight: style.lineHeight,
    textAlign: style.textAlign,
    direction: style.direction,
  });
  document.body.append(copy);
  try {
    return localBoxes(copy, ranges);
  } finally {
    copy.remove();
  }
}

function localBoxes(root: HTMLElement, ranges: PhraseRange[]): Box[][] {
  const origin = root.getBoundingClientRect();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number; end: number }[] = [];
  let offset = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const length = (n as Text).data.length;
    nodes.push({ node: n as Text, start: offset, end: offset + length });
    offset += length;
  }
  return ranges.map((r) => {
    const rects: Box[] = [];
    for (const t of nodes) {
      const a = Math.max(r.start, t.start);
      const b = Math.min(r.end, t.end);
      if (a >= b) continue;
      const range = document.createRange();
      range.setStart(t.node, a - t.start);
      range.setEnd(t.node, b - t.start);
      for (const c of Array.from(range.getClientRects()))
        rects.push({
          x: c.left - origin.left,
          y: c.top - origin.top,
          width: c.width,
          height: c.height,
        });
    }
    return mergeLineRects(rects);
  });
}

/**
 * Measures the phrase boxes of the text under `ref` once the layout is final (fonts loaded: callers pass the
 * stack from `useBundledFont`, so a change re-measures). The render is held with delayRender while measuring.
 * Returns one array of per-line boxes per phrase occurrence, or [] before the first measurement.
 */
export function usePhraseBoxes(
  ref: RefObject<HTMLElement | null>,
  ranges: PhraseRange[],
  layoutKey: string,
  enabled: boolean,
  measure: typeof measurePhraseBoxes = measurePhraseBoxes,
): Box[][] {
  const [boxes, setBoxes] = useState<Box[][]>([]);
  const rangeKey = ranges.map((r) => `${r.start}-${r.end}`).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: rangeKey and layoutKey stand for ranges and layout inputs
  useLayoutEffect(() => {
    if (!enabled || !ref.current) {
      setBoxes((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const handle = delayRender('Measuring annotated text');
    try {
      setBoxes(measure(ref.current, ranges));
      continueRender(handle);
    } catch (error) {
      cancelRender(error);
    }
  }, [enabled, rangeKey, layoutKey, measure, ref]);
  return boxes;
}

type Placed = { cx: number; cy: number; w: number; h: number };

function placeFor(kind: AnnotateKind, box: Box, padding: number): Placed {
  const cx = box.x + box.width / 2;
  if (kind === 'underline') {
    const h = Math.max(8, box.height * 0.3);
    return { cx, cy: box.y + box.height - h * 0.1 + padding * 0.5, w: box.width + padding * 2, h };
  }
  // An ellipse needs about sqrt(2) of the box to enclose its corners.
  const grow = kind === 'circle' ? 1.3 : 1;
  return {
    cx,
    cy: box.y + box.height / 2,
    w: box.width * grow + padding * 2,
    h: box.height * (kind === 'circle' ? 1.15 : 1) + padding * 2,
  };
}

/**
 * The strokes around measured phrase boxes. Draws inside a zero-size absolute layer; place it in a positioned
 * element whose top-left is the measuring root. Lines of one phrase draw one after the other.
 */
export function AnnotationLayer({
  frame,
  boxes,
  config,
}: {
  frame: number;
  boxes: Box[][];
  config: AnnotateConfig;
}) {
  return (
    <svg
      data-testid="annotation-layer"
      width={1}
      height={1}
      aria-hidden="true"
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
    >
      {boxes.flatMap((lines, p) =>
        lines.map((box, l) => {
          const per = Math.max(1, config.frames / lines.length);
          const { from, to } = scribbleReveal(
            frame,
            config.start + l * per,
            per,
            config.eraseStart,
            config.eraseFrames,
          );
          const at = placeFor(config.kind, box, config.padding);
          const shape = config.kind === 'circle' ? 'ellipse' : config.kind;
          const d = scribblePath(shape, at.w, at.h, 0.4, 1.15, config.seed + p * 17 + l);
          const r4 = (n: number) => Math.round(n * 10000) / 10000;
          return (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: stable order of measured boxes
              key={`${p}-${l}`}
              data-testid="annotation-stroke"
              d={d}
              transform={`translate(${r4(at.cx)} ${r4(at.cy)})`}
              fill="none"
              stroke={config.color}
              strokeWidth={config.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              strokeDasharray={`${r4(to - from)} 2`}
              strokeDashoffset={r4(-from)}
              opacity={to - from > 0.0005 ? 1 : 0}
            />
          );
        }),
      )}
    </svg>
  );
}
