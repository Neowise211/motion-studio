import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Checkbox, tickProgress } from './Checkbox';
import { clickState, Pointer, pointerPosition } from './Pointer';
import { Scribble, scribblePath, scribbleReveal } from './Scribble';

const base = { frame: 0, duration: 75, fps: 30, width: 640, height: 360 };

it('creates deterministic seeded scribble paths and reveals then erases by fraction', () => {
  expect(scribblePath('ellipse', 400, 200, 0.4, 1.15, 7)).toBe(
    scribblePath('ellipse', 400, 200, 0.4, 1.15, 7),
  );
  expect(scribblePath('ellipse', 400, 200, 0.4, 1.15, 7)).not.toBe(
    scribblePath('ellipse', 400, 200, 0.4, 1.15, 8),
  );
  expect(scribbleReveal(0, 6, 24, 0, 15)).toEqual({ from: 0, to: 0 });
  expect(scribbleReveal(18, 6, 24, 0, 15).to).toBeGreaterThan(0);
  expect(scribbleReveal(45, 6, 24, 40, 15).from).toBeGreaterThan(0);
  const html = renderToStaticMarkup(
    <Scribble
      {...base}
      frame={18}
      props={{
        shape: 'ellipse',
        width: 400,
        height: 200,
        color: '#f00',
        strokeWidth: 8,
        roughness: 0.4,
        loops: 1.15,
        rotation: 0,
        seed: 7,
        drawStart: 6,
        drawFrames: 24,
        eraseStart: 0,
        eraseFrames: 15,
      }}
    />,
  );
  expect(html).toContain('stroke-dasharray');
});

it('moves pointer through its endpoints and applies click press and ripple', () => {
  const p = { fromX: -100, fromY: 60, toX: 120, toY: -40, moveStart: 10, moveFrames: 20, curve: 0.2 };
  expect(pointerPosition(0, p)).toEqual({ x: -100, y: 60 });
  expect(pointerPosition(30, p)).toEqual({ x: 120, y: -40 });
  const mid = pointerPosition(20, p);
  expect(mid.x).toBeGreaterThan(-100);
  expect(mid.x).toBeLessThan(120);
  expect(clickState(15, 15).scale).toBe(1);
  expect(clickState(18, 15).scale).toBeLessThan(1);
  expect(clickState(15, 15).ripple).toBe(0);
  const html = renderToStaticMarkup(
    <Pointer
      {...base}
      frame={18}
      props={{ style: 'arrow', color: '#fff', outline: '#111', size: 48, ...p, clickAt: 15 }}
    />,
  );
  expect(html).toContain('pointer-ripple');
});

it('draws checkbox tick only after checkAt and supports the no-animation state', () => {
  expect(tickProgress(10, true, 20)).toBe(0);
  expect(tickProgress(24, true, 20)).toBe(0.5);
  expect(tickProgress(30, true, 20)).toBe(1);
  expect(tickProgress(0, true, 0)).toBe(1);
  expect(tickProgress(30, false, 20)).toBe(0);
  const before = renderToStaticMarkup(
    <Checkbox
      {...base}
      frame={10}
      props={{
        label: 'Write draft',
        checked: true,
        checkAt: 20,
        boxColor: '#999',
        tickColor: '#fff',
        fillWhenChecked: true,
        color: '#fff',
        fontFamily: 'Inter',
        fontSize: 32,
        fontWeight: 600,
        highlight: '',
        highlightColor: '#ff0',
      }}
    />,
  );
  expect(before).toContain('opacity="0"');
  const after = renderToStaticMarkup(
    <Checkbox
      {...base}
      frame={30}
      props={{
        label: 'Write draft',
        checked: true,
        checkAt: 20,
        boxColor: '#999',
        tickColor: '#fff',
        fillWhenChecked: true,
        color: '#fff',
        fontFamily: 'Inter',
        fontSize: 32,
        fontWeight: 600,
        highlight: 'draft',
        highlightColor: '#ff0',
      }}
    />,
  );
  expect(after).toContain('opacity="1"');
  expect(after).toContain('color:#ff0');
});
