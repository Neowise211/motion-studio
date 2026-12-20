import { expect, it } from 'vitest';
import { formatElapsed } from './ChatPanel';

it('formats elapsed time with a space after Elapsed', () => {
  expect(formatElapsed(5_000, 3)).toBe('Elapsed 0:05 of 3:00');
  expect(formatElapsed(62_400)).toBe('Elapsed 1:02');
  expect(formatElapsed(-1_000, 1)).toBe('Elapsed 0:00 of 1:00');
});
