import { expect, it } from 'vitest';
import { envelopeCommands, readEnvelope } from './audioEnvelope';

const clip = { id: 'clip_a', in: 30, length: 120, keys: {}, values: {} };

it('emits one batch of source-clock volume keys for a fade in and fade out', () => {
  expect(envelopeCommands(clip, { volume: 0.8, fadeIn: 30, fadeOut: 15 })).toEqual([
    { op: 'clip.value', id: 'clip_a', channel: 'volume', value: 0.8 },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 30, value: 0, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 60, value: 0.8, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 134, value: 0.8, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 149, value: 0, ease: 'linear' } },
  ]);
});

it('replaces the previous fade keys and clamps fades to the clip', () => {
  const keyed = {
    ...clip,
    keys: {
      volume: [
        { at: 30, value: 0, ease: 'linear' as const },
        { at: 60, value: 1, ease: 'linear' as const },
      ],
    },
  };
  const commands = envelopeCommands(keyed, { volume: 1, fadeIn: 0, fadeOut: 10_000 });
  expect(commands[0]).toEqual({ op: 'key.remove', id: 'clip_a', channel: 'volume', at: 30 });
  expect(commands[1]).toEqual({ op: 'key.remove', id: 'clip_a', channel: 'volume', at: 60 });
  const keys = commands.filter((c) => c.op === 'key.set').map((c) => (c.op === 'key.set' ? c.key.at : -1));
  expect(keys).toEqual([30, 149]);
});

it('reads back the source-clock fade lengths', () => {
  const keyed = {
    ...clip,
    values: { volume: 0.5 },
    keys: {
      volume: [
        { at: 30, value: 0, ease: 'linear' as const },
        { at: 45, value: 0.5, ease: 'linear' as const },
        { at: 119, value: 0.5, ease: 'linear' as const },
        { at: 149, value: 0, ease: 'linear' as const },
      ],
    },
  };
  expect(readEnvelope(keyed)).toEqual({ volume: 0.5, fadeIn: 15, fadeOut: 30 });
});
