import {
  type Channel,
  type Clip,
  type Command,
  channelValueAt,
  clipContains,
  clipEnd,
  MAX_FRAMES,
  newId,
  sourceFrameAt,
  type Transition,
} from '@motion-studio/core';

export function addKey(c: Clip, channel: Channel, frame: number): Command[] {
  if (!clipContains(c, frame)) return [];
  const at = sourceFrameAt(c, frame);
  const existing = c.keys[channel]?.find((k) => k.at === at);
  return [
    {
      op: 'key.set',
      id: c.id,
      channel,
      key: existing ?? { at, value: channelValueAt(c, channel, at), ease: 'linear' },
    },
  ];
}

// Limit the transition to the free frames between neighbouring overlap windows.
export function transitionDelta(row: Clip[], index: number, edge?: Transition) {
  const left = row[index - 1],
    right = row[index],
    last = row.at(-1);
  if (!left || !right || !last || row.length - index >= 100) return 0;
  const before = row[index - 2],
    after = row[index + 1];
  const frames =
    edge?.frames ??
    Math.min(
      8,
      left.length - 1,
      right.length - 1,
      before ? right.start - clipEnd(before) : Infinity,
      after ? after.start - right.start : Infinity,
    );
  if (frames < 2 || clipEnd(left) - right.start !== (edge?.frames ?? 0)) return 0;
  const delta = edge ? frames : -frames;
  if (clipEnd(last) + delta > MAX_FRAMES) return 0;
  return delta;
}

export function transitionBatch(
  row: Clip[],
  index: number,
  edge?: Transition,
  kind: Transition['kind'] = 'fade',
): Command[] {
  const delta = transitionDelta(row, index, edge);
  const left = row[index - 1],
    right = row[index];
  if (!delta || !left || !right) return [];
  const frames = Math.abs(delta);
  const moves: Command[] = row
    .slice(index)
    .map((c) => ({ op: 'clip.move', id: c.id, trackId: c.trackId, start: c.start + delta }));
  return [
    ...moves,
    edge
      ? { op: 'transition.remove', id: edge.id }
      : {
          op: 'transition.set',
          transition: { id: newId('trn'), left: left.id, right: right.id, kind, frames },
        },
  ];
}
