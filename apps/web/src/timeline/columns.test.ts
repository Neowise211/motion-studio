import { FPS } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { waveformColumns } from './columns';

const peaks = {
  perSecond: 100,
  values: Uint8Array.from({ length: 300 }, (_, i) => (i < 100 ? 40 : i < 200 ? 200 : 100)),
};
const perSecond = FPS;
const clip = (over: object = {}) => ({ in: 0, length: perSecond, values: {}, keys: {}, ...over });

it('slices the source window after trim', () => {
  const first = waveformColumns(peaks, clip(), 4);
  expect([...first].map((v) => Math.round(v * 255))).toEqual([40, 40, 40, 40]);
  // in = 1s trims into the loud second.
  const trimmed = waveformColumns(peaks, clip({ in: perSecond }), 4);
  expect([...trimmed].map((v) => Math.round(v * 255))).toEqual([200, 200, 200, 200]);
  // A clip straddling the boundary shows both halves.
  const straddle = waveformColumns(peaks, clip({ in: perSecond / 2 }), 2);
  expect([...straddle].map((v) => Math.round(v * 255))).toEqual([40, 200]);
});

it('stays inside the peaks past the end of the source', () => {
  const columns = waveformColumns(peaks, clip({ in: perSecond * 2, length: perSecond * 2 }), 4);
  expect([...columns].map((v) => Math.round(v * 255))).toEqual([100, 100, 0, 0]);
});

it('uses the stored rate for a one-second trim past 1000 seconds', () => {
  const values = new Uint8Array(1002 * 50);
  values.fill(255, 1000 * 50, 1001 * 50);
  const columns = waveformColumns({ values, perSecond: 50 }, clip({ in: 1000 * FPS }), 4);
  expect([...columns]).toEqual([1, 1, 1, 1]);
});

it('applies the volume channel and fades', () => {
  const flat = waveformColumns(peaks, clip({ in: perSecond, values: { volume: 0.5 } }), 2);
  expect(Math.round((flat[0] as number) * 255)).toBe(100);
  const fade = waveformColumns(
    peaks,
    clip({
      in: perSecond,
      keys: {
        volume: [
          { at: perSecond, value: 0, ease: 'linear' },
          { at: perSecond * 2, value: 1, ease: 'linear' },
        ],
      },
    }),
    4,
  );
  const heights = [...fade];
  expect(heights[0]).toBeLessThan(heights[1] as number);
  expect(heights[1]).toBeLessThan(heights[3] as number);
});
