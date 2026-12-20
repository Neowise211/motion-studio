// @vitest-environment jsdom
import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { cleanup, render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import {
  contentMidY,
  lerpColor,
  matchMorphTokens,
  morphEndFrame,
  morphProgress,
  TextMorph,
  tokenizeMorph,
  tokenMotion,
  wordKey,
} from './TextMorph';

const base = { duration: 120, fps: 30, width: 1920, height: 1080 };
afterEach(cleanup);
const defaults = (patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG.textMorph?.fields ?? {}, patch);

it('normalizes word keys by stripping outer punctuation while preserving pure punctuation', () => {
  expect(wordKey('launch.')).toBe('launch');
  expect(wordKey('"Hello!"')).toBe('hello');
  expect(wordKey('—')).toBe('—');
});

it('tokenizes letters without splitting surrogate pairs and skips whitespace', () => {
  const letters = tokenizeMorph('a b', 'letters');
  expect(letters).toEqual([
    { text: 'a', key: 'a', start: 0, end: 1 },
    { text: 'b', key: 'b', start: 2, end: 3 },
  ]);
  const emoji = tokenizeMorph('hi🚀!', 'letters');
  expect(emoji.map((t) => t.text)).toEqual(['h', 'i', '🚀', '!']);
  expect(emoji[2]).toEqual({ text: '🚀', key: '🚀', start: 2, end: 4 });
  expect(emoji[3]).toEqual({ text: '!', key: '!', start: 4, end: 5 });

  const words = tokenizeMorph('Ready when you are: launch.', 'words');
  expect(words.map((t) => [t.text, t.key, t.start, t.end])).toEqual([
    ['Ready', 'ready', 0, 5],
    ['when', 'when', 6, 10],
    ['you', 'you', 11, 14],
    ['are:', 'are', 15, 19],
    ['launch.', 'launch', 20, 27],
  ]);
});

it('keeps "launch" locked to "launch." in both letters and words modes', () => {
  const from = 'launch';
  const to = 'Ready when you are: launch.';

  const lm = matchMorphTokens(tokenizeMorph(from, 'letters'), tokenizeMorph(to, 'letters'), from, to);
  expect(lm.exit).toEqual([]);
  expect(lm.pairs.map((p) => p.to)).toEqual([16, 17, 18, 19, 20, 21]);
  expect(lm.enter).toHaveLength(23 - 6);

  const wm = matchMorphTokens(tokenizeMorph(from, 'words'), tokenizeMorph(to, 'words'), from, to);
  expect(wm.exit).toEqual([]);
  expect(wm.pairs).toEqual([{ from: 0, to: 4 }]);
  expect(wm.enter).toEqual([0, 1, 2, 3]);
});

it('pairs reordered words and anagrams after contiguous and LCS matching', () => {
  const anagramFrom = 'listen';
  const anagramTo = 'silent';
  const am = matchMorphTokens(
    tokenizeMorph(anagramFrom, 'letters'),
    tokenizeMorph(anagramTo, 'letters'),
    anagramFrom,
    anagramTo,
  );
  expect(am.pairs).toHaveLength(6);
  expect(am.exit).toEqual([]);
  expect(am.enter).toEqual([]);

  const swapFrom = 'fast simple';
  const swapTo = 'simple fast';
  const sm = matchMorphTokens(
    tokenizeMorph(swapFrom, 'words'),
    tokenizeMorph(swapTo, 'words'),
    swapFrom,
    swapTo,
  );
  expect(sm.pairs).toHaveLength(2);
  expect(sm.exit).toEqual([]);
  expect(sm.enter).toEqual([]);
});

it('prefers word-boundary contiguous matches over mid-word substrings', () => {
  const from = 'at';
  const to = 'cat at flat';
  const m = matchMorphTokens(tokenizeMorph(from, 'letters'), tokenizeMorph(to, 'letters'), from, to);
  const toTokens = tokenizeMorph(to, 'letters');
  expect(m.pairs.map((p) => toTokens[p.to]?.start)).toEqual([4, 5]);
  // Also prefers punctuation-bounded "ship." over "shipping".
  const pFrom = 'ship';
  const pTo = 'shipping opens before ship.';
  const pm = matchMorphTokens(tokenizeMorph(pFrom, 'letters'), tokenizeMorph(pTo, 'letters'), pFrom, pTo);
  const pTokens = tokenizeMorph(pTo, 'letters');
  expect(pm.pairs.map((p) => pTokens[p.to]?.start)).toEqual([22, 23, 24, 25]);
});

it('computes deterministic stagger timing, overshoot, midpoint, and colour interpolation', () => {
  expect(morphProgress(19, 20, 30, 1, 0)).toBe(0);
  expect(morphProgress(20, 20, 30, 1, 0)).toBe(0);
  expect(morphProgress(35, 20, 30, 1, 0)).toBeCloseTo(0.5, 5);
  expect(morphProgress(35, 20, 30, 2, 3)).toBeCloseTo(9 / 30, 5);
  expect(morphProgress(99, 20, 30, 1, 0)).toBe(1);
  expect(morphEndFrame(20, 30, 2, 5, 10)).toBe(20 + 9 * 2 + 30);

  // Slight overshoot on travelling tokens past target x.
  const mid = tokenMotion(
    'pair',
    0.65,
    { x: 0, y: 0, width: 20, height: 40 },
    { x: 200, y: 0, width: 20, height: 40 },
    1.2,
    96,
  );
  expect(mid.x).toBeGreaterThan(200);
  const done = tokenMotion(
    'pair',
    1,
    { x: 0, y: 0, width: 20, height: 40 },
    { x: 200, y: 0, width: 20, height: 40 },
    1.2,
    96,
  );
  expect(done.x).toBeCloseTo(200, 5);
  expect(done.colorT).toBe(1);

  // No overshoot when overshoot === 0.
  const flat = tokenMotion(
    'pair',
    0.65,
    { x: 0, y: 0, width: 20, height: 40 },
    { x: 200, y: 0, width: 20, height: 40 },
    0,
    96,
  );
  expect(flat.x).toBeLessThanOrEqual(200);

  // Exit fades out and shrinks; enter starts hidden and settles at scale 1.
  expect(tokenMotion('exit', 0, { x: 0, y: 0, width: 20, height: 40 }, null, 0.85, 96).opacity).toBe(1);
  expect(tokenMotion('exit', 1, { x: 0, y: 0, width: 20, height: 40 }, null, 0.85, 96).opacity).toBe(0);
  expect(tokenMotion('enter', 0, null, { x: 0, y: 0, width: 20, height: 40 }, 0.85, 96).opacity).toBe(0);
  expect(tokenMotion('enter', 1, null, { x: 0, y: 0, width: 20, height: 40 }, 0.85, 96)).toMatchObject({
    opacity: 1,
    scale: 1,
    y: 0,
  });

  expect(lerpColor('#000000', '#ffffff', 0)).toBe('#000000');
  expect(lerpColor('#000000', '#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
  expect(lerpColor('#000000', '#ffffff', 1)).toBe('#ffffff');
  expect(lerpColor('red', 'blue', 0.25)).toBe('red');
  expect(lerpColor('red', 'blue', 0.75)).toBe('blue');

  expect(
    contentMidY([
      { x: 0, y: 10, width: 100, height: 40 },
      { x: 0, y: 60, width: 100, height: 40 },
    ]),
  ).toBe(55);
  expect(contentMidY([])).toBe(0);
});

it('renders from text on frame 0, morph crossfade fallback mid-morph in SSR, and highlighted to text on the last frame', () => {
  const props = defaults({
    from: 'launch',
    to: 'Ready when you are: launch.',
    highlight: 'launch.',
    highlightColor: '#ffd166',
    morphStart: 20,
    morphFrames: 30,
    stagger: 1,
  });

  const start = renderToStaticMarkup(<TextMorph {...base} frame={0} props={props} />);
  expect(start).toContain('data-testid="text-morph-from"');
  expect(start).toContain('>launch<');
  expect(start).not.toContain('data-testid="text-morph-to"');

  const mid = renderToStaticMarkup(<TextMorph {...base} frame={40} props={props} />);
  expect(mid).toContain('data-testid="text-morph-from"');
  expect(mid).toContain('data-testid="text-morph-to"');
  expect(mid).toBe(renderToStaticMarkup(<TextMorph {...base} frame={40} props={props} />));

  const end = renderToStaticMarkup(<TextMorph {...base} frame={119} props={props} />);
  expect(end).toContain('data-testid="text-morph-to"');
  expect(end).toContain('color:#ffd166');
  expect(end).toContain('>launch.<');
  expect(end).not.toContain('data-testid="text-morph-from"');
});

function withMockClientRects(run: () => void) {
  const orig = Range.prototype.getClientRects;
  const rect = (x: number, y: number, width: number, height: number): DOMRect =>
    ({
      x,
      y,
      width,
      height,
      top: y,
      left: x,
      right: x + width,
      bottom: y + height,
      toJSON: () => ({}),
    }) as DOMRect;
  Range.prototype.getClientRects = function () {
    const start = this.startOffset;
    const len = Math.max(1, this.endOffset - this.startOffset);
    const r = rect(start * 20, 10, len * 20, 96);
    return Object.assign([r], { item: (i: number) => (i === 0 ? r : null) }) as unknown as DOMRectList;
  };
  try {
    run();
  } finally {
    Range.prototype.getClientRects = orig;
  }
}

it('renders measured morph stage in jsdom with paired, entering, and exiting units', () => {
  withMockClientRects(() => {
    const view = render(
      <TextMorph
        {...base}
        frame={28}
        props={defaults({
          from: 'Simple notes',
          to: 'Clear notes for the team.',
          mode: 'words',
          morphStart: 20,
          morphFrames: 30,
          stagger: 3,
          highlight: 'Clear notes',
          highlightColor: '#38bdf8',
        })}
      />,
    );
    const stage = within(view.container).getByTestId('text-morph-stage');
    expect(stage).toBeTruthy();
    expect(within(stage).getAllByTestId('morph-pair')).toHaveLength(1);
    expect(within(stage).getAllByTestId('morph-pair')[0]?.textContent).toBe('notes');
    expect(
      within(stage)
        .getAllByTestId('morph-exit')
        .map((el) => el.textContent),
    ).toEqual(['Simple']);
    expect(within(stage).getAllByTestId('morph-enter').length).toBeGreaterThan(0);
    view.unmount();
  });
});

it('applies background, offset x/y, and align from props', () => {
  const view = render(
    <TextMorph
      {...base}
      frame={0}
      props={defaults({ transparent: false, background: '#123456', x: 100, y: -50, align: 'left' })}
    />,
  );
  const root = view.getByTestId('text-morph-root');
  expect(root.style.background).toBe('rgb(18, 52, 86)');
  const fromEl = view.getByTestId('text-morph-from');
  expect(fromEl.style.textAlign).toBe('left');
  expect(fromEl.style.left).toBe('164px'); // 1920/2 + 100 - (1920 - 128)/2 = 164
  expect(fromEl.style.top).toBe('490px'); // 1080/2 - 50 = 490
});

it('handles empty from or to text cleanly', () => {
  withMockClientRects(() => {
    const fromEmpty = render(
      <TextMorph {...base} frame={30} props={defaults({ from: '', to: 'hello', morphStart: 20 })} />,
    );
    expect(fromEmpty.getByTestId('text-morph-stage')).toBeTruthy();
    fromEmpty.unmount();
    const toEmpty = render(
      <TextMorph {...base} frame={25} props={defaults({ from: 'hello', to: '', morphStart: 20 })} />,
    );
    expect(toEmpty.getByTestId('text-morph-stage')).toBeTruthy();
    toEmpty.unmount();
  });
});
