import { expect, it } from 'vitest';
import { EasingSchema } from './model';
import { channelValueAt, EASE } from './time';

const NEW = ['backOut', 'backIn', 'backInOut', 'elasticOut', 'bounceOut'] as const;
const sample = (f: (x: number) => number) => Array.from({ length: 201 }, (_, i) => f(i / 200));

it('accepts the new easing names in the schema', () => {
  for (const name of NEW) expect(EasingSchema.safeParse(name).success).toBe(true);
  expect(EasingSchema.safeParse('wobble').success).toBe(false);
});

it('starts at 0 and ends at 1 for every new curve', () => {
  for (const name of NEW) {
    const f = EASE[name] as (x: number) => number;
    expect(f(0)).toBeCloseTo(0, 6);
    expect(f(1)).toBeCloseTo(1, 6);
  }
});

it('overshoots past 1 for backOut, elasticOut and backInOut, and under 0 for backIn and backInOut', () => {
  expect(Math.max(...sample(EASE.backOut as (x: number) => number))).toBeGreaterThan(1.05);
  expect(Math.max(...sample(EASE.elasticOut as (x: number) => number))).toBeGreaterThan(1.05);
  expect(Math.max(...sample(EASE.backInOut as (x: number) => number))).toBeGreaterThan(1.05);
  expect(Math.min(...sample(EASE.backIn as (x: number) => number))).toBeLessThan(-0.05);
  expect(Math.min(...sample(EASE.backInOut as (x: number) => number))).toBeLessThan(-0.05);
  expect(Math.max(...sample(EASE.backIn as (x: number) => number))).toBeLessThanOrEqual(1);
});

it('keeps bounceOut within 0..1 while it rebounds', () => {
  const values = sample(EASE.bounceOut as (x: number) => number);
  expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...values)).toBeLessThanOrEqual(1 + 1e-9);
  // Not monotonic: it falls back after the first impact.
  expect((EASE.bounceOut as (x: number) => number)(0.5)).toBeLessThan(
    (EASE.bounceOut as (x: number) => number)(0.36),
  );
});

it('interpolates keyframes with a new ease and overshoots the target value', () => {
  const clip = {
    values: {},
    keys: {
      x: [
        { at: 0, value: 0, ease: 'backOut' as const },
        { at: 30, value: 100, ease: 'linear' as const },
      ],
    },
  };
  expect(channelValueAt(clip, 'x', 0)).toBe(0);
  expect(channelValueAt(clip, 'x', 30)).toBe(100);
  const peak = Math.max(...Array.from({ length: 30 }, (_, i) => channelValueAt(clip, 'x', i)));
  expect(peak).toBeGreaterThan(105);
});
