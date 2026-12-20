/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useState } from 'react';
import { Img } from 'remotion';
import { type Box, findPhraseRanges, type PhraseRange, splitPhrases, usePhraseBoxes } from './textLayout';
import {
  combine,
  type EnterMove,
  emphasisFactor,
  enterPlan,
  enterState,
  exitState,
  type MotionConfig,
  NEUTRAL,
  tokenize,
  unitProgress,
} from './textMotion';

// Word-anchored effects for the typeText template. Every function of the frame is pure: no timers, no Date,
// no Math.random. Glyph positions come from the measured word boxes (textLayout), so the effects follow the
// actual words at any font, size and alignment.

export type FxKind = 'glitch' | 'shimmer' | 'bounceDot';

export type WordFxConfig = {
  kind: FxKind;
  color: string;
  intensity: number;
  start: number;
  frames: number;
  repeat: number;
  hops: number;
  seed: number;
};

/** Reads the fx fields. Returns null when the effect is `none` (or unknown). `minStart` delays the start. */
export function wordFxConfig(props: Record<string, unknown>, minStart = 0): WordFxConfig | null {
  const kind = String(props.fx ?? 'none');
  if (kind !== 'glitch' && kind !== 'shimmer' && kind !== 'bounceDot') return null;
  const num = (key: string, fallback: number) => {
    const n = Number(props[key]);
    return Number.isFinite(n) ? n : fallback;
  };
  const intensity = Math.min(1, Math.max(0, num('fxIntensity', 0.8)));
  // Zero intensity means invisible: no overlay and the base text stays untouched.
  if (intensity <= 0) return null;
  return {
    kind,
    color: String(props.fxColor ?? '#7dd3fc'),
    intensity,
    start: Math.max(num('fxStart', 20), minStart),
    frames: Math.max(1, Math.round(num('fxFrames', 24))),
    repeat: Math.max(0, Math.round(num('fxRepeat', 0))),
    hops: Math.max(1, Math.round(num('fxHops', 4))),
    seed: num('fxSeed', 11),
  };
}

/** Phrases that get the effect: `fxWords`, or the highlight list when it is empty. */
export function fxPhrases(props: Record<string, unknown>, fallback: string[]): string[] {
  const own = splitPhrases(String(props.fxWords ?? ''));
  return own.length > 0 ? own : fallback;
}

/** Deterministic hash of (seed, n) in [0, 1). */
export function hash01(seed: number, n: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(n | 0, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export type FxRun = {
  /** Frame inside the current run, 0-based. */
  local: number;
  /** Which repetition this is (0 for the first). */
  cycle: number;
  /** Progress in (0, 1]; exactly 1 on the last frame of the run. */
  t: number;
};

/** The running effect at `frame`, or null before the start, between repeats and after a single run. */
export function fxRun(frame: number, cfg: Pick<WordFxConfig, 'start' | 'frames' | 'repeat'>): FxRun | null {
  if (frame < cfg.start) return null;
  const since = frame - cfg.start;
  const cycle = cfg.repeat > 0 ? Math.floor(since / cfg.repeat) : 0;
  const local = since - cycle * cfg.repeat;
  if (local >= cfg.frames) return null;
  return { local, cycle, t: (local + 1) / cfg.frames };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const r2 = (n: number) => Math.round(n * 100) / 100 || 0;

// ---------------------------------------------------------------------------------------------- glitch

export type GlitchSegment = { from: number; to: number; dx: number };
export type GlitchState = {
  strength: number;
  /** Horizontal bands covering [0, 1] of the word height; some are shifted by `dx` pixels. */
  segments: GlitchSegment[];
  /** Pixel distance of the red (left) and cyan (right) ghosts. */
  split: number;
  jitterX: number;
  jitterY: number;
  /** Fraction of the word height of the strike line, or null when it is off this frame. */
  strikeY: number | null;
};

/** Glitch parameters for a word `h` pixels tall. Zero strength on the last frame, so the word ends clean. */
export function glitchState(
  run: FxRun,
  cfg: Pick<WordFxConfig, 'intensity' | 'seed'>,
  h: number,
): GlitchState {
  const env = 1 - (2 * run.t - 1) ** 2;
  const seed = cfg.seed + run.cycle * 101;
  const k = run.local;
  const strength = env * (0.35 + 0.65 * hash01(seed, k * 7 + 1)) * cfg.intensity;
  const count = 2 + Math.floor(hash01(seed, k * 7 + 2) * 3);
  const slices = Array.from({ length: count }, (_, i) => {
    const y0 = hash01(seed, k * 13 + i * 3 + 3) * 0.8;
    const to = Math.min(1, y0 + 0.08 + hash01(seed, k * 13 + i * 3 + 4) * 0.22);
    const dx = (hash01(seed, k * 13 + i * 3 + 5) - 0.5) * 2 * strength * 0.45 * h;
    return { from: y0, to, dx };
  }).sort((a, b) => a.from - b.from);
  const segments: GlitchSegment[] = [];
  let cursor = 0;
  for (const s of slices) {
    const from = Math.max(s.from, cursor);
    if (s.to <= from) continue;
    if (from > cursor) segments.push({ from: cursor, to: from, dx: 0 });
    segments.push({ from, to: s.to, dx: r2(s.dx) });
    cursor = s.to;
  }
  if (cursor < 1) segments.push({ from: cursor, to: 1, dx: 0 });
  const jitterOn = hash01(seed, k * 7 + 4) < 0.5;
  const strikeOn = hash01(seed, k * 7 + 5) < 0.25 + 0.6 * env;
  return {
    strength,
    segments,
    split: r2(strength * 0.09 * h * (hash01(seed, k * 7 + 6) > 0.5 ? 1 : -1)),
    jitterX: jitterOn ? r2((hash01(seed, k * 7 + 8) - 0.5) * 2 * strength * 0.08 * h) : 0,
    jitterY: jitterOn ? r2((hash01(seed, k * 7 + 9) - 0.5) * 2 * strength * 0.03 * h) : 0,
    strikeY: strikeOn && strength > 0.02 ? 0.2 + 0.6 * hash01(seed, k * 7 + 10) : null,
  };
}

// ---------------------------------------------------------------------------------------------- shimmer

/** Half width and centre of the light band for a word spanning [x0, x1]; the band starts and ends outside it. */
export function shimmerBand(t: number, x0: number, x1: number, h: number) {
  const half = Math.max(h * 0.9, (x1 - x0) * 0.18);
  const reach = half * 1.8;
  return { half, centre: lerp(x0 - reach, x1 + reach, easeInOut(clamp01(t))) };
}

/** Vertical displacement in pixels of a letter centred at `cx` while the band is at `centre` (up is negative). */
export function shimmerWave(cx: number, centre: number, half: number, h: number, intensity: number): number {
  const d = (cx - centre) / half;
  return -intensity * 0.14 * h * Math.exp(-2 * d * d) * Math.cos(2.2 * d);
}

// ---------------------------------------------------------------------------------------------- bounce dot

export type DotPoint = { x: number; y: number };
export type DotState = { x: number; y: number; scaleX: number; scaleY: number; opacity: number };

/** Index of the letter the dot lands on in hop `hop` (0-based) of `hops`, spread evenly from first to last. */
export function landingIndex(hop: number, hops: number, letters: number): number {
  if (letters <= 1) return 0;
  return hops <= 1 ? letters - 1 : Math.round((hop * (letters - 1)) / (hops - 1));
}

/**
 * The dot's contact point (its bottom) and squash and stretch at progress `t` in (0, 1]. `points` are the landing
 * spots on the letters, left to right; `arc` is the hop height in pixels. The first hop drops in from above.
 */
export function dotState(
  t: number,
  hops: number,
  points: DotPoint[],
  arc: number,
  intensity: number,
): DotState | null {
  if (points.length === 0) return null;
  const total = clamp01(t) * hops;
  const hop = Math.min(hops - 1, Math.floor(total));
  const s = total - hop;
  const to = points[landingIndex(hop, hops, points.length)] ?? { x: 0, y: 0 };
  let x: number;
  let y: number;
  if (hop === 0) {
    x = to.x;
    y = lerp(to.y - arc * 1.8, to.y, s * s);
  } else {
    const from = points[landingIndex(hop - 1, hops, points.length)] ?? to;
    x = lerp(from.x, to.x, s);
    y = lerp(from.y, to.y, s) - arc * 4 * s * (1 - s);
  }
  const landing = Math.max(0, 1 - (1 - s) * 6);
  const takeoff = hop > 0 ? Math.max(0, 1 - s * 6) : 0;
  const squash = Math.max(landing, takeoff);
  const air = Math.sin(Math.PI * s) * (1 - squash);
  const scaleY = 1 - 0.38 * intensity * squash + 0.3 * intensity * air;
  const scaleX = 1 + 0.3 * intensity * squash - 0.12 * intensity * air;
  const opacity = Math.min(1, t / 0.1, (1 - t) / 0.12 + 0.0001);
  return { x: r2(x), y: r2(y), scaleX: r2(scaleX), scaleY: r2(scaleY), opacity: r2(clamp01(opacity)) };
}

// ---------------------------------------------------------------------------------------------- colours

const hexRgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? Number.parseInt(m[1] ?? 'ffffff', 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgba = (hex: string, alpha: number) => {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp01(alpha))})`;
};
export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexRgb(a);
  const [br, bg, bb] = hexRgb(b);
  const c = (x: number, y: number) =>
    Math.round(lerp(x, y, clamp01(t)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(ar, br)}${c(ag, bg)}${c(ab, bb)}`;
}

// ---------------------------------------------------------------------------------------------- highlight parts

export type HighlightGroup = { terms: string[]; color: string };
export type HighlightPart = { text: string; start: number; color: string; matched: boolean };

const esc = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits `text` at the highlight terms. Returns null when nothing is highlighted. Offsets index into `text`. */
export function highlightParts(
  text: string,
  groups: HighlightGroup[],
  active: boolean,
  base: string,
): HighlightPart[] | null {
  const all = groups.flatMap((g) => g.terms).filter(Boolean);
  if (!active || all.length === 0) return null;
  const pattern = [...new Set(all)]
    .sort((a, b) => b.length - a.length)
    .map(esc)
    .join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, 'gu');
  let start = 0;
  return text.split(re).map((part, i) => {
    const out = {
      text: part,
      start,
      matched: i % 2 === 1,
      color: groups.find((g) => g.terms.includes(part))?.color ?? base,
    };
    start += part.length;
    return out;
  });
}

export type Piece = { text: string; color: string | undefined; hidden: boolean; key: string };

/** Cuts parts (or the whole text) at the edges of the hidden ranges. `offset` is the index of `text[0]`. */
export function cutPieces(
  text: string,
  parts: HighlightPart[] | null,
  hide: PhraseRange[],
  offset: number,
): Piece[] {
  const source = parts ?? [{ text, start: 0, color: '', matched: false }];
  const pieces: Piece[] = [];
  for (const part of source) {
    const a = offset + part.start;
    const b = a + part.text.length;
    const cuts = [
      ...new Set([a, b, ...hide.flatMap((r) => [r.start, r.end]).filter((n) => n > a && n < b)]),
    ].sort((x, y) => x - y);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const from = cuts[i] ?? a;
      const to = cuts[i + 1] ?? b;
      pieces.push({
        text: part.text.slice(from - a, to - a),
        color: parts ? part.color : undefined,
        hidden: hide.some((r) => from >= r.start && to <= r.end),
        key: `${from}`,
      });
    }
    if (part.text.length === 0)
      pieces.push({ text: '', color: parts ? part.color : undefined, hidden: false, key: `e${a}` });
  }
  return pieces;
}

// ---------------------------------------------------------------------------------------------- fill

export type FillKind = 'color' | 'gradient' | 'image';
export type FillConfig = {
  kind: FillKind;
  /** True when the plain `gradient` switch is on, which the text style already handles. */
  legacyGradient: boolean;
  from: string;
  to: string;
  color: string;
  url: string;
  scale: number;
  x: number;
  y: number;
};

export function fillConfig(props: Record<string, unknown>, assetUrls?: Record<string, string>): FillConfig {
  const mode = String(props.fill ?? 'color');
  const url = assetUrls?.[String(props.fillImage ?? '')] ?? '';
  const legacyGradient = Boolean(props.gradient);
  const kind: FillKind =
    mode === 'image' && url ? 'image' : mode === 'gradient' || legacyGradient ? 'gradient' : 'color';
  const num = (key: string, fallback: number) => {
    const n = Number(props[key]);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    kind,
    legacyGradient,
    from: String(props.gradientFrom ?? '#7c3aed'),
    to: String(props.gradientTo ?? '#06b6d4'),
    color: String(props.color ?? '#ffffff'),
    url,
    scale: Math.max(1, num('fillImageScale', 1)),
    x: num('fillImageX', 0),
    y: num('fillImageY', 0),
  };
}

export type ImageGeometry = { w: number; h: number; ox: number; oy: number };

/** Size and offset (px, from the block's top-left) of a picture that covers a `boxW` x `boxH` block. */
export function coverGeometry(
  boxW: number,
  boxH: number,
  natW: number,
  natH: number,
  scale: number,
  panX: number,
  panY: number,
): ImageGeometry {
  const base = Math.max(boxW / natW, boxH / natH) * Math.max(1, scale);
  const w = natW * base;
  const h = natH * base;
  return {
    w: r2(w),
    h: r2(h),
    ox: r2((boxW - w) * (0.5 + Math.min(100, Math.max(-100, panX)) / 200)),
    oy: r2((boxH - h) * (0.5 + Math.min(100, Math.max(-100, panY)) / 200)),
  };
}

const CLIP_TEXT = { backgroundClip: 'text', WebkitBackgroundClip: 'text' } as const;
const cssUrl = (url: string) => `url(${JSON.stringify(url)})`;

type Size = { w: number; h: number };

/** Text-style overrides for the whole block when the fill is not the plain colour or the legacy gradient. */
function blockFill(fill: FillConfig, geo: ImageGeometry | null): CSSProperties | null {
  if (fill.kind === 'image') {
    return {
      color: 'transparent',
      backgroundImage: cssUrl(fill.url),
      backgroundRepeat: 'no-repeat',
      backgroundSize: geo ? `${geo.w}px ${geo.h}px` : 'cover',
      backgroundPosition: geo ? `${geo.ox}px ${geo.oy}px` : `${50 + fill.x / 2}% ${50 + fill.y / 2}%`,
      ...CLIP_TEXT,
    };
  }
  if (fill.kind === 'gradient' && !fill.legacyGradient) {
    return {
      color: 'transparent',
      backgroundImage: `linear-gradient(90deg, ${fill.from}, ${fill.to})`,
      ...CLIP_TEXT,
    };
  }
  return null;
}

type Glyph = {
  /** One grapheme cluster (an emoji or a letter with its marks stays whole). */
  ch: string;
  box: Box;
  color: string | null;
  /** Opacity and scale (x, y) this glyph has from enter, exit, emphasis and the word reveal. */
  opacity: number;
  sx: number;
  sy: number;
};
type Occurrence = {
  range: PhraseRange;
  glyphs: Glyph[];
  bbox: Box;
  /** Mean glyph opacity, for the parts that are not glyphs (strike line, dot). */
  opacity: number;
};

/** The paint of one overlay glyph, matching what the block fill paints at the same spot. */
function glyphPaint(
  g: Glyph,
  fill: FillConfig,
  size: Size,
  geo: ImageGeometry | null,
  override?: string,
  origin: { x: number; y: number } = { x: 0, y: 0 },
): CSSProperties {
  if (override) return { color: override };
  if (g.color) return { color: g.color };
  if (fill.kind === 'gradient') {
    return {
      color: 'transparent',
      backgroundImage: `linear-gradient(90deg, ${fill.from}, ${fill.to})`,
      backgroundSize: `${size.w}px ${size.h}px`,
      backgroundPosition: `${r2(-g.box.x)}px ${r2(-g.box.y)}px`,
      backgroundRepeat: 'no-repeat',
      ...CLIP_TEXT,
    };
  }
  if (fill.kind === 'image' && geo) {
    return {
      color: 'transparent',
      backgroundImage: cssUrl(fill.url),
      backgroundSize: `${geo.w}px ${geo.h}px`,
      backgroundPosition: `${r2(geo.ox - (g.box.x - origin.x))}px ${r2(geo.oy - (g.box.y - origin.y))}px`,
      backgroundRepeat: 'no-repeat',
      ...CLIP_TEXT,
    };
  }
  return { color: fill.color };
}

// ---------------------------------------------------------------------------------------------- layers

type LayerBase = {
  occ: Occurrence;
  fill: FillConfig;
  size: Size;
  geo: ImageGeometry | null;
  origin?: { x: number; y: number };
};

const bboxStyle = (b: Box): CSSProperties => ({
  position: 'absolute',
  left: r2(b.x),
  top: r2(b.y),
  width: r2(b.width),
  height: r2(b.height),
});

function GlyphSpans({
  occ,
  fill,
  size,
  geo,
  origin,
  override,
  dy,
  paint,
}: LayerBase & {
  override?: string;
  dy?: (g: Glyph) => number;
  paint?: (g: Glyph) => CSSProperties;
}) {
  return (
    <>
      {occ.glyphs.map((g, i) => {
        const y = dy ? dy(g) : 0;
        return (
          <span
            key={i}
            style={{
              position: 'absolute',
              left: r2(g.box.x - occ.bbox.x),
              top: r2(g.box.y - occ.bbox.y + y),
              width: r2(g.box.width),
              height: r2(g.box.height),
              lineHeight: `${r2(g.box.height)}px`,
              whiteSpace: 'pre',
              fontSize: g.sy === 1 ? undefined : `${r2(g.sy)}em`,
              opacity: g.opacity === 1 ? undefined : g.opacity,
              transform: Math.abs(g.sx / g.sy - 1) > 0.01 ? `scale(${r2(g.sx / g.sy)}, 1)` : undefined,
              ...(paint ? paint(g) : glyphPaint(g, fill, size, geo, override, origin)),
            }}
          >
            {g.ch}
          </span>
        );
      })}
    </>
  );
}

function GlitchOverlay({ occ, run, cfg, ...rest }: LayerBase & { run: FxRun; cfg: WordFxConfig }) {
  const h = occ.bbox.height;
  const st = glitchState(run, cfg, h);
  const th = Math.max(2, h * 0.045);
  const reach = 2000;
  return (
    <div data-testid="word-fx-glitch" style={{ position: 'absolute', left: 0, top: 0 }}>
      {Math.abs(st.split) > 0.05 && (
        <>
          <div style={{ ...bboxStyle(occ.bbox), transform: `translate(${-st.split}px, 0)`, opacity: 0.8 }}>
            <GlyphSpans occ={occ} {...rest} override="#ff2a55" />
          </div>
          <div style={{ ...bboxStyle(occ.bbox), transform: `translate(${st.split}px, 0)`, opacity: 0.8 }}>
            <GlyphSpans occ={occ} {...rest} override="#18e6ff" />
          </div>
        </>
      )}
      {st.segments.map((seg, i) => (
        <div
          key={i}
          data-testid="word-fx-slice"
          style={{
            ...bboxStyle(occ.bbox),
            clipPath: `inset(${i === 0 ? -h : r2(seg.from * h)}px -${reach}px ${seg.to >= 1 ? -h : r2((1 - seg.to) * h)}px -${reach}px)`,
            transform: `translate(${r2(seg.dx + st.jitterX)}px, ${st.jitterY}px)`,
          }}
        >
          <GlyphSpans occ={occ} {...rest} />
        </div>
      ))}
      {st.strikeY !== null && (
        <div
          data-testid="word-fx-strike"
          style={{
            position: 'absolute',
            left: r2(occ.bbox.x - occ.bbox.width * 0.06 + st.jitterX),
            top: r2(occ.bbox.y + st.strikeY * h - th / 2),
            width: r2(occ.bbox.width * 1.12),
            height: r2(th),
            background: cfg.color,
            boxShadow: `0 0 ${r2(th * 3)}px ${rgba(cfg.color, 0.9)}`,
            opacity: r2(clamp01(0.5 + st.strength) * occ.opacity),
          }}
        />
      )}
    </div>
  );
}

function ShimmerOverlay({ occ, run, cfg, ...rest }: LayerBase & { run: FxRun; cfg: WordFxConfig }) {
  const { half, centre } = shimmerBand(run.t, occ.bbox.x, occ.bbox.x + occ.bbox.width, occ.bbox.height);
  const wave = (g: Glyph) =>
    shimmerWave(g.box.x + g.box.width / 2, centre, half, g.box.height, cfg.intensity);
  const peak = 0.55 + 0.45 * cfg.intensity;
  return (
    <div data-testid="word-fx-shimmer" style={{ ...bboxStyle(occ.bbox) }}>
      <GlyphSpans occ={occ} {...rest} dy={wave} />
      <GlyphSpans
        occ={occ}
        {...rest}
        dy={wave}
        paint={(g) => {
          const a = centre - half - g.box.x;
          return {
            color: 'transparent',
            backgroundImage: `linear-gradient(90deg, ${rgba(cfg.color, 0)} ${r2(a)}px, ${rgba(cfg.color, peak)} ${r2(a + half)}px, ${rgba(cfg.color, 0)} ${r2(a + half * 2)}px)`,
            backgroundRepeat: 'no-repeat',
            ...CLIP_TEXT,
          };
        }}
      />
    </div>
  );
}

function DotOverlay({ occ, run, cfg }: { occ: Occurrence; run: FxRun; cfg: WordFxConfig }) {
  const h = occ.bbox.height;
  const radius = Math.max(5, h * 0.11);
  const points = occ.glyphs.map((g) => ({
    x: g.box.x + g.box.width / 2,
    y: g.box.y + h * (/[A-Z0-9bdfhijklt]/.test(g.ch) ? 0.2 : 0.36),
  }));
  const dot = dotState(run.t, cfg.hops, points, h * 0.7, cfg.intensity);
  if (!dot) return null;
  return (
    <div
      data-testid="word-fx-dot"
      style={{
        position: 'absolute',
        left: r2(dot.x - radius),
        top: r2(dot.y - radius * 2),
        width: r2(radius * 2),
        height: r2(radius * 2),
        borderRadius: '50%',
        background: cfg.color,
        boxShadow: `0 0 ${r2(radius * 1.2)}px ${rgba(cfg.color, 0.6)}`,
        transformOrigin: '50% 100%',
        transform: `scale(${dot.scaleX}, ${dot.scaleY})`,
        opacity: r2(dot.opacity * occ.opacity),
      }}
    />
  );
}

// ---------------------------------------------------------------------------------------------- motion

/** What the choreography (enter, exit, emphasis) does to words, so the overlay can follow it. */
export type MotionInfo = {
  cfg: MotionConfig;
  fps: number;
  fontSize: number;
  /** `stagger` of the word-reveal mode when the legacy reveal runs (enter is inherit), else null. */
  legacyStagger: number | null;
};

export type CharMotion = { opacity: number; sx: number; sy: number };

/**
 * Opacity and scale of every UTF-16 unit of `text` at `frame`: the word's own enter, exit and word-reveal state
 * composed with its letter state and the emphasis size, exactly as `MotionText` nests its layers. Opacities and
 * scales multiply, so a letter inside an emphasised word keeps both. Rotation and blur are not followed; the
 * overlay sits at the words' measured (moved) boxes. Letters are indexed by code point, like `MotionText`.
 */
export function charMotion(text: string, frame: number, m: MotionInfo): CharMotion[] {
  const { cfg } = m;
  const out: CharMotion[] = Array.from({ length: text.length }, () => ({ opacity: 1, sx: 1, sy: 1 }));
  const tokens = tokenize(text);
  const plan = enterPlan(text, cfg);
  const words = tokens.filter((t) => !t.space).length;
  const letters = tokens.reduce((n, t) => n + (t.space ? 0 : Array.from(t.text).length), 0);
  const factor = emphasisFactor(frame, cfg);
  const enterAt = (unit: 'word' | 'letter', late: number, rank: number) => {
    if (cfg.enter === ('inherit' as EnterMove) || cfg.enterUnit !== unit) return NEUTRAL;
    return enterState(
      cfg.enter,
      unitProgress(frame, cfg.startFrame + late, rank, cfg.enterStagger, cfg.enterFrames),
      m.fontSize,
    );
  };
  const exitAt = (unit: 'word' | 'letter', index: number, count: number) => {
    if (cfg.exit === 'none' || cfg.exitUnit !== unit) return NEUTRAL;
    const mid = (count - 1) / 2;
    const rank = cfg.exit === 'spread' ? Math.max(0, Math.ceil(mid - Math.abs(index - mid))) : index;
    const t = unitProgress(frame, cfg.exitStart, rank, cfg.exitStagger, cfg.exitFrames);
    return exitState(cfg.exit, t, {
      index,
      count,
      distance: cfg.exitDistance,
      seed: cfg.seed,
      em: m.fontSize,
    });
  };
  const letterLayer = cfg.enterUnit === 'letter' || cfg.exitUnit === 'letter';
  let wordNo = 0;
  for (const tok of tokens) {
    if (tok.space) continue;
    const p = plan[wordNo];
    wordNo += 1;
    if (!p) continue;
    let word = combine(enterAt('word', p.late, p.wordRank), exitAt('word', tok.index, words));
    if (m.legacyStagger !== null && cfg.enter === ('inherit' as EnterMove)) {
      const t = unitProgress(frame, cfg.startFrame, tok.splitIndex, m.legacyStagger, m.fps * 0.35);
      word = combine(word, { ...NEUTRAL, opacity: t, y: 24 * (1 - t) });
    }
    const emphasis = p.emphasised ? factor : 1;
    let pos = tok.offset;
    Array.from(tok.text).forEach((ch, i) => {
      const letter = letterLayer
        ? combine(enterAt('letter', p.late, p.letterRank + i), exitAt('letter', tok.letterBase + i, letters))
        : NEUTRAL;
      const state = {
        opacity: r2(clamp01(word.opacity * letter.opacity)),
        sx: Math.max(0.01, word.scaleX * letter.scaleX * emphasis),
        sy: Math.max(0.01, word.scaleY * letter.scaleY * emphasis),
      };
      for (let u = 0; u < ch.length; u++) out[pos + u] = { ...state, sx: r2(state.sx), sy: r2(state.sy) };
      pos += ch.length;
    });
  }
  return out;
}

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/** Grapheme clusters of `s` with UTF-16 offsets shifted by `offset` (falls back to code points). */
export function graphemes(s: string, offset = 0): { start: number; end: number; ch: string }[] {
  const parts = segmenter
    ? Array.from(segmenter.segment(s), (g) => ({ at: g.index, ch: g.segment }))
    : (() => {
        let at = 0;
        return Array.from(s, (ch) => {
          const part = { at, ch };
          at += ch.length;
          return part;
        });
      })();
  return parts.map((g) => ({ start: offset + g.at, end: offset + g.at + g.ch.length, ch: g.ch }));
}

// ---------------------------------------------------------------------------------------------- hook

function useRootSize(ref: RefObject<HTMLElement | null>, key: string, enabled: boolean): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the layout inputs
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      setSize((prev) => (prev === null ? prev : null));
      return;
    }
    const next = { w: el.offsetWidth, h: el.offsetHeight };
    setSize((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next));
  }, [enabled, key, ref]);
  return size;
}

export type WordFxArgs = {
  props: Record<string, unknown>;
  frame: number;
  /** Characters of `text` that are visible now. */
  visible: number;
  text: string;
  measureRef: RefObject<HTMLDivElement | null>;
  layoutKey: string;
  groups: HighlightGroup[];
  activeHighlight: boolean;
  assetUrls?: Record<string, string>;
  /** How the words enter, exit, grow and reveal, so the overlay follows each glyph. Omit for static text. */
  motion?: MotionInfo;
  /** True when `MotionText` draws the words: pictures are then clipped per word instead of per block. */
  moving: boolean;
};

export type WordFxResult = {
  /** True while the full text must be laid out invisibly so measured boxes stay put. */
  stable: boolean;
  /** Ranges of the text drawn by the overlay instead of the base text. */
  hidden: PhraseRange[];
  layer: ReactNode;
  /** Replaces the block's colour and background for gradient and image fills, or null to keep the default. */
  fillStyle: CSSProperties | null;
  /** Per-word paint for the moving renderer (picture fill), or null. */
  wordFill: CSSProperties | null;
  /** Hidden image that holds the render until the fill picture has loaded. */
  probe: ReactNode;
};

const MAX_GLYPHS = 400;

export function useWordFx(a: WordFxArgs): WordFxResult {
  const cfg = wordFxConfig(a.props);
  const fill = fillConfig(a.props, a.assetUrls);
  const [nat, setNat] = useState<Size | null>(null);
  const termList = a.groups.flatMap((g) => g.terms);
  const phrases = cfg ? fxPhrases(a.props, termList) : [];
  const ranges: { range: PhraseRange; parts: { start: number; end: number; ch: string }[] }[] = [];
  let budget = MAX_GLYPHS;
  for (const r of findPhraseRanges(a.text, phrases)
    .flat()
    .sort((x, y) => x.start - y.start)) {
    const parts = graphemes(a.text.slice(r.start, r.end), r.start).filter((g) => !/^\s+$/.test(g.ch));
    if (parts.length > budget) break;
    budget -= parts.length;
    ranges.push({ range: r, parts });
  }
  const glyphRanges: PhraseRange[] = ranges.flatMap((r) =>
    r.parts.map((g) => ({ start: g.start, end: g.end })),
  );
  const wantsGlyphs = cfg !== null && glyphRanges.length > 0;
  const boxes = usePhraseBoxes(a.measureRef, glyphRanges, `${a.layoutKey}|fx`, wantsGlyphs);
  const imageFill = fill.kind === 'image';
  const size = useRootSize(a.measureRef, a.layoutKey, wantsGlyphs || imageFill);
  const geo =
    imageFill && size && nat ? coverGeometry(size.w, size.h, nat.w, nat.h, fill.scale, fill.x, fill.y) : null;

  const probe = imageFill ? (
    <Img
      src={fill.url}
      aria-hidden="true"
      style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0)
          setNat((prev) =>
            prev && prev.w === img.naturalWidth && prev.h === img.naturalHeight
              ? prev
              : { w: img.naturalWidth, h: img.naturalHeight },
          );
      }}
    />
  ) : null;
  const fillStyle = a.moving ? null : blockFill(fill, geo);
  // Transformed words drop out of the block's background-clip, so the picture is clipped per word instead.
  const wordFill: CSSProperties | null =
    a.moving && fill.kind === 'image'
      ? {
          color: 'transparent',
          backgroundImage: cssUrl(fill.url),
          backgroundRepeat: 'no-repeat',
          backgroundSize: 'cover',
          backgroundPosition: `${50 + fill.x / 2}% ${50 + fill.y / 2}%`,
          ...CLIP_TEXT,
        }
      : null;

  const measured = wantsGlyphs && boxes.length === glyphRanges.length && boxes.every((b) => b.length > 0);
  const run = cfg ? fxRun(a.frame, cfg) : null;
  const parts = highlightParts(a.text, a.groups, a.activeHighlight, fill.color);
  const colorAt = (index: number) => {
    const p = parts?.find((q) => index >= q.start && index < q.start + q.text.length);
    return p ? p.color : null;
  };
  let hidden: PhraseRange[] = [];
  let layer: ReactNode = null;
  if (cfg && run && measured && size) {
    let k = 0;
    const motionOf = a.motion ? charMotion(a.text, a.frame, a.motion) : null;
    const occs: Occurrence[] = [];
    for (const { range, parts } of ranges) {
      const glyphs: Glyph[] = [];
      for (const part of parts) {
        const box = boxes[k]?.[0];
        k++;
        const m = motionOf?.[part.start] ?? { opacity: 1, sx: 1, sy: 1 };
        if (box) glyphs.push({ ch: part.ch, box, color: colorAt(part.start), ...m });
      }
      if (range.end > a.visible || glyphs.length === 0) continue;
      const x0 = Math.min(...glyphs.map((g) => g.box.x));
      const y0 = Math.min(...glyphs.map((g) => g.box.y));
      const x1 = Math.max(...glyphs.map((g) => g.box.x + g.box.width));
      const y1 = Math.max(...glyphs.map((g) => g.box.y + g.box.height));
      const opacity = r2(glyphs.reduce((n, g) => n + g.opacity, 0) / glyphs.length);
      occs.push({ range, glyphs, bbox: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, opacity });
    }
    if (cfg.kind !== 'bounceDot') hidden = occs.map((o) => o.range);
    layer = (
      <div
        data-testid="word-fx-layer"
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          overflow: 'visible',
          pointerEvents: 'none',
        }}
      >
        {occs.map((occ, i) => {
          // While words move, the picture is cut to each word (cover), like the words themselves.
          const occGeo =
            a.moving && imageFill && nat
              ? coverGeometry(occ.bbox.width, occ.bbox.height, nat.w, nat.h, 1, fill.x, fill.y)
              : geo;
          const base = {
            occ,
            fill,
            size,
            geo: occGeo,
            run,
            cfg,
            origin: a.moving ? { x: occ.bbox.x, y: occ.bbox.y } : undefined,
          };
          return (
            <div key={i} data-testid="word-fx-occurrence">
              {cfg.kind === 'glitch' ? (
                <GlitchOverlay {...base} />
              ) : cfg.kind === 'shimmer' ? (
                <ShimmerOverlay {...base} />
              ) : (
                <DotOverlay occ={occ} run={run} cfg={cfg} />
              )}
            </div>
          );
        })}
      </div>
    );
  }
  return { stable: wantsGlyphs || imageFill, hidden, layer, fillStyle, wordFill, probe };
}

// ---------------------------------------------------------------------------------------------- waveform cursor

/** Bar heights in (0, 1] of the speech waveform at `frame`: a pure function of frame and bar index. */
export function waveBars(frame: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const a = 0.5 + 0.5 * Math.sin(frame * 0.55 + i * 1.7);
    const b = 0.5 + 0.5 * Math.sin(frame * 0.21 + i * 2.9 + 1);
    const taper = 0.6 + 0.4 * Math.sin((Math.PI * (i + 0.5)) / count);
    return r2(Math.min(1, (0.18 + 0.82 * Math.min(1, a * 0.6 + b * 0.4)) * taper + 0.05));
  });
}

/** The typing caret followed by a small animated speech waveform. Bars use the cursor colour or the gradient. */
export function WaveCursor({
  frame,
  bars,
  fontSize,
  color,
  gradient,
  absolute,
}: {
  frame: number;
  bars: number;
  fontSize: number;
  color: string;
  gradient: { from: string; to: string } | null;
  absolute: boolean;
}) {
  const count = Math.min(9, Math.max(5, Math.round(bars)));
  const height = r2(fontSize * 1.05);
  const barWidth = Math.max(2, r2(fontSize * 0.055));
  return (
    <span
      data-testid="wave-cursor"
      aria-hidden="true"
      style={{
        position: absolute ? 'absolute' : undefined,
        display: 'inline-flex',
        alignItems: 'center',
        verticalAlign: 'text-bottom',
        whiteSpace: 'nowrap',
        marginLeft: 4,
        height,
      }}
    >
      <span
        style={{
          display: 'inline-block',
          width: Math.max(2, fontSize * 0.045),
          height,
          backgroundColor: color,
        }}
      />
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: r2(barWidth * 0.7),
          marginLeft: r2(barWidth * 1.6),
          height,
        }}
      >
        {waveBars(frame, count).map((v, i) => (
          <span
            key={i}
            data-testid="wave-bar"
            style={{
              display: 'inline-block',
              width: barWidth,
              height: r2(height * 0.9 * v),
              borderRadius: barWidth,
              backgroundColor: gradient
                ? mixHex(gradient.from, gradient.to, count > 1 ? i / (count - 1) : 0)
                : color,
            }}
          />
        ))}
      </span>
    </span>
  );
}
