/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { CSSProperties, ReactNode } from 'react';
import { findPhraseRanges, splitPhrases } from './textLayout';

/**
 * Per-word / per-letter enter, exit and emphasis moves for `typeText`. Everything here is a pure function of the
 * frame and the props (seeded hash for randomness), so the player and the export agree frame for frame.
 */

export type EnterMove = 'inherit' | 'rise' | 'pop' | 'bounce' | 'unfold' | 'blur';
export type ExitMove = 'none' | 'fade' | 'up' | 'down' | 'collapse' | 'spread' | 'scatter' | 'fall';
export type Unit = 'word' | 'letter';

export type MotionConfig = {
  startFrame: number;
  enter: EnterMove;
  enterUnit: Unit;
  enterStagger: number;
  enterFrames: number;
  exit: ExitMove;
  exitUnit: Unit;
  exitStart: number;
  exitFrames: number;
  exitStagger: number;
  exitDistance: number;
  seed: number;
  emphasisPhrases: string[];
  emphasisScale: number;
  emphasisAt: number;
  emphasisFrames: number;
  emphasisFirst: boolean;
};

const ENTERS: EnterMove[] = ['inherit', 'rise', 'pop', 'bounce', 'unfold', 'blur'];
const EXITS: ExitMove[] = ['none', 'fade', 'up', 'down', 'collapse', 'spread', 'scatter', 'fall'];

export function motionConfig(props: Record<string, unknown>): MotionConfig {
  const num = (key: string, fallback: number) => {
    const n = Number(props[key]);
    return Number.isFinite(n) ? n : fallback;
  };
  const pick = <T extends string>(key: string, list: T[], fallback: T): T =>
    list.includes(String(props[key]) as T) ? (String(props[key]) as T) : fallback;
  return {
    startFrame: num('startFrame', 0),
    enter: pick('enter', ENTERS, 'inherit'),
    enterUnit: pick('enterUnit', ['word', 'letter'], 'word'),
    enterStagger: Math.max(0, num('enterStagger', 4)),
    enterFrames: Math.max(1, num('enterFrames', 18)),
    exit: pick('exit', EXITS, 'none'),
    exitUnit: pick('exitUnit', ['word', 'letter'], 'word'),
    exitStart: Math.max(0, num('exitStart', 90)),
    exitFrames: Math.max(1, num('exitFrames', 18)),
    exitStagger: Math.max(0, num('exitStagger', 2)),
    exitDistance: Math.max(0, num('exitDistance', 240)),
    seed: num('motionSeed', 7),
    emphasisPhrases: splitPhrases(String(props.emphasisWords ?? '')),
    emphasisScale: num('emphasisScale', 1),
    emphasisAt: Math.max(0, num('emphasisAt', 20)),
    emphasisFrames: Math.max(1, num('emphasisFrames', 18)),
    emphasisFirst: Boolean(props.emphasisFirst),
  };
}

export const hasEmphasis = (cfg: MotionConfig) =>
  cfg.emphasisPhrases.length > 0 && Math.abs(cfg.emphasisScale - 1) > 1e-6;

/** True when any move needs the per-word renderer; false keeps the original typeText output untouched. */
export function motionActive(cfg: MotionConfig): boolean {
  return cfg.enter !== 'inherit' || cfg.exit !== 'none' || hasEmphasis(cfg);
}

// ---------------------------------------------------------------- easing and hash

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
export const easeInCubic = (t: number) => clamp01(t) ** 3;
export const easeInOutCubic = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};
/** Overshoots past 1 and settles; `s` is the overshoot strength (1.70158 is about 10%). */
export const easeOutBack = (t: number, s = 1.70158) => {
  const x = clamp01(t) - 1;
  return 1 + (s + 1) * x ** 3 + s * x ** 2;
};
export function bounceOut(t: number): number {
  const x = clamp01(t);
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x - 1.5 / d) ** 2 + 0.75;
  if (x < 2.5 / d) return n * (x - 2.25 / d) ** 2 + 0.9375;
  return n * (x - 2.625 / d) ** 2 + 0.984375;
}

/** Deterministic value in [0, 1) from a seed and two integers. */
export function hash01(seed: number, a: number, b = 0): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(a | 0, 668265263) + Math.imul(b | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- states

export type Mask = 'none' | 'top' | 'bottom';
export type MotionState = {
  opacity: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
  blur: number;
  /** Which edge of the word box clips the word while it slides through it. */
  mask: Mask;
  /** The thin line of unfold and collapse: horizontal scale 0-1 and opacity. */
  line: { scale: number; opacity: number };
};

export const NEUTRAL: MotionState = Object.freeze({
  opacity: 1,
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotate: 0,
  blur: 0,
  mask: 'none',
  line: Object.freeze({ scale: 0, opacity: 0 }),
}) as MotionState;

export const HIDDEN: MotionState = Object.freeze({ ...NEUTRAL, opacity: 0 }) as MotionState;

/** Stroke of the line drawn by unfold and collapse, in px for a font size. */
export const strokePx = (em: number) => Math.min(4, Math.max(2, Math.round(em * 0.045)));

const LINE_BOX = 1.2; // approximate line box height in em
const SLIDE = 1.4; // em travelled by masked slides

/** Growth of the word out of the line: ease-out with overshoot to unfold; collapse squashes with an ease-in. */
const unfoldGrow = (b: number) => easeOutBack(b, 1.4);
const collapseGrow = (b: number) => 1 - (1 - clamp01(b)) ** 2;

function unfoldState(t: number, em: number, grow: (b: number) => number = unfoldGrow): MotionState {
  const split = 0.3;
  if (t >= 1) return NEUTRAL;
  const draw = easeOutCubic(t / split);
  const b = clamp01((t - split) / (1 - split));
  const thin = strokePx(em) / (em * LINE_BOX);
  return {
    ...NEUTRAL,
    opacity: t < split ? 0 : clamp01(b * 6),
    scaleY: lerp(thin, 1, grow(b)),
    line: { scale: t <= 0 ? 0 : draw, opacity: t <= 0 ? 0 : 1 - clamp01((b - 0.25) * 4) },
  };
}

export function enterState(kind: EnterMove, t: number, em: number): MotionState {
  if (kind === 'inherit' || t >= 1) return NEUTRAL;
  const x = clamp01(t);
  switch (kind) {
    case 'rise':
      return {
        ...NEUTRAL,
        opacity: clamp01(x * 8),
        y: (1 - easeOutBack(x, 1.2)) * em * SLIDE,
        mask: 'bottom',
      };
    case 'pop':
      return {
        ...NEUTRAL,
        opacity: clamp01(x * 5),
        scaleX: Math.max(0, easeOutBack(x, 2.4)),
        scaleY: Math.max(0, easeOutBack(x, 2.4)),
      };
    case 'bounce':
      return { ...NEUTRAL, opacity: clamp01(x * 6), y: -(1 - bounceOut(x)) * em * 1.6 };
    case 'unfold':
      return unfoldState(x, em);
    case 'blur': {
      const e = easeOutCubic(x);
      return {
        ...NEUTRAL,
        opacity: clamp01(x * 3),
        blur: (1 - e) * em * 0.25,
        scaleX: 1 + (1 - e) * 0.08,
        scaleY: 1 + (1 - e) * 0.08,
      };
    }
  }
}

export type ExitContext = { index: number; count: number; distance: number; seed: number; em: number };

export function exitState(kind: ExitMove, t: number, ctx: ExitContext): MotionState {
  if (kind === 'none' || t <= 0) return NEUTRAL;
  if (t >= 1) return HIDDEN;
  const { em, index, count, distance, seed } = ctx;
  switch (kind) {
    case 'fade':
      return { ...NEUTRAL, opacity: 1 - easeInOutCubic(t) };
    case 'up':
      return { ...NEUTRAL, y: -easeInCubic(t) * em * SLIDE, mask: 'top' };
    case 'down':
      return { ...NEUTRAL, y: easeInCubic(t) * em * SLIDE, mask: 'bottom' };
    case 'collapse':
      return unfoldState(1 - t, em, collapseGrow);
    case 'spread': {
      const mid = (count - 1) / 2;
      // Outer words travel further than inner ones, so neighbours never cross.
      const reach = mid > 0 ? 0.5 + 0.5 * (Math.abs(index - mid) / mid) : 1;
      return {
        ...NEUTRAL,
        x: Math.sign(index - mid) * distance * reach * easeInOutCubic(t),
        opacity: 1 - easeInOutCubic(clamp01((t - 0.4) / 0.6)),
      };
    }
    case 'scatter': {
      const e = easeOutCubic(t);
      return {
        ...NEUTRAL,
        x: (hash01(seed, index, 1) - 0.5) * 2 * distance * e,
        y: ((hash01(seed, index, 2) - 0.5) * 2 - 0.3) * distance * e,
        rotate: (hash01(seed, index, 3) - 0.5) * 50 * e,
        opacity: 1 - t * t,
      };
    }
    case 'fall':
      return {
        ...NEUTRAL,
        x: (hash01(seed, index, 2) - 0.5) * 0.15 * distance * t,
        y: distance * (0.8 + 0.4 * hash01(seed, index, 1)) * t * t,
        rotate: (hash01(seed, index, 3) - 0.5) * 40 * t * t,
        opacity: 1 - clamp01((t - 0.6) / 0.4),
      };
  }
}

/** Progress 0-1 of unit `rank` that starts at `start` and is delayed by `rank * stagger` frames. */
export const unitProgress = (frame: number, start: number, rank: number, stagger: number, frames: number) =>
  clamp01((frame - start - rank * stagger) / Math.max(1, frames));

/** Size factor of the emphasised words at a frame: grows to `scale` with a small overshoot that settles. */
export function emphasisFactor(frame: number, cfg: MotionConfig): number {
  if (!hasEmphasis(cfg)) return 1;
  const t = clamp01((frame - cfg.emphasisAt) / cfg.emphasisFrames);
  return 1 + (cfg.emphasisScale - 1) * easeOutBack(t, 1.5);
}

export function combine(a: MotionState, b: MotionState): MotionState {
  return {
    opacity: a.opacity * b.opacity,
    x: a.x + b.x,
    y: a.y + b.y,
    scaleX: a.scaleX * b.scaleX,
    scaleY: a.scaleY * b.scaleY,
    rotate: a.rotate + b.rotate,
    blur: a.blur + b.blur,
    mask: a.mask !== 'none' ? a.mask : b.mask,
    line: a.line.opacity >= b.line.opacity ? a.line : b.line,
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const BIG = '2000px';

export function stateStyles(
  s: MotionState,
  em: number,
): { wrap: CSSProperties; inner: CSSProperties; line: CSSProperties | null } {
  const transform = [
    s.x !== 0 || s.y !== 0 ? `translate(${r3(s.x)}px, ${r3(s.y)}px)` : '',
    s.rotate !== 0 ? `rotate(${r3(s.rotate)}deg)` : '',
    s.scaleX !== 1 || s.scaleY !== 1 ? `scale(${r3(s.scaleX)}, ${r3(s.scaleY)})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const stroke = strokePx(em);
  return {
    wrap: {
      clipPath:
        s.mask === 'bottom'
          ? `inset(-${BIG} -0.5em 0px -0.5em)`
          : s.mask === 'top'
            ? `inset(0px -0.5em -${BIG} -0.5em)`
            : undefined,
    },
    inner: {
      transform: transform || undefined,
      opacity: s.opacity === 1 ? undefined : r3(Math.max(0, s.opacity)),
      filter: s.blur > 0.01 ? `blur(${r3(s.blur)}px)` : undefined,
    },
    line:
      s.line.opacity > 0.001 && s.line.scale > 0.001
        ? {
            position: 'absolute',
            left: 0,
            right: 0,
            top: '50%',
            height: stroke,
            marginTop: -stroke / 2,
            borderRadius: stroke / 2,
            background: 'currentColor',
            transform: `scaleX(${r3(s.line.scale)})`,
            opacity: r3(s.line.opacity),
            pointerEvents: 'none',
          }
        : null,
  };
}

// ---------------------------------------------------------------- tokens and timing

export type WordToken = {
  text: string;
  offset: number;
  index: number;
  letterBase: number;
  /** Position in `text.split(/(\s+)/)`: the inherited word reveal counts whitespace parts like the original did. */
  splitIndex: number;
};
export type Token = { space: true; text: string; offset: number } | ({ space: false } & WordToken);

/** Words (with word and letter indices) and the whitespace between them. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let offset = 0;
  let index = 0;
  let letters = 0;
  let splitIndex = -1;
  for (const part of text.split(/(\s+)/)) {
    splitIndex += 1;
    if (part === '') continue;
    if (/^\s+$/.test(part)) out.push({ space: true, text: part, offset });
    else {
      out.push({ space: false, text: part, offset, index, letterBase: letters, splitIndex });
      index += 1;
      letters += Array.from(part).length;
    }
    offset += part.length;
  }
  return out;
}

type Plan = { wordRank: number; letterRank: number; late: number; emphasised: boolean };

/** Enter order of each word: emphasised words come first (and the rest follow later) with `emphasisFirst`. */
export function enterPlan(text: string, cfg: MotionConfig): Plan[] {
  const words = tokenize(text).filter((t): t is { space: false } & WordToken => !t.space);
  const ranges = hasEmphasis(cfg) ? findPhraseRanges(text, cfg.emphasisPhrases).flat() : [];
  const first = cfg.emphasisFirst && ranges.length > 0;
  const late = cfg.emphasisAt + Math.round(cfg.emphasisFrames / 2);
  const wordCount = { early: 0, late: 0 };
  const letterCount = { early: 0, late: 0 };
  return words.map((w) => {
    const emphasised = ranges.some((r) => w.offset < r.end && w.offset + w.text.length > r.start);
    const g = first && !emphasised ? 'late' : 'early';
    const plan = {
      wordRank: wordCount[g],
      letterRank: letterCount[g],
      late: g === 'late' ? late : 0,
      emphasised,
    };
    wordCount[g] += 1;
    letterCount[g] += Array.from(w.text).length;
    return plan;
  });
}

/** Last frame at which anything still moves; the layout is measured each frame up to here. */
export function motionLastFrame(
  cfg: MotionConfig,
  text: string,
  legacyWords: { stagger: number; fps: number } | null,
) {
  const tokens = tokenize(text).filter((t) => !t.space);
  const words = tokens.length;
  const letters = tokens.reduce((n, t) => n + Array.from(t.text).length, 0);
  let last = 0;
  if (cfg.enter !== 'inherit') {
    const units = cfg.enterUnit === 'letter' ? letters : words;
    const plan = enterPlan(text, cfg);
    const late = plan.reduce((m, p) => Math.max(m, p.late), 0);
    last = Math.max(last, cfg.startFrame + late + units * cfg.enterStagger + cfg.enterFrames);
  } else if (legacyWords) {
    // The original measured until `split(/(\s+)/).length * stagger` frames, whitespace parts included.
    const parts = text.split(/(\s+)/).length;
    last = Math.max(last, cfg.startFrame + Math.ceil(parts * legacyWords.stagger + legacyWords.fps * 0.35));
  }
  if (cfg.exit !== 'none') {
    const units = cfg.exitUnit === 'letter' ? letters : words;
    last = Math.max(last, cfg.exitStart + units * cfg.exitStagger + cfg.exitFrames);
  }
  if (hasEmphasis(cfg)) last = Math.max(last, cfg.emphasisAt + cfg.emphasisFrames);
  return Math.ceil(last);
}

/** Annotations stay on the words (re-measured each frame) and fade out quickly when the exit begins. */
export function annotationOpacity(frame: number, cfg: MotionConfig): number {
  return cfg.exit === 'none' ? 1 : 1 - clamp01((frame - cfg.exitStart) / 6);
}

// ---------------------------------------------------------------- rendering

export type MotionTextProps = {
  /** The part of the text that is visible (a prefix of `fullText` in type mode). */
  shown: string;
  fullText: string;
  frame: number;
  fps: number;
  cfg: MotionConfig;
  fontSize: number;
  /** The `stagger` of mode `words`, set when `enter` is inherit and the mode reveals word by word. */
  legacyWords: { stagger: number } | null;
  /** Colour of each UTF-16 unit of `fullText`, or undefined for the base colour. */
  charColors: (string | undefined)[];
  gradient: { from: string; to: string } | null;
  /** Ranges of `fullText` that stay laid out but invisible (a word effect draws them instead). */
  hidden?: { start: number; end: number }[];
  /** Per-word paint (e.g. a picture clipped to the letters); transformed words cannot inherit the block's. */
  fillStyle?: CSSProperties | null;
};

function Layer({
  state,
  em,
  fontScale,
  children,
}: {
  state: MotionState;
  em: number;
  fontScale?: number;
  children: ReactNode;
}) {
  const s = stateStyles(state, em);
  return (
    <span
      style={{
        display: 'inline-block',
        position: 'relative',
        whiteSpace: 'nowrap',
        fontSize: fontScale && fontScale !== 1 ? `${r3(fontScale)}em` : undefined,
        ...s.wrap,
      }}
    >
      <span style={{ display: 'inline-block', ...s.inner }}>{children}</span>
      {s.line && <span aria-hidden="true" style={s.line} />}
    </span>
  );
}

function colouredRuns(
  chars: string[],
  offset: number,
  charColors: (string | undefined)[],
  gradient: { from: string; to: string } | null,
  at: number,
  count: number,
  hidden: { start: number; end: number }[] = [],
  fillStyle: CSSProperties | null = null,
): ReactNode {
  const runs: { text: string; color?: string; hide: boolean }[] = [];
  let pos = offset;
  for (const ch of chars) {
    const color = charColors[pos];
    const hide = hidden.some((r) => pos >= r.start && pos < r.end);
    const last = runs[runs.length - 1];
    if (last && last.color === color && last.hide === hide) last.text += ch;
    else runs.push({ text: ch, color, hide });
    pos += ch.length;
  }
  const body = runs.map((r, i) =>
    r.color || r.hide ? (
      <span
        key={i}
        style={{
          color: r.color,
          WebkitTextFillColor: r.color,
          visibility: r.hide ? 'hidden' : undefined,
        }}
      >
        {r.text}
      </span>
    ) : (
      r.text
    ),
  );
  if (!gradient && fillStyle) return <span style={fillStyle}>{body}</span>;
  if (!gradient) return <>{body}</>;
  // Each unit shows its slice of the gradient across the whole text.
  return (
    <span
      style={{
        backgroundImage: `linear-gradient(90deg, ${gradient.from}, ${gradient.to})`,
        backgroundSize: `${Math.max(1, count) * 100}% 100%`,
        backgroundPosition: `${count > 1 ? (at / (count - 1)) * 100 : 0}% 0`,
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
        color: 'transparent',
      }}
    >
      {body}
    </span>
  );
}

export function MotionText({
  shown,
  fullText,
  frame,
  fps,
  cfg,
  fontSize,
  legacyWords,
  charColors,
  gradient,
  hidden = [],
  fillStyle = null,
}: MotionTextProps) {
  const tokens = tokenize(fullText);
  const plan = enterPlan(fullText, cfg);
  const words = tokens.filter((t) => !t.space).length;
  const letters = tokens.reduce((n, t) => n + (t.space ? 0 : Array.from(t.text).length), 0);
  const factor = emphasisFactor(frame, cfg);
  const em = fontSize;
  const letterLayer = cfg.enterUnit === 'letter' || cfg.exitUnit === 'letter';

  const enterAt = (unit: Unit, p: Plan, rank: number): MotionState => {
    if (cfg.enter === 'inherit' || cfg.enterUnit !== unit) return NEUTRAL;
    const t = unitProgress(frame, cfg.startFrame + p.late, rank, cfg.enterStagger, cfg.enterFrames);
    return enterState(cfg.enter, t, em);
  };
  const exitAt = (unit: Unit, index: number, count: number): MotionState => {
    if (cfg.exit === 'none' || cfg.exitUnit !== unit) return NEUTRAL;
    // Spread starts at the outer words and works inwards, so the stagger never makes neighbours collide.
    const mid = (count - 1) / 2;
    const rank = cfg.exit === 'spread' ? Math.max(0, Math.ceil(mid - Math.abs(index - mid))) : index;
    const t = unitProgress(frame, cfg.exitStart, rank, cfg.exitStagger, cfg.exitFrames);
    return exitState(cfg.exit, t, { index, count, distance: cfg.exitDistance, seed: cfg.seed, em });
  };

  let wordNo = 0;
  return (
    <>
      {tokens.map((tok) => {
        if (tok.offset >= shown.length) return null;
        if (tok.space)
          return <span key={`s${tok.offset}`}>{tok.text.slice(0, shown.length - tok.offset)}</span>;
        const p = plan[wordNo] as Plan;
        wordNo += 1;
        const visibleText = tok.text.slice(0, shown.length - tok.offset);
        let wordState = combine(enterAt('word', p, p.wordRank), exitAt('word', tok.index, words));
        if (legacyWords && cfg.enter === 'inherit') {
          const t = unitProgress(frame, cfg.startFrame, tok.splitIndex, legacyWords.stagger, fps * 0.35);
          wordState = combine(wordState, { ...NEUTRAL, opacity: t, y: 24 * (1 - t) });
        }
        const chars = Array.from(visibleText);
        let body: ReactNode;
        if (letterLayer) {
          let pos = tok.offset;
          body = chars.map((ch, i) => {
            const at = tok.letterBase + i;
            const state = combine(enterAt('letter', p, p.letterRank + i), exitAt('letter', at, letters));
            const node = (
              <Layer key={i} state={state} em={em}>
                {colouredRuns([ch], pos, charColors, gradient, at, letters, hidden, fillStyle)}
              </Layer>
            );
            pos += ch.length;
            return node;
          });
        } else
          body = colouredRuns(chars, tok.offset, charColors, gradient, tok.index, words, hidden, fillStyle);
        return (
          <Layer key={`w${tok.offset}`} state={wordState} em={em} fontScale={p.emphasised ? factor : 1}>
            {body}
          </Layer>
        );
      })}
    </>
  );
}
