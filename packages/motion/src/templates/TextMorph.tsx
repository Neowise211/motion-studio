/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { type CSSProperties, useMemo, useRef } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { fontReady, useBundledFont } from './fonts';
import { type Box, findPhraseRanges, type PhraseRange, splitPhrases, usePhraseBoxes } from './textLayout';
import { easeInCubic, easeOutBack, easeOutCubic } from './textMotion';

export type MorphMode = 'letters' | 'words';

export type MorphToken = {
  /** Exact source text of the token. */
  text: string;
  /** Normalized matching key (lowercased; words strip surrounding punctuation). */
  key: string;
  /** UTF-16 [start, end) offsets inside the full string. */
  start: number;
  end: number;
};

export type MorphMatch = {
  /** Index inside `fromTokens` and `toTokens`. */
  pairs: { from: number; to: number }[];
  /** Indices inside `fromTokens` that fade/scale out. */
  exit: number[];
  /** Indices inside `toTokens` that fade/scale in. */
  enter: number[];
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;
const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;

/** Normalize a word for matching while keeping pure punctuation tokens distinct. */
export function wordKey(text: string): string {
  const stripped = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return (stripped || text).toLowerCase();
}

/**
 * Splits text into non-whitespace tokens with UTF-16 ranges matching DOM Range offsets.
 * `letters` iterates Unicode code points so surrogate pairs are never split.
 */
export function tokenizeMorph(text: string, mode: MorphMode): MorphToken[] {
  const tokens: MorphToken[] = [];
  if (mode === 'words') {
    for (const m of text.matchAll(/\S+/gu)) {
      const token = m[0];
      const start = m.index;
      tokens.push({ text: token, key: wordKey(token), start, end: start + token.length });
    }
    return tokens;
  }
  let pos = 0;
  for (const ch of text) {
    if (!/\s/u.test(ch)) {
      tokens.push({ text: ch, key: ch.toLowerCase(), start: pos, end: pos + ch.length });
    }
    pos += ch.length;
  }
  return tokens;
}

/** Finds a contiguous occurrence of `needle` inside `haystack`, preferring exact-text and word-boundary matches. */
function findContiguous(
  needle: MorphToken[],
  haystack: MorphToken[],
  needleSource: string,
  haystackSource: string,
): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  let best = -1;
  let bestScore = -1;
  const isBoundary = (src: string, idx: number) =>
    idx < 0 || idx >= src.length || !/[\p{L}\p{N}]/u.test(src[idx] ?? '');
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    let exact = 0;
    for (let j = 0; j < needle.length; j++) {
      const a = needle[j] as MorphToken;
      const b = haystack[i + j] as MorphToken;
      if (a.key !== b.key) {
        ok = false;
        break;
      }
      if (a.text === b.text) exact++;
    }
    if (!ok) continue;
    const first = haystack[i] as MorphToken;
    const last = haystack[i + needle.length - 1] as MorphToken;
    const leftBound = isBoundary(haystackSource, first.start - 1);
    const rightBound = isBoundary(haystackSource, last.end);
    const srcLeft = isBoundary(needleSource, (needle[0] as MorphToken).start - 1);
    const srcRight = isBoundary(needleSource, (needle[needle.length - 1] as MorphToken).end);
    const boundaryScore = (leftBound && srcLeft ? 4 : 0) + (rightBound && srcRight ? 4 : 0);
    const score = boundaryScore + exact / needle.length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Matches shared tokens between `from` and `to`:
 * 1. Full contiguous run match first (prefers word boundaries and exact case), so "launch" stays locked to
 *    "launch." inside "Ready when you are: launch.".
 * 2. Weighted LCS (order-preserving, tiny bonus for exact text match).
 * 3. Remaining unmatched identical keys paired greedily (supports reordered words and anagrams like
 *    "listen" -> "silent"), preferring exact text and closest normalized position.
 */
export function matchMorphTokens(
  from: MorphToken[],
  to: MorphToken[],
  fromSource = '',
  toSource = '',
): MorphMatch {
  const fromUsed = new Set<number>();
  const toUsed = new Set<number>();
  const pairs: { from: number; to: number }[] = [];

  const fromInTo = findContiguous(from, to, fromSource, toSource);
  if (fromInTo !== -1) {
    for (let i = 0; i < from.length; i++) {
      pairs.push({ from: i, to: fromInTo + i });
      fromUsed.add(i);
      toUsed.add(fromInTo + i);
    }
  } else {
    const toInFrom = findContiguous(to, from, toSource, fromSource);
    if (toInFrom !== -1) {
      for (let j = 0; j < to.length; j++) {
        pairs.push({ from: toInFrom + j, to: j });
        fromUsed.add(toInFrom + j);
        toUsed.add(j);
      }
    } else if (from.length > 0 && to.length > 0) {
      // Weighted LCS (back-to-front DP so ties pick earlier exact matches cleanly).
      const m = from.length;
      const n = to.length;
      const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
      for (let i = m - 1; i >= 0; i--) {
        const a = from[i] as MorphToken;
        const row = dp[i] as Float64Array;
        const nextRow = dp[i + 1] as Float64Array;
        for (let j = n - 1; j >= 0; j--) {
          const b = to[j] as MorphToken;
          if (a.key === b.key) {
            const bonus = a.text === b.text ? 0.01 : 0;
            row[j] = Math.max(
              (nextRow[j + 1] as number) + 1 + bonus,
              nextRow[j] as number,
              row[j + 1] as number,
            );
          } else {
            row[j] = Math.max(nextRow[j] as number, row[j + 1] as number);
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        const a = from[i] as MorphToken;
        const b = to[j] as MorphToken;
        const bonus = a.key === b.key ? (a.text === b.text ? 0.01 : 0) : -1;
        if (
          a.key === b.key &&
          Math.abs(
            ((dp[i] as Float64Array)[j] as number) -
              (((dp[i + 1] as Float64Array)[j + 1] as number) + 1 + bonus),
          ) < 1e-6
        ) {
          pairs.push({ from: i, to: j });
          fromUsed.add(i);
          toUsed.add(j);
          i++;
          j++;
        } else if (((dp[i + 1] as Float64Array)[j] as number) >= ((dp[i] as Float64Array)[j + 1] as number)) {
          i++;
        } else {
          j++;
        }
      }

      // Match any remaining identical keys (reordered words / anagrams).
      for (let fi = 0; fi < m; fi++) {
        if (fromUsed.has(fi)) continue;
        const a = from[fi] as MorphToken;
        const fn = m > 1 ? fi / (m - 1) : 0.5;
        let bestJ = -1;
        let bestCost = Number.POSITIVE_INFINITY;
        for (let tj = 0; tj < n; tj++) {
          if (toUsed.has(tj)) continue;
          const b = to[tj] as MorphToken;
          if (a.key !== b.key) continue;
          const tn = n > 1 ? tj / (n - 1) : 0.5;
          const cost = Math.abs(fn - tn) + (a.text === b.text ? 0 : 0.5);
          if (cost < bestCost) {
            bestCost = cost;
            bestJ = tj;
          }
        }
        if (bestJ !== -1) {
          pairs.push({ from: fi, to: bestJ });
          fromUsed.add(fi);
          toUsed.add(bestJ);
        }
      }
    }
  }

  pairs.sort((a, b) => a.to - b.to || a.from - b.from);
  const exit: number[] = [];
  for (let i = 0; i < from.length; i++) if (!fromUsed.has(i)) exit.push(i);
  const enter: number[] = [];
  for (let j = 0; j < to.length; j++) if (!toUsed.has(j)) enter.push(j);
  return { pairs, exit, enter };
}

/** Normalized linear progress in [0, 1] for unit `index`. */
export function morphProgress(
  frame: number,
  morphStart: number,
  morphFrames: number,
  stagger: number,
  index: number,
): number {
  const dur = Math.max(1, morphFrames);
  const delay = Math.max(0, stagger) * Math.max(0, index);
  return clamp01((frame - morphStart - delay) / dur);
}

/** Frame when the last staggered letter or word finishes morphing. */
export function morphEndFrame(
  morphStart: number,
  morphFrames: number,
  stagger: number,
  fromCount: number,
  toCount: number,
): number {
  const maxIndex = Math.max(0, fromCount - 1, toCount - 1);
  return morphStart + maxIndex * Math.max(0, stagger) + Math.max(1, morphFrames);
}

function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!m?.[1]) return null;
  const v = Number.parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Interpolates between two `#rrggbb` colours; falls back to switching at midpoint for other strings. */
export function lerpColor(from: string, to: string, t: number): string {
  const x = clamp01(t);
  if (x <= 0) return from;
  if (x >= 1) return to;
  const a = parseHex(from);
  const b = parseHex(to);
  if (!a || !b) return x < 0.5 ? from : to;
  const ch = (i: 0 | 1 | 2) => Math.round(lerp(a[i], b[i], x));
  return `rgb(${ch(0)}, ${ch(1)}, ${ch(2)})`;
}

/** Builds a vertical midpoint from measured per-line boxes of the full string. */
export function contentMidY(fullBoxes: Box[]): number {
  if (fullBoxes.length === 0) return 0;
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const b of fullBoxes) {
    top = Math.min(top, b.y);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return Number.isFinite(top) && Number.isFinite(bottom) ? (top + bottom) / 2 : 0;
}

/** Splits `text` (at `offset` inside the full string) into base vs highlighted pieces. */
function highlightPieces(
  text: string,
  offset: number,
  ranges: PhraseRange[],
  baseColor: string,
  highlightColor: string,
): { text: string; color: string }[] {
  const end = offset + text.length;
  const overlapping = ranges.filter((r) => r.start < end && r.end > offset);
  if (overlapping.length === 0) return [{ text, color: baseColor }];
  const pieces: { text: string; color: string }[] = [];
  let cursor = offset;
  for (const r of overlapping) {
    const a = Math.max(cursor, r.start);
    const b = Math.min(end, r.end);
    if (a > cursor) pieces.push({ text: text.slice(cursor - offset, a - offset), color: baseColor });
    if (b > a) pieces.push({ text: text.slice(a - offset, b - offset), color: highlightColor });
    cursor = Math.max(cursor, b);
  }
  if (cursor < end) pieces.push({ text: text.slice(cursor - offset), color: baseColor });
  return pieces;
}

function renderHighlightedText(
  text: string,
  ranges: PhraseRange[],
  baseColor: string,
  highlightColor: string,
) {
  const pieces = highlightPieces(text, 0, ranges, baseColor, highlightColor);
  if (pieces.length === 1) {
    const only = pieces[0] as { text: string; color: string };
    return <span style={{ color: only.color }}>{only.text}</span>;
  }
  return (
    <>
      {pieces.map((p, i) => (
        <span key={i} style={{ color: p.color }}>
          {p.text}
        </span>
      ))}
    </>
  );
}

/** Picks the first measured box for a token, falling back cleanly if empty. */
function firstBox(boxes: Box[] | undefined): Box | null {
  return boxes && boxes.length > 0 ? (boxes[0] as Box) : null;
}

/**
 * Pure per-token transform calculation exported for unit testing and shared by rendering.
 */
export function tokenMotion(
  kind: 'pair' | 'exit' | 'enter',
  p: number,
  fromBox: Box | null,
  toBox: Box | null,
  overshoot: number,
  fontSize: number,
) {
  if (kind === 'pair') {
    const f = fromBox ?? toBox ?? { x: 0, y: 0, width: 0, height: 0 };
    const t = toBox ?? fromBox ?? { x: 0, y: 0, width: 0, height: 0 };
    const pos = easeOutBack(p, overshoot);
    return {
      x: lerp(f.x, t.x, pos),
      y: lerp(f.y, t.y, pos),
      scale: 1,
      opacity: 1,
      colorT: easeOutCubic(p),
      swapT: easeOutCubic(clamp01((p - 0.15) / 0.7)),
    };
  }
  if (kind === 'exit') {
    const f = fromBox ?? { x: 0, y: 0, width: 0, height: 0 };
    const outP = clamp01(p / 0.48);
    const e = easeInCubic(outP);
    return {
      x: f.x,
      y: f.y - e * fontSize * 0.14,
      scale: lerp(1, 0.72, e),
      opacity: 1 - easeOutCubic(outP),
      colorT: 0,
      swapT: 0,
    };
  }
  const t = toBox ?? { x: 0, y: 0, width: 0, height: 0 };
  const inP = clamp01((p - 0.24) / 0.76);
  const pos = easeOutBack(inP, overshoot);
  return {
    x: t.x,
    y: t.y + (1 - pos) * fontSize * 0.14,
    scale: Math.max(0, lerp(0.72, 1, pos)),
    opacity: easeOutCubic(clamp01(inP * 1.4)),
    colorT: 1,
    swapT: 1,
  };
}

export function TextMorph({ frame, width, height, props }: MotionComponentProps) {
  const from = String(props.from ?? 'launch');
  const to = String(props.to ?? 'Ready when you are: launch.');
  const mode: MorphMode = String(props.mode ?? 'letters') === 'words' ? 'words' : 'letters';
  const morphStart = Math.max(0, num(props.morphStart, 20));
  const morphFrames = Math.max(1, num(props.morphFrames, 30));
  const stagger = Math.max(0, num(props.stagger, 1));
  const overshoot = Math.max(0, num(props.overshoot, 0.85));
  const fromColor = String(props.fromColor ?? '#ffffff');
  const toColor = String(props.toColor ?? '#ffffff');
  const highlight = String(props.highlight ?? '');
  const highlightColor = String(props.highlightColor ?? '#ffd166');
  const weight = num(props.fontWeight, 600);
  const fontSize = Math.max(8, num(props.fontSize, 96));
  const letterSpacing = num(props.letterSpacing, 0);
  const lineHeight = Math.max(0.8, num(props.lineHeight, 1.15));
  const align = String(props.align ?? 'center') as 'left' | 'center' | 'right';
  const offsetX = num(props.x, 0);
  const offsetY = num(props.y, 0);
  const padding = Math.max(0, num(props.padding, 64));
  const stack = useBundledFont(String(props.fontFamily ?? 'Figtree'), weight);

  const boxWidth = Math.max(1, width - padding * 2);
  const centerX = width / 2 + offsetX;
  const centerY = height / 2 + offsetY;

  const fromTokens = useMemo(() => tokenizeMorph(from, mode), [from, mode]);
  const toTokens = useMemo(() => tokenizeMorph(to, mode), [to, mode]);
  const match = useMemo(
    () => matchMorphTokens(fromTokens, toTokens, from, to),
    [fromTokens, toTokens, from, to],
  );
  const highlightRanges = useMemo(
    () =>
      findPhraseRanges(to, splitPhrases(highlight))
        .flat()
        .sort((a, b) => a.start - b.start),
    [to, highlight],
  );

  const fromRanges = useMemo<PhraseRange[]>(
    () => [{ start: 0, end: from.length }, ...fromTokens.map((t) => ({ start: t.start, end: t.end }))],
    [from.length, fromTokens],
  );
  const toRanges = useMemo<PhraseRange[]>(
    () => [{ start: 0, end: to.length }, ...toTokens.map((t) => ({ start: t.start, end: t.end }))],
    [to.length, toTokens],
  );

  const endFrame = morphEndFrame(morphStart, morphFrames, stagger, fromTokens.length, toTokens.length);
  const phase: 'from' | 'morph' | 'to' = frame < morphStart ? 'from' : frame >= endFrame ? 'to' : 'morph';

  const fromRef = useRef<HTMLDivElement>(null);
  const toRef = useRef<HTMLDivElement>(null);

  const layoutKey = [
    from,
    to,
    mode,
    fontReady(stack, weight),
    stack,
    weight,
    fontSize,
    letterSpacing,
    lineHeight,
    align,
    boxWidth,
  ].join('|');

  const needMeasure = phase === 'morph';
  const fromMeasured = usePhraseBoxes(fromRef, fromRanges, layoutKey, needMeasure && from.length > 0);
  const toMeasured = usePhraseBoxes(toRef, toRanges, layoutKey, needMeasure && to.length > 0);
  const hasBoxes =
    (from.length === 0 || fromMeasured.length === fromRanges.length) &&
    (to.length === 0 || toMeasured.length === toRanges.length);

  const textBlockStyle: CSSProperties = {
    fontFamily: stack,
    fontSize,
    fontWeight: weight,
    letterSpacing,
    lineHeight,
    textAlign: align,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    width: boxWidth,
  };

  const anchorStyle: CSSProperties = {
    position: 'absolute',
    left: centerX - boxWidth / 2,
    top: centerY,
    translate: '0 -50%',
  };

  const measureProbe = needMeasure ? (
    <>
      <div
        ref={fromRef}
        aria-hidden="true"
        style={{
          ...textBlockStyle,
          position: 'absolute',
          left: 0,
          top: 0,
          visibility: 'hidden',
          pointerEvents: 'none',
        }}
      >
        {from}
      </div>
      <div
        ref={toRef}
        aria-hidden="true"
        style={{
          ...textBlockStyle,
          position: 'absolute',
          left: 0,
          top: 0,
          visibility: 'hidden',
          pointerEvents: 'none',
        }}
      >
        {to}
      </div>
    </>
  ) : null;

  const fromMid = contentMidY(fromMeasured[0] ?? []);
  const toMid = contentMidY(toMeasured[0] ?? []);

  const boxAt = (measured: Box[][], mid: number, tokenIdx: number): Box | null => {
    const raw = firstBox(measured[tokenIdx + 1]);
    if (!raw) return null;
    return { x: raw.x, y: raw.y - mid, width: raw.width, height: raw.height };
  };

  // Fallback for SSR / pre-measurement frames during the morph window so a frame is never blank.
  const globalP = clamp01((frame - morphStart) / Math.max(1, endFrame - morphStart));

  return (
    <AbsoluteFill
      data-testid="text-morph-root"
      style={{
        background: props.transparent === false ? String(props.background ?? '#101014') : 'transparent',
        overflow: 'hidden',
      }}
    >
      {measureProbe}

      {phase === 'from' && (
        <div data-testid="text-morph-from" style={{ ...textBlockStyle, ...anchorStyle, color: fromColor }}>
          {from}
        </div>
      )}

      {phase === 'to' && (
        <div data-testid="text-morph-to" style={{ ...textBlockStyle, ...anchorStyle, color: toColor }}>
          {renderHighlightedText(to, highlightRanges, toColor, highlightColor)}
        </div>
      )}

      {phase === 'morph' && !hasBoxes && (
        <>
          <div
            data-testid="text-morph-from"
            style={{
              ...textBlockStyle,
              ...anchorStyle,
              color: fromColor,
              opacity: r3(1 - easeOutCubic(globalP)),
            }}
          >
            {from}
          </div>
          <div
            data-testid="text-morph-to"
            style={{
              ...textBlockStyle,
              ...anchorStyle,
              color: toColor,
              opacity: r3(easeOutCubic(globalP)),
            }}
          >
            {renderHighlightedText(to, highlightRanges, toColor, highlightColor)}
          </div>
        </>
      )}

      {phase === 'morph' && hasBoxes && (
        <div
          data-testid="text-morph-stage"
          style={{
            position: 'absolute',
            left: centerX - boxWidth / 2,
            top: centerY,
            width: boxWidth,
            height: 0,
            fontFamily: stack,
            fontSize,
            fontWeight: weight,
            letterSpacing,
            whiteSpace: 'pre',
          }}
        >
          {match.exit.map((fi) => {
            const tok = fromTokens[fi] as MorphToken;
            const fb = boxAt(fromMeasured, fromMid, fi);
            if (!fb) return null;
            const p = morphProgress(frame, morphStart, morphFrames, stagger, fi);
            const m = tokenMotion('exit', p, fb, null, overshoot, fontSize);
            if (m.opacity <= 0.002) return null;
            return (
              <span
                key={`exit-${fi}`}
                data-testid="morph-exit"
                style={{
                  position: 'absolute',
                  left: r2(m.x),
                  top: r2(m.y),
                  height: r2(fb.height),
                  lineHeight: `${r2(fb.height)}px`,
                  color: fromColor,
                  opacity: r3(m.opacity),
                  transform: `scale(${r3(m.scale)})`,
                  transformOrigin: 'center center',
                }}
              >
                {tok.text}
              </span>
            );
          })}

          {match.enter.map((ti) => {
            const tok = toTokens[ti] as MorphToken;
            const tb = boxAt(toMeasured, toMid, ti);
            if (!tb) return null;
            const p = morphProgress(frame, morphStart, morphFrames, stagger, ti);
            const m = tokenMotion('enter', p, null, tb, overshoot, fontSize);
            if (m.opacity <= 0.002) return null;
            const pieces = highlightPieces(tok.text, tok.start, highlightRanges, toColor, highlightColor);
            return (
              <span
                key={`enter-${ti}`}
                data-testid="morph-enter"
                style={{
                  position: 'absolute',
                  left: r2(m.x),
                  top: r2(m.y),
                  height: r2(tb.height),
                  lineHeight: `${r2(tb.height)}px`,
                  opacity: r3(m.opacity),
                  transform: `scale(${r3(m.scale)})`,
                  transformOrigin: 'center center',
                }}
              >
                {pieces.map((pc, idx) => (
                  <span key={idx} style={{ color: pc.color }}>
                    {pc.text}
                  </span>
                ))}
              </span>
            );
          })}

          {(() => {
            // Keep contiguous matched runs (like "launch" inside a sentence) gliding together cleanly
            // instead of bunching one letter over the next mid-flight.
            const sortedByFrom = [...match.pairs].sort((a, b) => a.from - b.from);
            const runStart = new Map<number, number>();
            let prevF = -2;
            let prevT = -2;
            let groupStart = 0;
            for (const pair of sortedByFrom) {
              if (pair.from !== prevF + 1 || pair.to !== prevT + 1) groupStart = pair.from;
              runStart.set(pair.from, groupStart);
              prevF = pair.from;
              prevT = pair.to;
            }
            return match.pairs.map(({ from: fi, to: ti }) => {
              const fTok = fromTokens[fi] as MorphToken;
              const tTok = toTokens[ti] as MorphToken;
              const fb = boxAt(fromMeasured, fromMid, fi);
              const tb = boxAt(toMeasured, toMid, ti);
              if (!fb && !tb) return null;
              const p = morphProgress(frame, morphStart, morphFrames, stagger, runStart.get(fi) ?? fi);
              const m = tokenMotion('pair', p, fb, tb, overshoot, fontSize);
              const h = (tb ?? fb)?.height ?? fontSize;
              const exact = fTok.text === tTok.text;
              const pieces = highlightPieces(tTok.text, tTok.start, highlightRanges, toColor, highlightColor);
              if (exact) {
                return (
                  <span
                    key={`pair-${fi}-${ti}`}
                    data-testid="morph-pair"
                    style={{
                      position: 'absolute',
                      left: r2(m.x),
                      top: r2(m.y),
                      height: r2(h),
                      lineHeight: `${r2(h)}px`,
                      opacity: 1,
                    }}
                  >
                    {pieces.map((pc, idx) => (
                      <span key={idx} style={{ color: lerpColor(fromColor, pc.color, m.colorT) }}>
                        {pc.text}
                      </span>
                    ))}
                  </span>
                );
              }
              return (
                <span
                  key={`pair-${fi}-${ti}`}
                  data-testid="morph-pair"
                  style={{
                    position: 'absolute',
                    left: r2(m.x),
                    top: r2(m.y),
                    height: r2(h),
                    lineHeight: `${r2(h)}px`,
                  }}
                >
                  <span
                    style={{
                      color: lerpColor(fromColor, pieces[0]?.color ?? toColor, m.colorT),
                      opacity: r3(1 - m.swapT),
                    }}
                  >
                    {fTok.text}
                  </span>
                  <span
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      opacity: r3(m.swapT),
                    }}
                  >
                    {pieces.map((pc, idx) => (
                      <span key={idx} style={{ color: lerpColor(fromColor, pc.color, m.colorT) }}>
                        {pc.text}
                      </span>
                    ))}
                  </span>
                </span>
              );
            });
          })()}
        </div>
      )}
    </AbsoluteFill>
  );
}
