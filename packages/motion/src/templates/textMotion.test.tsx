import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TypeText } from './TypeText';
import {
  annotationOpacity,
  bounceOut,
  combine,
  type EnterMove,
  type ExitMove,
  easeOutBack,
  emphasisFactor,
  enterPlan,
  enterState,
  exitState,
  hash01,
  motionActive,
  motionConfig,
  motionLastFrame,
  NEUTRAL,
  stateStyles,
  strokePx,
  tokenize,
  unitProgress,
} from './textMotion';

const base = { duration: 120, fps: 30, width: 640, height: 360 };
const text = 'Make every frame count.';
const render = (frame: number, props: Record<string, unknown>) =>
  renderToStaticMarkup(<TypeText {...base} frame={frame} props={{ text, ...props }} />);

const ENTERS: EnterMove[] = ['rise', 'pop', 'bounce', 'unfold', 'blur'];
const EXITS: ExitMove[] = ['fade', 'up', 'down', 'collapse', 'spread', 'scatter', 'fall'];
const ctx = { index: 2, count: 5, distance: 200, seed: 7, em: 64 };

it('keeps old projects identical: defaults do not switch on the moving renderer', () => {
  const cfg = motionConfig({});
  expect(cfg.enter).toBe('inherit');
  expect(cfg.exit).toBe('none');
  expect(motionActive(cfg)).toBe(false);
  for (const mode of ['type', 'words', 'fade', 'none'])
    expect(render(20, { mode })).toBe(
      render(20, { mode, enter: 'inherit', exit: 'none', emphasisWords: '', emphasisScale: 1 }),
    );
  expect(render(20, { emphasisWords: 'every', emphasisScale: 1 })).not.toContain('2000px');
});

it('has a settled neutral enter at t=1 and a hidden start at t=0', () => {
  for (const kind of ENTERS) {
    expect(enterState(kind, 1, 64)).toEqual(NEUTRAL);
    expect(enterState(kind, 0, 64).opacity, kind).toBe(0);
  }
  expect(enterState('inherit', 0, 64)).toEqual(NEUTRAL);
  expect(enterState('pop', 0.5, 64).scaleX).toBeGreaterThan(0);
  expect(enterState('pop', 0.6, 64).scaleX).toBeGreaterThan(1); // overshoot
  expect(enterState('rise', 0.3, 64).mask).toBe('bottom');
  expect(enterState('rise', 1, 64).mask).toBe('none');
});

it('unfold draws a line first, then grows the word from a thin stroke', () => {
  const early = enterState('unfold', 0.15, 64);
  expect(early.opacity).toBe(0);
  expect(early.line.scale).toBeGreaterThan(0);
  expect(early.line.opacity).toBe(1);
  const growing = enterState('unfold', 0.4, 64);
  expect(growing.scaleY).toBeLessThan(1);
  expect(growing.opacity).toBeGreaterThan(0);
  expect(strokePx(64)).toBeGreaterThanOrEqual(2);
  expect(strokePx(300)).toBeLessThanOrEqual(4);
  expect(enterState('unfold', 0.3, 64).scaleY).toBeCloseTo(strokePx(64) / (64 * 1.2), 5);
});

it('exits start neutral, end hidden, and collapse mirrors unfold', () => {
  for (const kind of EXITS) {
    expect(exitState(kind, 0, ctx), kind).toEqual(NEUTRAL);
    expect(exitState(kind, 1, ctx).opacity, kind).toBe(0);
    expect(exitState(kind, 0.5, ctx)).toEqual(exitState(kind, 0.5, ctx));
  }
  expect(exitState('none', 0.5, ctx)).toEqual(NEUTRAL);
  // Collapse squashes the word into the line, then the line retracts.
  const squash = exitState('collapse', 0.4, ctx);
  expect(squash.scaleY).toBeLessThan(0.7);
  expect(squash.opacity).toBeGreaterThan(0);
  const retract = exitState('collapse', 0.9, ctx);
  expect(retract.opacity).toBe(0);
  expect(retract.line.opacity).toBe(1);
  expect(retract.line.scale).toBeLessThan(1);
  expect(retract.line.scale).toBeGreaterThan(0);
  expect(exitState('up', 0.5, ctx).y).toBeLessThan(0);
  expect(exitState('up', 0.5, ctx).mask).toBe('top');
  expect(exitState('down', 0.5, ctx).y).toBeGreaterThan(0);
  expect(exitState('fall', 0.8, ctx).y).toBeGreaterThan(exitState('fall', 0.4, ctx).y * 2);
});

it('spreads words apart from the centre and scatters with seeded offsets', () => {
  const at = (index: number) => exitState('spread', 0.5, { ...ctx, index, count: 5 }).x;
  expect(at(0)).toBeLessThan(0);
  expect(at(1)).toBeLessThan(0);
  expect(at(2)).toBe(0);
  expect(at(4)).toBeGreaterThan(0);
  expect(exitState('spread', 0.5, { ...ctx, index: 4 }).x).toBeLessThanOrEqual(ctx.distance);
  expect(Math.abs(at(4))).toBeGreaterThan(Math.abs(at(3)));
  expect(Math.abs(at(0))).toBeGreaterThan(Math.abs(at(1)));
  expect(exitState('scatter', 0.5, ctx)).toEqual(exitState('scatter', 0.5, ctx));
  expect(exitState('scatter', 0.5, ctx)).not.toEqual(exitState('scatter', 0.5, { ...ctx, seed: 8 }));
  expect(exitState('scatter', 0.5, ctx)).not.toEqual(exitState('scatter', 0.5, { ...ctx, index: 3 }));
});

it('is deterministic: hash and easing', () => {
  expect(hash01(7, 3, 1)).toBe(hash01(7, 3, 1));
  expect(hash01(7, 3, 1)).not.toBe(hash01(7, 4, 1));
  for (let i = 0; i < 50; i++) expect(hash01(3, i)).toBeGreaterThanOrEqual(0);
  expect(easeOutBack(1)).toBeCloseTo(1, 10);
  expect(easeOutBack(0.7)).toBeGreaterThan(1);
  expect(bounceOut(0)).toBe(0);
  expect(bounceOut(1)).toBeCloseTo(1, 10);
  expect(unitProgress(10, 4, 2, 3, 10)).toBe(0);
  expect(unitProgress(15, 4, 2, 3, 10)).toBeCloseTo(0.5, 5);
  expect(unitProgress(99, 4, 2, 3, 10)).toBe(1);
});

it('tokenizes words and letters with offsets, keeping newlines', () => {
  const t = tokenize('ab  cd\nef');
  expect(t.map((x) => x.text)).toEqual(['ab', '  ', 'cd', '\n', 'ef']);
  expect(t.filter((x) => !x.space).map((x) => (x.space ? 0 : x.letterBase))).toEqual([0, 2, 4]);
  expect(t[4]).toMatchObject({ offset: 7, index: 2 });
});

it('plans emphasised words first when asked', () => {
  const cfg = motionConfig({ emphasisWords: 'every', emphasisScale: 2, emphasisFirst: true });
  const plan = enterPlan(text, cfg);
  expect(plan.map((p) => p.emphasised)).toEqual([false, true, false, false]);
  expect(plan[1]).toMatchObject({ wordRank: 0, late: 0 });
  expect(plan[0]?.late).toBeGreaterThan(0);
  expect(plan.map((p) => p.wordRank)).toEqual([0, 0, 1, 2]);
  const plain = enterPlan(text, motionConfig({ emphasisWords: 'every', emphasisScale: 2 }));
  expect(plain.map((p) => p.wordRank)).toEqual([0, 1, 2, 3]);
});

it('grows the emphasis with overshoot and settles', () => {
  const cfg = motionConfig({ emphasisWords: 'every', emphasisScale: 2, emphasisAt: 10, emphasisFrames: 20 });
  expect(emphasisFactor(0, cfg)).toBe(1);
  expect(emphasisFactor(10, cfg)).toBe(1);
  expect(Math.max(...Array.from({ length: 21 }, (_, i) => emphasisFactor(10 + i, cfg)))).toBeGreaterThan(2);
  expect(emphasisFactor(30, cfg)).toBeCloseTo(2, 10);
  expect(emphasisFactor(500, cfg)).toBeCloseTo(2, 10);
});

it('combines states and prints masks and lines', () => {
  const s = combine(enterState('rise', 0.2, 64), exitState('fade', 0.5, ctx));
  expect(s.mask).toBe('bottom');
  expect(s.opacity).toBeLessThan(1);
  expect(stateStyles(NEUTRAL, 64).inner.transform).toBeUndefined();
  expect(stateStyles(s, 64).wrap.clipPath).toContain('inset(');
  expect(stateStyles(enterState('unfold', 0.15, 64), 64).line).not.toBeNull();
});

it('finds the last moving frame and fades annotations when the exit starts', () => {
  const cfg = motionConfig({ enter: 'rise', enterStagger: 5, enterFrames: 20, exit: 'fade', exitStart: 80 });
  expect(motionLastFrame(cfg, text, null)).toBe(80 + 4 * 2 + 18);
  expect(annotationOpacity(79, cfg)).toBe(1);
  expect(annotationOpacity(83, cfg)).toBeCloseTo(0.5, 5);
  expect(annotationOpacity(90, cfg)).toBe(0);
  expect(annotationOpacity(90, motionConfig({}))).toBe(1);
});

it('renders frame 0, a middle frame and the last frame of an enter and exit', () => {
  const props = { enter: 'rise', enterStagger: 5, exit: 'fall', exitStart: 90, exitFrames: 18 };
  const first = render(0, props);
  expect(first).toContain('Make');
  expect(first).toContain('opacity:0');
  const mid = render(12, props);
  expect(mid).toContain('clip-path:inset(');
  const settled = render(60, props);
  expect(settled).not.toContain('clip-path');
  expect(settled).not.toContain('opacity:0');
  const gone = render(119, props);
  expect(gone).toContain('opacity:0');
  expect(render(40, props)).toBe(render(40, props));
});

it('renders letters, lines, highlights and emphasis size', () => {
  const letters = render(10, { enter: 'pop', enterUnit: 'letter', enterStagger: 1 });
  expect(letters.match(/scale\(/g)?.length).toBeGreaterThan(5);
  expect(render(5, { enter: 'unfold', enterStagger: 4 })).toContain('currentColor');
  const hl = render(60, { enter: 'rise', highlight: 'every frame', highlightColor: '#ffd166' });
  expect(hl).toContain('color:#ffd166');
  const em = render(60, {
    emphasisWords: 'every',
    emphasisScale: 2,
    emphasisAt: 10,
    emphasisFrames: 10,
    mode: 'none',
  });
  expect(em).toContain('font-size:2em');
  expect(render(0, { emphasisWords: 'every', emphasisScale: 2, mode: 'none' })).not.toContain(
    'font-size:2em',
  );
});

it('keeps the text content intact for annotation measuring', () => {
  const html = render(30, { enter: 'bounce', exit: 'spread', align: 'left' });
  const stripped = html.replace(/<[^>]+>/g, '');
  expect(stripped).toBe(text);
});
