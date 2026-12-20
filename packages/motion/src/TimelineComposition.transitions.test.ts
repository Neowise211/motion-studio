import type { Transition } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { reveal } from './TimelineComposition';

function styles(kind: Transition['kind'], frame: number, options?: Transition['options']) {
  const edge: Transition = {
    kind,
    frames: 13,
    id: 'edge',
    left: 'a',
    right: 'b',
    ...(options ? { options } : {}),
  };
  return [reveal(edge, frame, false, 'a'), reveal(edge, frame, true, 'b')];
}

it.each([0, 6, 12])('push moves both sides left at frame %i', (frame) => {
  const [left, right] = styles('push', frame);
  expect(left?.transform).toBe(`translateX(${(-100 * frame) / 12}%)`);
  expect(right?.transform).toBe(`translateX(${100 - (100 * frame) / 12}%)`);
});

it.each([
  [0, 1, 0.9],
  [6, 1.05, 0.95],
  [12, 1.1, 1],
] as const)('zoom at frame %i', (frame, left, right) => {
  expect(styles('zoom', frame)).toEqual([
    { opacity: 1 - frame / 12, transform: `scale(${left})` },
    { opacity: frame / 12, transform: `scale(${right})` },
  ]);
});

it.each([0, 6, 12])('blur peaks at 24px at the midpoint, frame %i', (frame) => {
  const filter = frame === 6 ? 'blur(24px)' : 'blur(0px)';
  expect(styles('blur', frame)).toEqual([
    { opacity: 1, filter },
    { opacity: frame / 12, filter },
  ]);
});

it.each([0, 3, 4, 6, 8, 9, 12])('glitch filters only the middle third, frame %i', (frame) => {
  const active = frame >= 4 && frame <= 8;
  expect(styles('glitch', frame)).toEqual([
    { opacity: 1, filter: active ? 'url(#a)' : undefined },
    { opacity: frame / 12, filter: active ? 'url(#b)' : undefined },
  ]);
});

it.each([
  [0, 0, -90, 1],
  [6, 45, -45, 0.92],
  [12, 90, 0, 1],
] as const)('flip turns both layers at frame %i', (frame, left, right, scale) => {
  const poses = styles('flip', frame);
  for (const [i, angle] of [left, right].entries()) {
    const tilt = angle ? ` perspective(3200px) rotateX(0deg) rotateY(${angle}deg)` : '';
    expect(poses[i]).toEqual({
      transform: `scale(${scale})${tilt}`,
      opacity: i ? frame / 12 : 1 - frame / 12,
      backfaceVisibility: 'hidden',
    });
  }
});

it.each([
  ['right', 'rotateY', 1],
  ['left', 'rotateY', -1],
  ['up', 'rotateX', 1],
  ['down', 'rotateX', -1],
] as const)('flip honours direction %s at progress 0, 0.5 and 1', (direction, axis, sign) => {
  for (const [frame, leftBase, rightBase, scale] of [
    [0, 0, -90, 1],
    [6, 45, -45, 0.92],
    [12, 90, 0, 1],
  ] as const) {
    const poses = styles('flip', frame, { direction });
    for (const [i, baseAngle] of [leftBase, rightBase].entries()) {
      const angle = sign * baseAngle + 0;
      const rx = axis === 'rotateX' ? angle : 0;
      const ry = axis === 'rotateY' ? angle : 0;
      const tilt = angle ? ` perspective(3200px) rotateX(${rx}deg) rotateY(${ry}deg)` : '';
      expect(poses[i]).toEqual({
        transform: `scale(${scale})${tilt}`,
        opacity: i ? frame / 12 : 1 - frame / 12,
        backfaceVisibility: 'hidden',
      });
    }
  }
});
