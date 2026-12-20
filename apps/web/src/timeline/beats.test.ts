import { expect, it } from 'vitest';
import { beatMarkers } from './beats';

it('maps only visible beats to frames after a trim and move, avoiding duplicate markers', () => {
  const commands = beatMarkers(
    { start: 90, in: 30, length: 60 },
    [0.999, 1, 1.01, 1.5, 2, 2.99, 3],
    new Set([105]),
  );
  expect(commands).toMatchObject([90, 120, 149].map((at) => ({ op: 'marker.set', at, label: 'beat' })));
  expect(new Set(commands.map((c) => c.op === 'marker.set' && c.id)).size).toBe(3);
});
