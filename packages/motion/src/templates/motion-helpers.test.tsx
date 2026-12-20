import { fillTemplateProps, materializeProps } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import pointerGolden from './fixtures/pointer-legacy-main.json';
import { TEMPLATES } from './index';
import { clicksState, Pointer, parsePath, pointerOpacity, waypointPosition } from './Pointer';
import { pathPointAt, Scribble, scribbleCursor, scribblePath, scribbleReveal } from './Scribble';
import { growFactor, Waveform, waveformValues } from './Waveform';

const base = { frame: 0, duration: 75, fps: 30, width: 640, height: 360 };
const PATH = '-300,200@0; 120,-40@20 click; 140,60@40; 140,60@55 click';

it('parses waypoints, sorts them and skips bad entries', () => {
  const pts = parsePath(PATH);
  expect(pts).toHaveLength(4);
  expect(pts[1]).toEqual({ x: 120, y: -40, at: 20, click: true });
  expect(pts[2]?.click).toBe(false);
  expect(parsePath('nonsense; 5,5@10; 1,1@2')).toEqual([
    { x: 1, y: 1, at: 2, click: false },
    { x: 5, y: 5, at: 10, click: false },
  ]);
  expect(parsePath('')).toEqual([]);
});

it('moves the pointer through every waypoint and holds at both ends', () => {
  const pts = parsePath(PATH);
  expect(waypointPosition(-5, pts, 0.3)).toEqual({ x: -300, y: 200 });
  expect(waypointPosition(0, pts, 0.3)).toEqual({ x: -300, y: 200 });
  expect(waypointPosition(20, pts, 0.3)).toEqual({ x: 120, y: -40 });
  expect(waypointPosition(40, pts, 0.3)).toEqual({ x: 140, y: 60 });
  expect(waypointPosition(70, pts, 0.3)).toEqual({ x: 140, y: 60 });
  const mid = waypointPosition(10, pts, 0.3);
  expect(mid.x).toBeGreaterThan(-300);
  expect(mid.x).toBeLessThan(120);
});

it('presses on every click and keeps a click at frame 0', () => {
  expect(clicksState(20, [20, 55]).ripple).toBe(0);
  expect(clicksState(23, [20, 55]).scale).toBeLessThan(1);
  expect(clicksState(45, [20, 55])).toEqual({ scale: 1, ripple: -1 });
  expect(clicksState(55, [20, 55]).ripple).toBe(0);
  expect(clicksState(0, [0]).ripple).toBe(0);
});

it('fades the pointer in and out', () => {
  expect(pointerOpacity(0, 75, 6, 6)).toBeLessThan(1);
  expect(pointerOpacity(10, 75, 6, 6)).toBe(1);
  expect(pointerOpacity(74, 75, 6, 6)).toBeLessThan(0.5);
  expect(pointerOpacity(0, 75, 0, 0)).toBe(1);
});

it('renders a path pointer at the first and last frames', () => {
  const props = {
    style: 'arrow',
    color: '#fff',
    outline: '#111',
    size: 48,
    path: PATH,
    ripple: true,
    rippleColor: '#0ff',
    enter: 6,
    exit: 6,
    curve: 0.3,
  };
  const first = renderToStaticMarkup(<Pointer {...base} frame={0} props={props} />);
  expect(first).toContain('data-testid="pointer"');
  expect(first).not.toContain('pointer-ripple');
  const click = renderToStaticMarkup(<Pointer {...base} frame={22} props={props} />);
  expect(click).toContain('pointer-ripple');
  expect(click).toContain('#0ff');
  const noRipple = renderToStaticMarkup(<Pointer {...base} frame={22} props={{ ...props, ripple: false }} />);
  expect(noRipple).not.toContain('pointer-ripple');
  expect(renderToStaticMarkup(<Pointer {...base} frame={74} props={props} />)).toContain('opacity');
});

it('falls back to from/to when the path is empty', () => {
  const props = {
    style: 'arrow',
    color: '#fff',
    outline: '#111',
    size: 48,
    path: '',
    fromX: -100,
    fromY: 60,
    toX: 120,
    toY: -40,
    moveStart: 10,
    moveFrames: 20,
    curve: 0.2,
    clickAt: 15,
  };
  const html = renderToStaticMarkup(<Pointer {...base} frame={15} props={props} />);
  expect(html).toContain('pointer-ripple');
});

it('draws the loose ellipse deterministically and it overshoots its start', () => {
  const d = scribblePath('ellipseLoose', 400, 200, 0.4, 1.15, 7);
  expect(d).toBe(scribblePath('ellipseLoose', 400, 200, 0.4, 1.15, 7));
  expect(d).not.toBe(scribblePath('ellipse', 400, 200, 0.4, 1.15, 7));
  const start = pathPointAt(d, 0);
  const end = pathPointAt(d, 1);
  // The end does not close exactly on the start.
  expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeGreaterThan(5);
});

it('finds points along a path by fraction of its length', () => {
  const d = 'M0 0L100 0M0 50L0 100';
  expect(pathPointAt(d, 0)).toMatchObject({ x: 0, y: 0 });
  expect(pathPointAt(d, 0.5).x).toBeCloseTo(75, 6);
  expect(pathPointAt(d, 1)).toMatchObject({ x: 0, y: 100 });
});

it('rides the stroke tip, then hides, wiggles or stays', () => {
  const d = scribblePath('underline', 400, 60, 0.2, 1, 3);
  const at = (frame: number, after: string) =>
    scribbleCursor(d, 0, frame, 6, 24, scribbleReveal(frame, 6, 24, 0, 15), after);
  expect(at(0, 'hide')).toBeNull();
  const mid = at(18, 'hide');
  const end = at(30, 'hide');
  expect(mid && end && end.x > mid.x).toBe(true);
  expect(at(40, 'hide')?.opacity).toBe(0);
  expect(at(40, 'stay')?.opacity).toBe(1);
  expect(at(33, 'wiggle')?.tilt).not.toBe(at(33, 'stay')?.tilt);
  expect(at(100, 'wiggle')?.tilt).toBeCloseTo(at(100, 'stay')?.tilt ?? 0, 6);
});

it('renders the scribble cursor only when asked', () => {
  const props = {
    shape: 'ellipseLoose',
    width: 400,
    height: 200,
    color: '#f00',
    strokeWidth: 8,
    roughness: 0.4,
    loops: 1.15,
    rotation: -4,
    seed: 7,
    drawStart: 6,
    drawFrames: 24,
    eraseStart: 0,
    eraseFrames: 15,
    cursorSize: 56,
  };
  expect(
    renderToStaticMarkup(<Scribble {...base} frame={18} props={{ ...props, cursor: 'none' }} />),
  ).not.toContain('scribble-cursor');
  for (const cursor of ['pencil', 'marker', 'hand'])
    expect(
      renderToStaticMarkup(
        <Scribble {...base} frame={18} props={{ ...props, cursor, cursorAfter: 'hide' }} />,
      ),
    ).toContain('scribble-cursor');
  expect(
    renderToStaticMarkup(<Scribble {...base} frame={0} props={{ ...props, cursor: 'pencil' }} />),
  ).not.toContain('scribble-cursor');
});

const wave = {
  count: 10,
  height: 200,
  amplitude: 1,
  taper: 0,
  seed: 7,
  speed: 1,
  growStart: 10,
  growFrames: 20,
};

it('grows bars from flat and collapses them into a flat line', () => {
  expect(growFactor(10, 0, 10, 'fromFlat', 10, 20)).toBe(0);
  expect(growFactor(30, 0, 10, 'fromFlat', 10, 20)).toBe(1);
  expect(growFactor(10, 0, 10, 'toFlat', 10, 20)).toBe(1);
  expect(growFactor(30, 0, 10, 'toFlat', 10, 20)).toBe(0);
  expect(growFactor(0, 0, 10, 'none', 10, 20)).toBe(1);
  // From the centre the middle bars lead.
  expect(growFactor(16, 5, 10, 'fromCenter', 10, 20)).toBeGreaterThan(
    growFactor(16, 0, 10, 'fromCenter', 10, 20),
  );
  expect(growFactor(30, 0, 10, 'fromCenter', 10, 20)).toBe(1);
  const flat = waveformValues(10, { ...wave, grow: 'fromFlat' }).heights;
  expect(Math.max(...flat)).toBeLessThanOrEqual(4);
  const full = waveformValues(30, { ...wave, grow: 'fromFlat' }).heights;
  expect(Math.max(...full)).toBeGreaterThan(50);
});

it('keeps the old bar output when no new field is set and is deterministic', () => {
  const props = {
    count: 12,
    barWidth: 10,
    gap: 4,
    height: 200,
    radius: 4,
    colorFrom: '#111',
    colorTo: '#eee',
    amplitude: 0.8,
    speed: 1,
    taper: 0.3,
    mirror: true,
    seed: 7,
  };
  const html = renderToStaticMarkup(<Waveform {...base} frame={5} props={props} />);
  expect(html).toBe(renderToStaticMarkup(<Waveform {...base} frame={5} props={props} />));
  expect(html).not.toContain('<svg');
  expect(html).toContain('align-items:center');
  expect(
    renderToStaticMarkup(<Waveform {...base} frame={5} props={{ ...props, align: 'bottom' }} />),
  ).toContain('flex-end');
});

it('renders line, dots and divider modes at frame 0 and the last frame', () => {
  const props = {
    count: 24,
    barWidth: 8,
    gap: 4,
    height: 160,
    colorFrom: '#111',
    colorTo: '#eee',
    amplitude: 0.8,
    speed: 1,
    taper: 0.3,
    seed: 7,
    grow: 'fromFlat',
    growStart: 0,
    growFrames: 20,
    blipWidth: 200,
  };
  for (const frame of [0, 119]) {
    expect(
      renderToStaticMarkup(<Waveform {...base} frame={frame} props={{ ...props, style: 'line' }} />),
    ).toContain('waveform-line');
    expect(
      renderToStaticMarkup(<Waveform {...base} frame={frame} props={{ ...props, style: 'dots' }} />),
    ).toContain('waveform-dots');
    expect(
      renderToStaticMarkup(<Waveform {...base} frame={frame} props={{ ...props, lineMode: true }} />),
    ).toContain('waveform-line');
  }
  // Divider line is flat outside the blip: first and last points sit on y = 0.
  const html = renderToStaticMarkup(<Waveform {...base} frame={60} props={{ ...props, lineMode: true }} />);
  const points = /points="([^"]+)"/.exec(html)?.[1] ?? '';
  const list = points.split(' ');
  expect(list[0]).toBe('-320,0');
  expect(list.at(-1)).toBe('320,0');
});

it('rejects oversized or non-finite waypoint numbers and clamps the rest to the field ranges', () => {
  expect(parsePath(`${'9'.repeat(310)},0@0`)).toEqual([]);
  expect(parsePath(`0,${'9'.repeat(40)}@5`)).toEqual([]);
  expect(parsePath(`0,0@${'9'.repeat(40)}`)).toEqual([]);
  expect(parsePath('99999,-99999@99999 click')).toEqual([{ x: 3000, y: -3000, at: 3000, click: true }]);
  const pts = parsePath(`${'9'.repeat(310)},0@0; 10,20@5`);
  expect(pts).toEqual([{ x: 10, y: 20, at: 5, click: false }]);
  const p = waypointPosition(5, parsePath('99999,0@0; -99999,0@10'), 0.3);
  expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
});

it('renders old pointer, scribble, waveform and typeText props through the template defaults', () => {
  const old: Record<string, Record<string, string | number | boolean>> = {
    pointer: {
      style: 'arrow',
      color: '#ffffff',
      outline: '#111111',
      size: 64,
      fromX: -300,
      fromY: 200,
      toX: 80,
      toY: -60,
      moveStart: 6,
      moveFrames: 30,
      curve: 0.3,
      clickAt: 44,
    },
    scribble: {
      shape: 'ellipse',
      width: 520,
      height: 260,
      color: '#e5484d',
      strokeWidth: 10,
      roughness: 0.4,
      loops: 1.15,
      rotation: -4,
      seed: 7,
      drawStart: 6,
      drawFrames: 24,
      eraseStart: 0,
      eraseFrames: 15,
    },
    waveform: {
      seed: 7,
      count: 40,
      barWidth: 12,
      gap: 6,
      height: 280,
      radius: 6,
      colorFrom: '#7c3aed',
      colorTo: '#06b6d4',
      amplitude: 0.8,
      speed: 1,
      taper: 0.35,
      mirror: true,
    },
    typeText: { text: 'Hello there' },
  };
  for (const [id, props] of Object.entries(old)) {
    const def = TEMPLATES[id];
    if (!def) throw new Error(id);
    const Component = def.component;
    for (const frame of [0, 44, 74]) {
      const html = renderToStaticMarkup(
        <Component {...base} frame={frame} props={materializeProps(def.fields, props)} />,
      );
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
    }
  }
});

const OLD_POINTER = {
  style: 'arrow',
  color: '#ff0000',
  outline: '#111111',
  size: 64,
  fromX: -300,
  fromY: 200,
  toX: 80,
  toY: -60,
  moveStart: 6,
  moveFrames: 30,
  curve: 0.3,
  clickAt: 44,
};

it('renders a saved pointer clip byte-identically to the renderer before this PR', () => {
  // fixtures/pointer-legacy-main.json was rendered with Pointer.tsx from main (red pointer, click at frame 44).
  const golden = pointerGolden as Record<string, string>;
  const def = TEMPLATES.pointer;
  if (!def) throw new Error('pointer');
  const filled = fillTemplateProps('pointer', def.fields, OLD_POINTER);
  expect(filled).toMatchObject({ enter: 0, exit: 0, ripple: true, rippleColor: '#ff0000' });
  for (const frame of [0, 44, 74]) {
    expect(renderToStaticMarkup(<Pointer {...base} frame={frame} props={filled} />)).toBe(
      golden[String(frame)],
    );
    // Even the raw stored props (before any backfill) draw the same.
    expect(renderToStaticMarkup(<Pointer {...base} frame={frame} props={OLD_POINTER} />)).toBe(
      golden[String(frame)],
    );
  }
});

it('lets stored or sampled values win over backfilled defaults', () => {
  const def = TEMPLATES.pointer;
  if (!def) throw new Error('pointer');
  // A keyed prop (size sampled to 100 at this frame) next to a field that was never stored (enter).
  const filled = fillTemplateProps('pointer', def.fields, {
    ...OLD_POINTER,
    size: 100,
    rippleColor: '#00ff00',
  });
  expect(filled.size).toBe(100);
  expect(filled.rippleColor).toBe('#00ff00');
  expect(filled.enter).toBe(0);
  expect(fillTemplateProps('pointer', def.fields, { ...OLD_POINTER, enter: 9 }).enter).toBe(9);
});

it('gives every simultaneous waveform its own gradient', () => {
  const props = {
    style: 'line',
    count: 24,
    barWidth: 8,
    gap: 4,
    height: 160,
    amplitude: 0.8,
    speed: 1,
    taper: 0.3,
    seed: 7,
  };
  const html = renderToStaticMarkup(
    <>
      <Waveform {...base} frame={10} props={{ ...props, colorFrom: '#ff0000', colorTo: '#ff0000' }} />
      <Waveform {...base} frame={10} props={{ ...props, colorFrom: '#0000ff', colorTo: '#0000ff' }} />
      <Waveform
        {...base}
        frame={10}
        props={{ ...props, style: 'dots', colorFrom: '#00ff00', colorTo: '#00ff00' }}
      />
    </>,
  );
  const ids = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1] as string);
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(3);
  const colours = ['#ff0000', '#0000ff', '#00ff00'];
  ids.forEach((id, i) => {
    const gradient = html.slice(html.indexOf(`id="${id}"`)).split('</linearGradient>')[0] ?? '';
    expect(gradient).toContain(colours[i] as string);
    expect(html).toContain(`url(#${id})`);
  });
});
