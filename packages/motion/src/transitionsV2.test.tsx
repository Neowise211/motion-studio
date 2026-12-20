import { type Transition, TransitionSchema } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reveal } from './TimelineComposition';
import { EdgeOverlay, needsOverlay } from './TransitionEdge';
import {
  gridDimensions,
  gridWipeTiles,
  halftoneSpiralDots,
  isV2Transition,
  V2_TRANSITION_KINDS,
  WhipPanFilter,
  whipPanBlur,
} from './transitionsV2';

const SIZES = [
  { label: '16:9', width: 1920, height: 1080 },
  { label: '9:16', width: 1080, height: 1920 },
] as const;

const PROGRESS_STEPS = [0, 0.25, 0.5, 0.75, 1] as const;
const FRAMES = 21; // (21 - 1) = 20 so 0, 5, 10, 15, 20 give exact 0, 0.25, 0.5, 0.75, 1.0

function makeEdge(kind: Transition['kind'], options?: Transition['options'], id = `trn_${kind}`): Transition {
  return TransitionSchema.parse({
    id,
    left: 'clip_a',
    right: 'clip_b',
    frames: FRAMES,
    kind,
    ...(options ? { options } : {}),
  });
}

function collectSvgIds(markup: string): string[] {
  const ids: string[] = [];
  for (const match of markup.matchAll(/\bid="([^"]+)"/g)) {
    if (match[1]) ids.push(match[1]);
  }
  return ids;
}

function assertCleanOutput(value: string) {
  expect(value).not.toMatch(/\bNaN\b/);
  expect(value).not.toMatch(/\bInfinity\b/);
  expect(value).not.toMatch(/undefined/);
}

describe('TransitionSchema v2 kinds', () => {
  it('accepts all 5 new transition kinds with and without options', () => {
    for (const kind of V2_TRANSITION_KINDS) {
      expect(isV2Transition(kind)).toBe(true);
      const plain = makeEdge(kind);
      expect(plain.kind).toBe(kind);
      const configured = makeEdge(kind, {
        direction: 'up',
        edgeColor: '#ff9e3d',
        edgeColor2: '#fff1b8',
        waves: 5,
        centerX: 0.3,
        centerY: 0.7,
        easing: 'easeInOut',
      });
      expect(configured.kind).toBe(kind);
    }
  });
});

describe('needsOverlay', () => {
  it('reports overlays correctly for all v2 transitions without requiring options', () => {
    expect(needsOverlay(makeEdge('whipPan'))).toBe(false);
    expect(needsOverlay(makeEdge('zoomBlur'))).toBe(false);
    expect(needsOverlay(makeEdge('filmBurn'))).toBe(true);
    expect(needsOverlay(makeEdge('gridWipe'))).toBe(true);
    expect(needsOverlay(makeEdge('halftoneSpiral'))).toBe(true);
  });
});

describe('determinism and clean SVG/style output', () => {
  for (const size of SIZES) {
    for (const kind of V2_TRANSITION_KINDS) {
      it(`${kind} is deterministic with zero NaN in ${size.label}`, () => {
        const edge = makeEdge(kind);
        for (const p of PROGRESS_STEPS) {
          const local = Math.round(p * (FRAMES - 1));
          const outStyle = reveal(edge, local, false, `${edge.id}-out`, size);
          const inStyle = reveal(edge, local, true, `${edge.id}-in`, size);
          assertCleanOutput(JSON.stringify(outStyle));
          assertCleanOutput(JSON.stringify(inStyle));
          expect(reveal(edge, local, false, `${edge.id}-out`, size)).toEqual(outStyle);
          expect(reveal(edge, local, true, `${edge.id}-in`, size)).toEqual(inStyle);

          if (needsOverlay(edge)) {
            const first = renderToStaticMarkup(
              <EdgeOverlay edge={edge} progress={p} id={edge.id} size={size} />,
            );
            const second = renderToStaticMarkup(
              <EdgeOverlay edge={edge} progress={p} id={edge.id} size={size} />,
            );
            expect(second).toBe(first);
            assertCleanOutput(first);
          }
          if (kind === 'whipPan' && inStyle.filter) {
            const blur = whipPanBlur(edge, p, size);
            const first = renderToStaticMarkup(
              <WhipPanFilter id={`${edge.id}-in`} stdX={blur.x} stdY={blur.y} />,
            );
            const second = renderToStaticMarkup(
              <WhipPanFilter id={`${edge.id}-in`} stdX={blur.x} stdY={blur.y} />,
            );
            expect(second).toBe(first);
            assertCleanOutput(first);
          }
        }
      });
    }
  }
});

describe('unique SVG IDs across multiple transitions', () => {
  it('generates collision-free IDs when multiple transitions mount together', () => {
    const size = { width: 1920, height: 1080 };
    const markup = renderToStaticMarkup(
      <div>
        <EdgeOverlay edge={makeEdge('filmBurn', undefined, 'trn_1')} progress={0.5} id="trn_1" size={size} />
        <EdgeOverlay edge={makeEdge('filmBurn', undefined, 'trn_2')} progress={0.5} id="trn_2" size={size} />
        <EdgeOverlay edge={makeEdge('gridWipe', undefined, 'trn_3')} progress={0.5} id="trn_3" size={size} />
        <EdgeOverlay edge={makeEdge('gridWipe', undefined, 'trn_4')} progress={0.5} id="trn_4" size={size} />
        <EdgeOverlay
          edge={makeEdge('halftoneSpiral', undefined, 'trn_5')}
          progress={0.5}
          id="trn_5"
          size={size}
        />
        <EdgeOverlay
          edge={makeEdge('halftoneSpiral', undefined, 'trn_6')}
          progress={0.5}
          id="trn_6"
          size={size}
        />
        <WhipPanFilter id="trn_7" stdX={40} stdY={0} />
        <WhipPanFilter id="trn_8" stdX={0} stdY={30} />
      </div>,
    );
    const ids = collectSvgIds(markup);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('whipPan', () => {
  const size = { width: 1920, height: 1080 };

  it('slides both layers and peaks directional blur at midpoint', () => {
    const edge = makeEdge('whipPan', { direction: 'left' });
    expect(reveal(edge, 0, false, 'a', size)).toEqual({ transform: 'translate(0%, 0%)', filter: undefined });
    expect(reveal(edge, 0, true, 'b', size)).toEqual({ transform: 'translate(100%, 0%)', filter: undefined });
    expect(reveal(edge, 20, false, 'a', size)).toEqual({
      transform: 'translate(-100%, 0%)',
      filter: undefined,
    });
    expect(reveal(edge, 20, true, 'b', size)).toEqual({ transform: 'translate(0%, 0%)', filter: undefined });

    const midIn = reveal(edge, 10, true, 'b', size);
    expect(midIn.filter).toBe('url(#b-whip)');
    expect(midIn.transform).toBe('translate(50%, 0%)');
    expect(whipPanBlur(edge, 0, size)).toEqual({ x: 0, y: 0 });
    expect(whipPanBlur(edge, 0.5, size).x).toBeGreaterThan(20);
    expect(whipPanBlur(edge, 0.5, size).y).toBe(0);
    expect(whipPanBlur(edge, 1, size)).toEqual({ x: 0, y: 0 });
  });

  it('blurs vertically for up/down whip pans', () => {
    const up = makeEdge('whipPan', { direction: 'up' });
    const down = makeEdge('whipPan', { direction: 'down' });
    expect(whipPanBlur(up, 0.5, size).x).toBe(0);
    expect(whipPanBlur(up, 0.5, size).y).toBeGreaterThan(15);
    expect(reveal(up, 0, true, 'b', size).transform).toBe('translate(0%, 100%)');
    expect(reveal(down, 0, true, 'b', size).transform).toBe('translate(0%, -100%)');
  });
});

describe('filmBurn', () => {
  const size = { width: 1920, height: 1080 };

  it('keeps outgoing opaque, cross-reveals incoming, and peaks flare at midpoint', () => {
    const edge = makeEdge('filmBurn');
    expect(reveal(edge, 0, false, 'a', size)).toEqual({ opacity: 1, filter: undefined });
    expect(reveal(edge, 0, true, 'b', size)).toEqual({ opacity: 0, filter: undefined });
    expect(reveal(edge, 10, false, 'a', size).opacity).toBe(1);
    expect(reveal(edge, 10, true, 'b', size).opacity).toBe(0.5);
    expect(reveal(edge, 10, true, 'b', size).filter).toContain('brightness(');
    expect(reveal(edge, 20, true, 'b', size)).toEqual({ opacity: 1, filter: undefined });

    const startSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={0} id="fb" size={size} />);
    const midSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={0.5} id="fb" size={size} />);
    const endSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={1} id="fb" size={size} />);
    expect(startSvg).not.toContain('<rect');
    expect(endSvg).not.toContain('<rect');
    expect(midSvg).toContain('mix-blend-mode:screen');
    expect(midSvg).toContain('#ff9e3d');
    expect(midSvg).toContain('#fff1b8');
    expect(midSvg).toContain('<rect');
  });

  it('respects custom edgeColor, edgeColor2 and centre', () => {
    const edge = makeEdge('filmBurn', {
      edgeColor: '#ff5500',
      edgeColor2: '#ffe082',
      centerX: 0.25,
      centerY: 0.75,
    });
    const svg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={0.5} id="fb2" size={size} />);
    expect(svg).toContain('#ff5500');
    expect(svg).toContain('#ffe082');
    expect(svg).toContain('cx="480"');
    expect(svg).toContain('cy="810"');
  });
});

describe('gridWipe', () => {
  it('uses 6x4 for 16:9 and 4x6 for 9:16 by default, and honours waves density', () => {
    const plain = makeEdge('gridWipe');
    expect(gridDimensions(plain, { width: 1920, height: 1080 })).toEqual({ cols: 6, rows: 4 });
    expect(gridDimensions(plain, { width: 1080, height: 1920 })).toEqual({ cols: 4, rows: 6 });

    const dense = makeEdge('gridWipe', { waves: 8 });
    const d = gridDimensions(dense, { width: 1920, height: 1080 });
    expect(d.cols).toBe(8);
    expect(d.rows).toBeGreaterThanOrEqual(4);
  });

  it('reveals zero tiles at 0, staggered subset at 0.5, and full rect at 1', () => {
    const size = { width: 1920, height: 1080 };
    const edge = makeEdge('gridWipe', { direction: 'right', edgeColor: '#38bdf8' });
    expect(gridWipeTiles(edge, 0, size)).toHaveLength(0);
    const mid = gridWipeTiles(edge, 0.5, size);
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.length).toBeLessThan(24);
    expect(gridWipeTiles(edge, 1, size)).toHaveLength(24);
    expect(reveal(edge, 10, true, 'gw', size)).toEqual({ clipPath: 'url(#gw-clip)' });
    expect(reveal(edge, 10, false, 'gw', size)).toEqual({});

    const endSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={1} id="gw" size={size} />);
    expect(endSvg).toContain('<rect x="0" y="0" width="1920" height="1080"');
    const midSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={0.5} id="gw" size={size} />);
    expect(midSvg).toContain('stroke="#38bdf8"');
  });

  it('reverses diagonal stagger for left direction', () => {
    const size = { width: 1920, height: 1080 };
    const rightTiles = gridWipeTiles(makeEdge('gridWipe', { direction: 'right' }), 0.2, size);
    const leftTiles = gridWipeTiles(makeEdge('gridWipe', { direction: 'left' }), 0.2, size);
    const avgX = (tiles: typeof rightTiles) => tiles.reduce((s, t) => s + t.col, 0) / tiles.length;
    expect(avgX(rightTiles)).toBeLessThan(avgX(leftTiles));
  });
});

describe('zoomBlur', () => {
  const size = { width: 1920, height: 1080 };

  it('zooms outgoing up, snaps incoming down to 1x, and peaks blur at midpoint', () => {
    const edge = makeEdge('zoomBlur');
    expect(reveal(edge, 0, false, 'a', size)).toEqual({
      transform: 'scale(1)',
      opacity: 1,
      filter: undefined,
    });
    expect(reveal(edge, 0, true, 'b', size)).toEqual({
      transform: 'scale(1.5)',
      opacity: 0,
      filter: undefined,
    });
    const midOut = reveal(edge, 10, false, 'a', size);
    const midIn = reveal(edge, 10, true, 'b', size);
    expect(midOut.opacity).toBe(1);
    expect(midIn.opacity).toBe(0.5);
    expect(midOut.filter).toMatch(/^blur\(\d+(\.\d+)?px\)$/);
    expect(midIn.filter).toBe(midOut.filter);
    expect(reveal(edge, 20, false, 'a', size).transform).toBe('scale(1.5)');
    expect(reveal(edge, 20, true, 'b', size)).toEqual({
      transform: 'scale(1)',
      opacity: 1,
      filter: undefined,
    });
  });
});

describe('halftoneSpiral', () => {
  it('sweeps variable-radius dots from centre to full coverage in 16:9 and 9:16', () => {
    for (const size of SIZES) {
      const edge = makeEdge('halftoneSpiral', {
        edgeColor: '#ff0066',
        edgeColor2: '#ffcc00',
        centerX: 0.5,
        centerY: 0.5,
        waves: 3,
      });
      expect(halftoneSpiralDots(edge, 0, size)).toHaveLength(0);
      const early = halftoneSpiralDots(edge, 0.25, size);
      const mid = halftoneSpiralDots(edge, 0.5, size);
      const full = halftoneSpiralDots(edge, 1, size);
      expect(mid.length).toBeGreaterThan(early.length);
      expect(full.length).toBeGreaterThan(mid.length);

      expect(reveal(edge, 10, true, 'hs', size)).toEqual({ clipPath: 'url(#hs-clip)' });
      expect(reveal(edge, 10, false, 'hs', size)).toEqual({});

      const midSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={0.5} id="hs" size={size} />);
      expect(midSvg).toContain('<circle');
      expect(midSvg).toContain('rgba(');
      const endSvg = renderToStaticMarkup(<EdgeOverlay edge={edge} progress={1} id="hs" size={size} />);
      expect(endSvg).toContain(`<rect x="0" y="0" width="${size.width}" height="${size.height}"`);
    }
  });
});
