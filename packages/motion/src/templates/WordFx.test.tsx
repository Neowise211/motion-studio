import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('remotion', async (original) => ({
  ...(await original<typeof import('remotion')>()),
  Img: (p: { src: string }) => <img alt="" src={p.src} />,
}));

import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { TypeText } from './TypeText';
import { motionConfig } from './textMotion';
import {
  charMotion,
  coverGeometry,
  cutPieces,
  dotState,
  fillConfig,
  fxPhrases,
  fxRun,
  glitchState,
  graphemes,
  hash01,
  highlightParts,
  landingIndex,
  mixHex,
  shimmerBand,
  shimmerWave,
  WaveCursor,
  waveBars,
  wordFxConfig,
} from './WordFx';

const base = { frame: 0, duration: 120, fps: 30, width: 640, height: 360 };
const cfg = {
  kind: 'glitch' as const,
  color: '#fff',
  intensity: 0.8,
  start: 10,
  frames: 20,
  repeat: 0,
  hops: 4,
  seed: 11,
};

it('hashes deterministically into [0, 1)', () => {
  expect(hash01(11, 3)).toBe(hash01(11, 3));
  expect(hash01(11, 3)).not.toBe(hash01(12, 3));
  for (let i = 0; i < 200; i++) {
    const v = hash01(5, i);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  }
});

it('reads the effect config and is off for none', () => {
  expect(wordFxConfig({ fx: 'none' })).toBeNull();
  expect(wordFxConfig({})).toBeNull();
  expect(wordFxConfig({ fx: 'shimmer', fxStart: 5 }, 40)?.start).toBe(40);
  expect(wordFxConfig({ fx: 'glitch', fxIntensity: 4 })?.intensity).toBe(1);
  expect(fxPhrases({ fxWords: ' a, b ' }, ['x'])).toEqual(['a', 'b']);
  expect(fxPhrases({ fxWords: '' }, ['x'])).toEqual(['x']);
});

it('runs once, or every n frames, and ends exactly after fxFrames', () => {
  expect(fxRun(9, cfg)).toBeNull();
  expect(fxRun(10, cfg)).toMatchObject({ local: 0, cycle: 0 });
  expect(fxRun(29, cfg)?.t).toBe(1);
  expect(fxRun(30, cfg)).toBeNull();
  expect(fxRun(500, cfg)).toBeNull();
  const again = { ...cfg, repeat: 50 };
  expect(fxRun(40, again)).toBeNull();
  expect(fxRun(60, again)).toMatchObject({ local: 0, cycle: 1 });
  expect(fxRun(115, again)).toMatchObject({ cycle: 2, local: 5 });
});

it('draws the same glitch for the same seed and frame, a different one for another seed', () => {
  const run = fxRun(15, cfg);
  if (!run) throw new Error('run');
  expect(glitchState(run, cfg, 80)).toEqual(glitchState(run, cfg, 80));
  expect(glitchState(run, { ...cfg, seed: 12 }, 80)).not.toEqual(glitchState(run, cfg, 80));
  const st = glitchState(run, cfg, 80);
  expect(st.segments[0]?.from).toBe(0);
  expect(st.segments.at(-1)?.to).toBe(1);
  for (let i = 1; i < st.segments.length; i++)
    expect(st.segments[i]?.from).toBeCloseTo(st.segments[i - 1]?.to ?? -1, 6);
});

it('ends the glitch clean on its last frame and scales with intensity', () => {
  const last = fxRun(29, cfg);
  if (!last) throw new Error('run');
  const clean = glitchState(last, cfg, 80);
  expect(clean.strength).toBe(0);
  expect(clean.split).toBe(0);
  expect(clean.strikeY).toBeNull();
  expect(clean.segments.every((s) => s.dx === 0)).toBe(true);
  const mid = fxRun(20, cfg);
  if (!mid) throw new Error('run');
  expect(glitchState(mid, { ...cfg, intensity: 0 }, 80).strength).toBe(0);
  expect(glitchState(mid, cfg, 80).strength).toBeGreaterThan(0);
});

it('sweeps the shimmer band from before the word to after it and ripples letters it passes', () => {
  const start = shimmerBand(0, 100, 300, 60);
  const end = shimmerBand(1, 100, 300, 60);
  expect(start.centre + start.half * 1.5).toBeLessThan(100);
  expect(end.centre - end.half * 1.5).toBeGreaterThan(300);
  expect(shimmerBand(0.5, 100, 300, 60).centre).toBeCloseTo(200, 5);
  expect(Math.abs(shimmerWave(200, 200, 54, 60, 1))).toBeGreaterThan(3);
  expect(Math.abs(shimmerWave(100, end.centre, end.half, 60, 1))).toBeLessThan(0.05);
  expect(shimmerWave(200, 200, 54, 60, 0)).toBeCloseTo(0, 9);
});

it('spreads the hops over the letters and squashes the dot on landing', () => {
  expect([0, 1, 2, 3].map((h) => landingIndex(h, 4, 10))).toEqual([0, 3, 6, 9]);
  expect(landingIndex(0, 1, 10)).toBe(9);
  expect(landingIndex(2, 3, 1)).toBe(0);
  const pts = Array.from({ length: 5 }, (_, i) => ({ x: 20 + i * 30, y: 50 }));
  const first = dotState(0.01, 2, pts, 40, 1);
  expect(first?.y).toBeLessThan(0);
  const land = dotState(0.5, 2, pts, 40, 1);
  expect(land?.y).toBeCloseTo(50, 0);
  expect(land?.scaleY).toBeLessThan(1);
  expect(land?.scaleX).toBeGreaterThan(1);
  const flight = dotState(0.75, 2, pts, 40, 1);
  expect(flight?.y).toBeLessThan(40);
  expect(flight?.scaleY).toBeGreaterThan(1);
  expect(dotState(1, 2, pts, 40, 1)?.opacity).toBe(0);
  expect(dotState(0.5, 2, [], 40, 1)).toBeNull();
  expect(dotState(0.5, 2, pts, 40, 0)).toMatchObject({ scaleX: 1, scaleY: 1 });
});

it('keeps the cursor waveform deterministic and inside 0..1', () => {
  expect(waveBars(12, 7)).toEqual(waveBars(12, 7));
  expect(waveBars(12, 7)).not.toEqual(waveBars(13, 7));
  for (const v of waveBars(33, 9)) {
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  const html = renderToStaticMarkup(
    <WaveCursor
      frame={4}
      bars={20}
      fontSize={64}
      color="#fff"
      gradient={{ from: '#7c3aed', to: '#06b6d4' }}
      absolute
    />,
  );
  expect(html.match(/data-testid="wave-bar"/g)).toHaveLength(9);
  expect(html).toContain('#7c3aed');
  expect(
    renderToStaticMarkup(
      <WaveCursor frame={4} bars={1} fontSize={64} color="#fff" gradient={null} absolute={false} />,
    ).match(/wave-bar/g),
  ).toHaveLength(5);
});

it('mixes hex colours', () => {
  expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  expect(mixHex('#102030', '#102030', 0.3)).toBe('#102030');
});

it('splits highlights and cuts hidden ranges without losing text', () => {
  expect(highlightParts('plain text', [{ terms: [], color: '#f00' }], true, '#fff')).toBeNull();
  const groups = [{ terms: ['new layout'], color: '#ff0' }];
  const parts = highlightParts('Send the new layout now', groups, true, '#fff');
  expect(parts?.map((p) => p.text).join('')).toBe('Send the new layout now');
  expect(parts?.find((p) => p.matched)?.start).toBe(9);
  const pieces = cutPieces('Send the new layout now', parts, [{ start: 9, end: 15 }], 0);
  expect(pieces.map((p) => p.text).join('')).toBe('Send the new layout now');
  expect(pieces.filter((p) => p.hidden).map((p) => p.text)).toEqual(['new la']);
  const shifted = cutPieces('cover now', null, [{ start: 100, end: 105 }], 100);
  expect(shifted.filter((p) => p.hidden).map((p) => p.text)).toEqual(['cover']);
});

it('resolves the fill and keeps the legacy gradient switch', () => {
  expect(fillConfig({}).kind).toBe('color');
  expect(fillConfig({ gradient: true }).kind).toBe('gradient');
  expect(fillConfig({ fill: 'gradient' }).kind).toBe('gradient');
  expect(fillConfig({ fill: 'image', fillImage: 'ast_x' }).kind).toBe('color');
  expect(fillConfig({ fill: 'image', fillImage: 'ast_x' }, { ast_x: '/a.png' }).kind).toBe('image');
  expect(
    fillConfig({ fill: 'image', fillImage: 'ast_x', fillImageScale: 0.2 }, { ast_x: '/a.png' }).scale,
  ).toBe(1);
});

it('covers the block with the picture, then zooms and pans it', () => {
  const g = coverGeometry(400, 100, 200, 200, 1, 0, 0);
  expect(g).toEqual({ w: 400, h: 400, ox: 0, oy: -150 });
  expect(coverGeometry(400, 100, 200, 200, 1, 0, -100).oy).toBe(0);
  expect(coverGeometry(400, 100, 200, 200, 1, 0, 100).oy).toBe(-300);
  const zoom = coverGeometry(400, 100, 200, 200, 2, 0, 0);
  expect(zoom.w).toBe(800);
  expect(zoom.ox).toBe(-200);
  expect(coverGeometry(400, 100, 200, 200, 1, 100, 0).ox).toBe(0);
});

const props = {
  text: 'Make every frame count.',
  mode: 'none',
  cursor: false,
  highlight: 'frame',
  highlightColor: '#ffd166',
  color: '#ffffff',
  fontSize: 64,
  fontWeight: 600,
};

it('renders old projects unchanged: no overlay, no probe, no waveform', () => {
  for (const frame of [0, 60, 119]) {
    const html = renderToStaticMarkup(<TypeText {...base} frame={frame} props={props} />);
    expect(html).not.toContain('word-fx');
    expect(html).not.toContain('wave-cursor');
    expect(html).toContain('frame');
  }
  const typing = renderToStaticMarkup(
    <TypeText {...base} props={{ ...props, mode: 'type', cursor: true }} />,
  );
  expect(typing).not.toContain('wave-cursor');
});

it('renders the waveform cursor after the caret while typing and removes it when typing ends', () => {
  const typing = {
    ...props,
    mode: 'type',
    cursor: true,
    cursorStyle: 'waveform',
    cursorBars: 6,
    charsPerSecond: 24,
  };
  const mid = renderToStaticMarkup(<TypeText {...base} frame={10} props={typing} />);
  expect(mid).toContain('wave-cursor');
  expect(mid.match(/wave-bar/g)).toHaveLength(6);
  const done = renderToStaticMarkup(<TypeText {...base} frame={119} props={typing} />);
  expect(done).not.toContain('wave-cursor');
});

it('renders word effect props at frame 0 and at the last frame without errors', () => {
  for (const fx of ['glitch', 'shimmer', 'bounceDot']) {
    for (const frame of [0, 20, 119]) {
      const html = renderToStaticMarkup(
        <TypeText {...base} frame={frame} props={{ ...props, fx, fxStart: 10, fxFrames: 20 }} />,
      );
      expect(html).toContain('Make every');
    }
  }
});

it('fills letters with the picture and keeps the text readable', () => {
  const html = renderToStaticMarkup(
    <TypeText
      {...base}
      props={{ ...props, fill: 'image', fillImage: 'ast_pic', fillImageScale: 1.5 }}
      assetUrls={{ ast_pic: '/pic.png' }}
    />,
  );
  expect(html).toContain('background-clip:text');
  expect(html).toContain('/pic.png');
  expect(html).toContain('Make every');
});

const moving = (extra: Record<string, unknown>) => ({
  cfg: motionConfig({ enter: 'pop', enterStagger: 4, enterFrames: 18, ...extra }),
  fps: 30,
  fontSize: 64,
  legacyStagger: null,
});
const sentence = 'Make every frame count.';
const everyRange = { start: 5, end: 10 };

const at = (
  text: string,
  range: { start: number; end: number },
  frame: number,
  m: ReturnType<typeof moving>,
) => charMotion(text, frame, m).slice(range.start, range.end);

it('follows enter, exit and emphasis moves: the effect fades in with its word and out with it', () => {
  const enter = moving({});
  expect(at(sentence, everyRange, 0, enter).every((c) => c.opacity === 0)).toBe(true);
  const mid = at(sentence, everyRange, 5, enter)[0]?.opacity ?? -1;
  expect(mid).toBeGreaterThan(0);
  expect(mid).toBeLessThan(1);
  expect(at(sentence, everyRange, 119, enter).every((c) => c.opacity === 1 && c.sx === 1 && c.sy === 1)).toBe(
    true,
  );
  const exit = moving({ enter: 'inherit', exit: 'collapse', exitStart: 60, exitFrames: 18, exitStagger: 2 });
  expect(at(sentence, everyRange, 59, exit)[0]?.opacity).toBe(1);
  expect(at(sentence, everyRange, 119, exit)[0]?.opacity).toBe(0);
  const grow = moving({ enter: 'inherit', emphasisWords: 'every', emphasisScale: 2, emphasisAt: 10 });
  expect(at(sentence, everyRange, 0, grow)[0]?.sy).toBe(1);
  expect(at(sentence, everyRange, 119, grow)[0]?.sy).toBeCloseTo(2, 1);
  expect(at(sentence, { start: 0, end: 4 }, 119, grow)[0]?.sy).toBe(1);
});

it('keeps the emphasis size on letters that also enter by letter (review: letters overwrote the parent scale)', () => {
  const m = moving({
    enter: 'rise',
    enterUnit: 'letter',
    enterStagger: 0,
    emphasisWords: 'blue',
    emphasisScale: 2,
    emphasisAt: 0,
    emphasisFrames: 5,
  });
  for (const c of charMotion('blue', 31, m)) expect(c).toMatchObject({ opacity: 1, sx: 2, sy: 2 });
  // Sibling letters keep their own opacity: with a stagger the later letters are still hidden.
  const staggered = moving({
    ...{ enter: 'rise', enterUnit: 'letter' },
    enterStagger: 6,
    emphasisWords: 'blue',
  });
  const early = charMotion('blue', 4, staggered).map((c) => c.opacity);
  expect(early[0]).toBeGreaterThan(early[3] ?? 1);
});

it('composes word and letter transforms of one glyph', () => {
  const m = moving({
    enter: 'pop',
    enterUnit: 'word',
    exit: 'collapse',
    exitUnit: 'letter',
    exitStart: 0,
    exitFrames: 40,
  });
  const a = charMotion('blue', 20, m)[0];
  const word = charMotion('blue', 20, moving({ enter: 'pop', enterUnit: 'word' }))[0];
  expect(a?.opacity).toBeLessThanOrEqual(word?.opacity ?? 0);
});

it('hides the effect while the word is still hidden by a delayed word reveal (review: startFrame offset)', () => {
  const reveal = {
    cfg: motionConfig({ startFrame: 60 }),
    fps: 30,
    fontSize: 64,
    legacyStagger: 5,
  };
  expect(charMotion('blue', 31, reveal).every((c) => c.opacity === 0)).toBe(true);
  expect(charMotion('blue', 59, reveal).every((c) => c.opacity === 0)).toBe(true);
  expect((charMotion('blue', 66, reveal)[0]?.opacity ?? 0) > 0).toBe(true);
  expect(charMotion('blue', 119, reveal).every((c) => c.opacity === 1)).toBe(true);
});

it('segments by grapheme, never splitting a surrogate pair or a combined mark', () => {
  expect(graphemes('\u{1F680}', 3)).toEqual([{ start: 3, end: 5, ch: '\u{1F680}' }]);
  expect(graphemes('e\u0301a').map((g) => g.ch)).toEqual(['e\u0301', 'a']);
  expect(graphemes('\u{1F469}\u200D\u{1F4BB}x').map((g) => g.ch)).toEqual(['\u{1F469}\u200D\u{1F4BB}', 'x']);
  for (const g of graphemes('a\u{1F680}b\u{1F1E9}\u{1F1EA}')) {
    const code = g.ch.charCodeAt(g.ch.length - 1);
    expect(code >= 0xd800 && code <= 0xdbff).toBe(false);
  }
});

it('treats zero intensity as no effect at all', () => {
  for (const fx of ['glitch', 'shimmer', 'bounceDot'])
    expect(wordFxConfig({ fx, fxIntensity: 0 })).toBeNull();
  expect(wordFxConfig({ fx: 'shimmer', fxIntensity: 0.01 })).not.toBeNull();
  const html = renderToStaticMarkup(
    <TypeText
      {...base}
      frame={31}
      props={{ ...props, fx: 'shimmer', fxWords: 'every', fxIntensity: 0, fxStart: 20 }}
    />,
  );
  expect(html).not.toContain('visibility:hidden');
  expect(html).toBe(renderToStaticMarkup(<TypeText {...base} frame={31} props={props} />));
});

it('renders a clip saved before the word effect fields existed exactly like the defaults', () => {
  const old = { ...props, fontWeight: '600', transparent: true } as Record<string, string | number | boolean>;
  const fields = TEMPLATE_CATALOG.typeText?.fields ?? {};
  const filled = materializeProps(fields, old);
  for (const key of ['fx', 'fill', 'cursorStyle', 'fxWords', 'fillImageScale', 'cursorBars'])
    expect(old).not.toHaveProperty(key);
  // Backfilled with defaults, the old props pass the strict schema the writer uses.
  expect(schemaFor(fields).safeParse(filled).success).toBe(true);
  for (const frame of [0, 45, 119]) {
    expect(renderToStaticMarkup(<TypeText {...base} frame={frame} props={old} />)).toBe(
      renderToStaticMarkup(<TypeText {...base} frame={frame} props={filled} />),
    );
  }
});

it('renders word effects together with enter, exit and emphasis without errors, on every frame of the run', () => {
  const choreo = {
    ...props,
    highlight: 'every',
    enter: 'rise',
    exit: 'collapse',
    exitStart: 70,
    emphasisWords: 'every',
    emphasisScale: 1.4,
    fxStart: 20,
    fxFrames: 20,
  };
  for (const fx of ['glitch', 'shimmer', 'bounceDot']) {
    for (const frame of [0, 20, 39, 40, 80, 119]) {
      const html = renderToStaticMarkup(<TypeText {...base} frame={frame} props={{ ...choreo, fx }} />);
      expect(html).toContain('Make');
    }
  }
});

it('clips the picture to each word while words move and keeps the waveform cursor', () => {
  const html = renderToStaticMarkup(
    <TypeText
      {...base}
      frame={60}
      props={{ ...props, enter: 'rise', fill: 'image', fillImage: 'ast_pic', fillImageX: 40 }}
      assetUrls={{ ast_pic: '/pic.png' }}
    />,
  );
  expect(html).toContain('/pic.png');
  expect(html).toContain('background-size:cover');
  expect(html).toContain('background-position:70% 50%');
  const cursor = renderToStaticMarkup(
    <TypeText
      {...base}
      frame={10}
      props={{ ...props, mode: 'type', cursor: true, cursorStyle: 'waveform', exit: 'fade', exitStart: 110 }}
    />,
  );
  expect(cursor).toContain('wave-cursor');
});
