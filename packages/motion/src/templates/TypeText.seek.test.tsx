// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TypeText } from './TypeText';

// jsdom has no layout: count the measurements instead (each one reads the client rects of every phrase range).
let measurements = 0;
let ranges: unknown[] = [];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  measurements = 0;
  ranges = [];
  const proto = Range.prototype as unknown as { getClientRects?: () => unknown };
  proto.getClientRects = function (this: Range) {
    measurements += 1;
    ranges.push(this.toString());
    return [{ left: 0, top: 0, width: 10, height: 10 }];
  };
});
afterEach(() => vi.restoreAllMocks());

const base = { duration: 120, fps: 30, width: 640, height: 360 };
// "red blue" types one character every 10 frames; the emphasis finishes at frame 5, long before typing does.
const props = {
  text: 'red blue',
  mode: 'type',
  charsPerSecond: 3,
  fontSize: 40,
  cursor: false,
  emphasisWords: 'blue',
  emphasisScale: 2,
  emphasisAt: 0,
  emphasisFrames: 5,
  annotate: 'box',
  annotateWords: 'blue',
};

it('re-measures annotations when typing reveals more text after the motion has settled', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<TypeText {...base} frame={5} props={props} />));
  const afterFive = measurements;
  expect(afterFive).toBeGreaterThan(0);
  await act(async () => root.render(<TypeText {...base} frame={90} props={props} />));
  expect(measurements).toBeGreaterThan(afterFive);
  // The last measurement saw the fully typed text, like a fresh mount at frame 90.
  expect(ranges.at(-1)).toBe('blue');
  const sequential = host.textContent;
  await act(async () => root.unmount());

  const fresh = document.createElement('div');
  document.body.append(fresh);
  const root2 = createRoot(fresh);
  await act(async () => root2.render(<TypeText {...base} frame={90} props={props} />));
  expect(fresh.textContent).toBe(sequential);
  await act(async () => root2.unmount());
});
