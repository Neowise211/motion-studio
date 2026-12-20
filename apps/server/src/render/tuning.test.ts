import { expect, it } from 'vitest';
import { defaultConcurrency, etaSeconds, parseConcurrency } from './tuning';

it('derives a safe default worker count from the CPU count', () => {
  expect([1, 2, 4, 8, 10, 32].map(defaultConcurrency)).toEqual([1, 1, 2, 4, 5, 6]);
  expect(defaultConcurrency(0)).toBe(1);
  expect(defaultConcurrency(Number.NaN)).toBe(1);
});

it('accepts a whole-number override and ignores anything else', () => {
  expect(parseConcurrency('3', 10)).toBe(3);
  expect(parseConcurrency(' 12 ', 4)).toBe(12);
  expect(parseConcurrency('99', 4)).toBe(16);
  for (const bad of [undefined, '', '0', '-2', '1.5', 'many', '2x']) expect(parseConcurrency(bad, 8)).toBe(4);
});

it('estimates the remaining time only once there is enough signal', () => {
  expect(etaSeconds(5000, 0)).toBeUndefined();
  expect(etaSeconds(5000, 0.01)).toBeUndefined();
  expect(etaSeconds(500, 0.5)).toBeUndefined();
  expect(etaSeconds(10_000, 0.25)).toBe(30);
  expect(etaSeconds(10_000, 0.5)).toBe(10);
  expect(etaSeconds(10_000, 1)).toBe(0);
  expect(etaSeconds(Number.NaN, 0.5)).toBeUndefined();
});
