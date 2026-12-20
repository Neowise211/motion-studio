import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import {
  AnnotationLayer,
  annotateConfig,
  annotatePhrases,
  type Box,
  findPhraseRanges,
  mergeLineRects,
} from './textLayout';

const config = annotateConfig({
  annotate: 'circle',
  annotateColor: '#f00',
  annotateWidth: 6,
  annotateStart: 10,
  annotateFrames: 20,
  annotateEraseStart: 60,
  annotateEraseFrames: 10,
  annotatePadding: 8,
  annotateSeed: 3,
});

it('finds phrase ranges case-insensitively, defaulting to the highlight list', () => {
  expect(annotatePhrases({ highlight: 'blue cover' })).toEqual(['blue cover']);
  expect(annotatePhrases({ highlight: 'x', annotateWords: 'a, b' })).toEqual(['a', 'b']);
  expect(findPhraseRanges('Send the Blue Cover to print', ['blue cover', 'nope'])).toEqual([
    [{ start: 9, end: 19 }],
    [],
  ]);
  expect(annotateConfig({ annotate: 'none' })).toBeNull();
});

it('merges client rects into one box per line', () => {
  const rects: Box[] = [
    { x: 100, y: 0, width: 50, height: 20 },
    { x: 150, y: 1, width: 30, height: 20 },
    { x: 0, y: 24, width: 40, height: 20 },
    { x: 0, y: 24, width: 0, height: 20 },
  ];
  expect(mergeLineRects(rects)).toEqual([
    { x: 100, y: 0, width: 80, height: 21 },
    { x: 0, y: 24, width: 40, height: 20 },
  ]);
});

const strokes = (html: string) => html.match(/<path[^>]*>/g) ?? [];
const dash = (tag: string) => Number(/stroke-dasharray="([\d.]+) 2"/.exec(tag)?.[1]);

it('draws one stroke per measured line box, following start, frames and erase', () => {
  if (!config) throw new Error('config');
  const boxes: Box[][] = [
    [
      { x: 100, y: 10, width: 120, height: 40 },
      { x: 0, y: 60, width: 80, height: 40 },
    ],
  ];
  const at = (frame: number) =>
    strokes(renderToStaticMarkup(<AnnotationLayer frame={frame} boxes={boxes} config={config} />));
  expect(at(0)).toHaveLength(2);
  expect(at(0)[0]).toContain('opacity="0"');
  expect(at(0)[0]).toContain('translate(160 30)');
  expect(at(0)[1]).toContain('translate(40 80)');
  // two lines share the 20 draw frames: the second starts after the first finishes
  expect(dash(at(15)[0] as string)).toBeGreaterThan(0);
  expect(at(15)[1]).toContain('opacity="0"');
  expect(dash(at(30)[0] as string)).toBe(1);
  expect(dash(at(30)[1] as string)).toBe(1);
  expect(at(75)[0]).toContain('opacity="0"');
  const circle = at(30)[0];
  const underline = strokes(
    renderToStaticMarkup(
      <AnnotationLayer frame={30} boxes={boxes} config={{ ...config, kind: 'underline' }} />,
    ),
  )[0];
  expect(underline).not.toBe(circle);
  expect(underline).toContain('translate(160 ');
});

it('colours two highlight sets differently in typeText', async () => {
  const { TypeText } = await import('./TypeText');
  const html = renderToStaticMarkup(
    <TypeText
      frame={10}
      duration={60}
      fps={30}
      width={640}
      height={360}
      props={{
        text: 'Send the blue cover to print',
        mode: 'none',
        highlight: 'blue',
        highlightColor: '#111111',
        highlight2: 'print',
        highlightColor2: '#222222',
        highlightUntil: 0,
        annotate: 'none',
        fontFamily: 'Figtree',
        fontWeight: 600,
        color: '#ffffff',
      }}
    />,
  );
  expect(html).toContain('color:#111111">blue');
  expect(html).toContain('color:#222222">print');
});

it('matches phrases that end in punctuation', async () => {
  expect(findPhraseRanges('Pull the thread. Then stop', ['thread.', 'the'])).toEqual([
    [{ start: 9, end: 16 }],
    [{ start: 5, end: 8 }],
  ]);
  expect(findPhraseRanges('catalog cat', ['cat'])).toEqual([[{ start: 8, end: 11 }]]);
  const { TypeText } = await import('./TypeText');
  const html = renderToStaticMarkup(
    <TypeText
      frame={0}
      duration={60}
      fps={30}
      width={640}
      height={360}
      props={{
        text: 'Pull the thread. Then stop',
        mode: 'none',
        highlight: 'thread.',
        highlightColor: '#333333',
        highlightUntil: 0,
        fontFamily: 'Figtree',
        fontWeight: 600,
        color: '#ffffff',
      }}
    />,
  );
  expect(html).toContain('color:#333333">thread.');
});
