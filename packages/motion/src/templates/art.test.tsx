import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { cropMarkSegments, enterState, finPoints, hash01, mix, mix3, windowProgress } from './artMath';
import { CropMarks } from './CropMarks';
import { PosterArt, titleSize } from './PosterArt';
import { Shape, shapeBox } from './Shape';

const base = { frame: 0, duration: 120, fps: 30, width: 1280, height: 720 };
const propsOf = (id: string, patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG[id]?.fields ?? {}, patch);

it('mixes colours and hashes deterministically', () => {
  expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  expect(mix3('#ff0000', '#00ff00', '#0000ff', 0)).toBe('#ff0000');
  expect(mix3('#ff0000', '#00ff00', '#0000ff', 1)).toBe('#0000ff');
  expect(hash01(7, 3)).toBe(hash01(7, 3));
  expect(hash01(7, 3)).not.toBe(hash01(8, 3));
});

it('builds fins that taper to the centre and rays of constant width', () => {
  const fin = finPoints(100, 0, 1, 0.3, 0.7, 10);
  const radii = fin.map(([x, y]) => Math.hypot(x, y));
  expect(Math.max(...radii)).toBeCloseTo(100, 0);
  expect(Math.min(...radii)).toBeCloseTo(0, 5);
  expect(finPoints(100, 0, 1, 0.3, 0.7, 10)).toEqual(fin);
});

it('places eight crop marks clear of the rectangle', () => {
  const segs = cropMarkSegments(500, 650, 14, 34);
  expect(segs).toHaveLength(8);
  for (const s of segs) {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    expect(len).toBeCloseTo(34);
    const inside = (x: number, y: number) => Math.abs(x) < 250 && Math.abs(y) < 325;
    expect(inside(s.x1, s.y1) && inside(s.x2, s.y2)).toBe(false);
  }
});

it('times the entrance windows', () => {
  expect(windowProgress(5, 10, 20)).toBe(0);
  expect(windowProgress(40, 10, 20)).toBe(1);
  expect(enterState('none', 0, 10, 20)).toEqual({ opacity: 1, scale: 1, wipe: 1 });
  expect(enterState('grow', 0, 10, 20).scale).toBe(0);
  expect(enterState('grow', 30, 10, 20).scale).toBe(1);
  expect(enterState('fade', 20, 10, 20).opacity).toBeGreaterThan(0.5);
  expect(enterState('wipe', 10, 10, 20).wipe).toBe(0);
});

it('sizes shapes per kind', () => {
  expect(shapeBox('circle', 200, 50, 9, 1280)).toMatchObject({
    width: 200,
    height: 200,
    borderRadius: '50%',
  });
  expect(shapeBox('band', 200, 120, 9, 1280)).toMatchObject({ width: 1280, height: 120, borderRadius: 0 });
  expect(shapeBox('roundedRect', 200, 80, 9, 1280).borderRadius).toBe(9);
  expect(shapeBox('line', 300, 0, 9, 1280).height).toBe(1);
});

it('renders every poster pattern deterministically at the first and last frame', () => {
  for (const pattern of ['spiral', 'rings', 'rays', 'waves', 'blobs']) {
    const props = propsOf('posterArt', { pattern });
    const first = renderToStaticMarkup(<PosterArt {...base} props={props} />);
    expect(first).toBe(renderToStaticMarkup(<PosterArt {...base} props={props} />));
    expect(first).toContain('VORTEX');
    expect(first).toContain('Issue 08');
    expect(first).toContain('Gradient id=');
    const last = renderToStaticMarkup(<PosterArt {...base} frame={119} props={props} />);
    expect(last).not.toBe(first);
  }
  const still = propsOf('posterArt', { rotateSpeed: 0, pattern: 'spiral' });
  expect(renderToStaticMarkup(<PosterArt {...base} frame={0} props={still} />)).toBe(
    renderToStaticMarkup(<PosterArt {...base} frame={119} props={still} />),
  );
  expect(titleSize('VORTEX', 500, 650)).toBeLessThanOrEqual(65);
  expect(titleSize('A VERY LONG MAGAZINE NAME', 500, 650)).toBeLessThan(titleSize('VORTEX', 500, 650));
});

it('draws crop marks in from nothing to full length', () => {
  const props = propsOf('cropMarks', { drawStart: 10, drawFrames: 20 });
  expect(renderToStaticMarkup(<CropMarks {...base} frame={0} props={props} />)).not.toContain('<line');
  const mid = renderToStaticMarkup(<CropMarks {...base} frame={20} props={props} />);
  expect(mid.match(/<line/g)).toHaveLength(8);
  expect(mid).toContain('<rect');
  const end = renderToStaticMarkup(<CropMarks {...base} frame={119} props={props} />);
  expect(end).toContain('stroke-dashoffset="0"');
});

it('renders shapes with gradients, enter animations and overlays', () => {
  const flat = renderToStaticMarkup(<Shape {...base} props={propsOf('shape')} />);
  expect(flat).toContain('data-shape="roundedRect"');
  expect(flat).toContain('border-radius:28px');
  const dim = renderToStaticMarkup(
    <Shape
      {...base}
      props={propsOf('shape', { kind: 'band', fill: '#000000', opacity: 0.4, height: 4000 })}
    />,
  );
  expect(dim).toContain('opacity:0.4');
  expect(dim).toContain('width:1280px');
  const grad = renderToStaticMarkup(
    <Shape {...base} props={propsOf('shape', { gradient: 'linear', angle: 180 })} />,
  );
  expect(grad).toContain('linear-gradient(180deg');
  const radial = renderToStaticMarkup(<Shape {...base} props={propsOf('shape', { gradient: 'radial' })} />);
  expect(radial).toContain('radial-gradient');
  const growing = (frame: number) =>
    renderToStaticMarkup(
      <Shape
        {...base}
        frame={frame}
        props={propsOf('shape', { enter: 'grow', enterStart: 10, enterFrames: 20 })}
      />,
    );
  expect(growing(0)).toContain('scale(0)');
  expect(growing(119)).toContain('scale(1)');
  const wipe = renderToStaticMarkup(
    <Shape
      {...base}
      frame={15}
      props={propsOf('shape', { enter: 'wipe', enterStart: 10, enterFrames: 20 })}
    />,
  );
  expect(wipe).toContain('clip-path:inset(');
});
