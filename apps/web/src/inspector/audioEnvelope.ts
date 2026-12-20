import { CHANNEL_DEFAULTS, type Clip, type Command, type Key } from '@motion-studio/core';

export interface AudioEnvelope {
  /** Plateau gain, 0..1 and above for boost. */
  volume: number;
  /** Fade lengths in frames. */
  fadeIn: number;
  fadeOut: number;
}

/** Read the envelope back from the clip's volume keys (source clock). Trimmed-off fades read as 0. */
export function readEnvelope(clip: Pick<Clip, 'in' | 'length' | 'values' | 'keys'>): AudioEnvelope {
  const keys = clip.keys.volume ?? [];
  const volume = clip.values.volume ?? CHANNEL_DEFAULTS.volume;
  if (keys.length === 0) return { volume, fadeIn: 0, fadeOut: 0 };
  const last = clip.in + clip.length - 1;
  const first = keys[0] as Key;
  const second = keys[1];
  const tail = keys[keys.length - 1] as Key;
  const before = keys[keys.length - 2];
  const fadeIn = first.at === clip.in && first.value === 0 && second ? second.at - clip.in : 0;
  const fadeOut = tail.at === last && tail.value === 0 && before ? last - before.at : 0;
  const plateau = keys.find((k) => k.value !== 0)?.value ?? volume;
  return { volume: plateau, fadeIn, fadeOut };
}

/**
 * One batch that replaces every volume key: static volume, then 0 -> V over the fade in and V -> 0 over the
 * fade out. Keys sit on the source clock (`clip.in + n`), so trim and split keep them valid.
 */
export function envelopeCommands(
  clip: Pick<Clip, 'id' | 'in' | 'length' | 'keys'>,
  next: AudioEnvelope,
): Command[] {
  const room = Math.max(0, clip.length - 1);
  const fadeIn = Math.min(Math.max(0, Math.round(next.fadeIn)), room);
  const fadeOut = Math.min(Math.max(0, Math.round(next.fadeOut)), room - fadeIn);
  const volume = Math.max(0, next.volume);
  const last = clip.in + clip.length - 1;
  const wanted = new Map<number, number>();
  if (fadeIn > 0) {
    wanted.set(clip.in, 0);
    wanted.set(clip.in + fadeIn, volume);
  }
  if (fadeOut > 0) {
    wanted.set(last - fadeOut, volume);
    wanted.set(last, 0);
  }
  const commands: Command[] = (clip.keys.volume ?? []).map((k) => ({
    op: 'key.remove',
    id: clip.id,
    channel: 'volume',
    at: k.at,
  }));
  commands.push({ op: 'clip.value', id: clip.id, channel: 'volume', value: volume });
  for (const [at, value] of [...wanted].sort((a, b) => a[0] - b[0]))
    commands.push({ op: 'key.set', id: clip.id, channel: 'volume', key: { at, value, ease: 'linear' } });
  return commands;
}
