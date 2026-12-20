// Pure keyframe choreography helpers. All outputs are validated `Command` batches (rule R1).
import { type Command, CommandSchema } from './commands';
import {
  type Clip,
  type Easing,
  EasingSchema,
  type Key,
  type KeyChannel,
  MAX_FRAMES,
  propChannelField,
} from './model';

/** A keyframe positioned relative to its clip's `in` frame. */
export interface RelativeKey {
  offset: number;
  value: number;
  ease: Easing;
}

/** Portable snapshot of a clip's visible keyframes across all keyed channels. */
export interface ClipKeyframeSnapshot {
  sourceLength: number;
  channels: Partial<Record<KeyChannel, RelativeKey[]>>;
  totalKeys: number;
}

export interface PasteKeyframesOptions {
  /** Extra frame offset added to each relative keyframe offset (default: 0). */
  offsetFrames?: number;
  /** Remove existing visible keys on pasted channels that are not overwritten (default: false). */
  replaceExisting?: boolean;
  /** Restrict pasting to these channels (default: all channels in the snapshot). */
  channels?: readonly KeyChannel[];
}

type ClipLike = Pick<Clip, 'id' | 'in' | 'length' | 'keys'> & Partial<Pick<Clip, 'kind'>>;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneEase(ease: Easing): Easing {
  if (typeof ease === 'string') return ease;
  return { bezier: [...ease.bezier] as [number, number, number, number] };
}

function easeEqual(a: Easing, b: Easing): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (typeof a === 'object' && typeof b === 'object') {
    return a.bezier.every((v, i) => v === b.bezier[i]);
  }
  return false;
}

function visibleRange(clip: Pick<Clip, 'in' | 'length'>): { minAt: number; maxAt: number } {
  const minAt = clamp(clip.in, 0, MAX_FRAMES);
  const maxAt = clamp(clip.in + clip.length - 1, minAt, MAX_FRAMES);
  return { minAt, maxAt };
}

function visibleKeys(clip: Pick<Clip, 'in' | 'length' | 'keys'>, channel: KeyChannel): Key[] {
  const raw = clip.keys[channel];
  if (!raw?.length) return [];
  const { minAt, maxAt } = visibleRange(clip);
  return raw.filter((k) => k.at >= minAt && k.at <= maxAt).sort((a, b) => a.at - b.at);
}

function validateCommands(commands: Command[]): Command[] {
  return commands.map((cmd) => CommandSchema.parse(cmd));
}

/**
 * Snapshot all visible keyframes across channels relative to `clip.in` so they can be
 * pasted cleanly onto another clip with a different start, in-point, or length.
 */
export function extractClipKeyframes(clip: Pick<Clip, 'in' | 'length' | 'keys'>): ClipKeyframeSnapshot {
  const channels: Partial<Record<KeyChannel, RelativeKey[]>> = {};
  let totalKeys = 0;

  for (const channel of Object.keys(clip.keys) as KeyChannel[]) {
    const keys = visibleKeys(clip, channel);
    if (!keys.length) continue;
    channels[channel] = keys.map((k) => ({
      offset: k.at - clip.in,
      value: k.value,
      ease: cloneEase(k.ease),
    }));
    totalKeys += keys.length;
  }

  return {
    sourceLength: clip.length,
    channels,
    totalKeys,
  };
}

/**
 * Build validated `key.remove` / `key.set` commands to paste a keyframe snapshot into
 * `targetClip`'s visible source frame range `[targetClip.in, targetClip.in + targetClip.length)`.
 */
export function buildPasteKeyframesCommands(
  targetClip: ClipLike,
  snapshot: ClipKeyframeSnapshot,
  opts: PasteKeyframesOptions = {},
): Command[] {
  const offsetFrames = opts.offsetFrames ?? 0;
  if (!Number.isFinite(offsetFrames)) return [];
  const replaceExisting = opts.replaceExisting ?? false;
  const filter = opts.channels ? new Set<KeyChannel>(opts.channels) : undefined;
  const { minAt, maxAt } = visibleRange(targetClip);
  const commands: Command[] = [];

  for (const channel of Object.keys(snapshot.channels) as KeyChannel[]) {
    if (filter && !filter.has(channel)) continue;
    if (targetClip.kind !== undefined && targetClip.kind !== 'motion' && propChannelField(channel)) {
      continue;
    }
    const relKeys = snapshot.channels[channel];
    if (!relKeys?.length) continue;

    // Map relative offsets into target source frames, clamped to clip bounds; last key wins on collision.
    const nextByAt = new Map<number, Key>();
    for (const k of relKeys) {
      if (!Number.isFinite(k.offset) || !Number.isFinite(k.value)) continue;
      const at = clamp(Math.round(targetClip.in + k.offset + offsetFrames), minAt, maxAt);
      nextByAt.set(at, { at, value: k.value, ease: cloneEase(k.ease) });
    }
    if (!nextByAt.size) continue;

    if (replaceExisting) {
      const existing = visibleKeys(targetClip, channel);
      for (const oldKey of existing) {
        if (!nextByAt.has(oldKey.at)) {
          commands.push({ op: 'key.remove', id: targetClip.id, channel, at: oldKey.at });
        }
      }
    }

    const sortedNext = [...nextByAt.values()].sort((a, b) => a.at - b.at);
    for (const key of sortedNext) {
      commands.push({ op: 'key.set', id: targetClip.id, channel, key });
    }
  }

  return validateCommands(commands);
}

/**
 * Reverse keyframe values (and segment easings) across time on a channel, turning an
 * entrance animation into a matching exit animation in one undoable batch.
 */
export function buildReverseKeyframesCommands(clip: ClipLike, channel: KeyChannel): Command[] {
  const keys = visibleKeys(clip, channel);
  if (keys.length < 2) return [];

  const n = keys.length;
  const commands: Command[] = [];

  for (let i = 0; i < n; i++) {
    const slot = keys[i] as Key;
    const mirror = keys[n - 1 - i] as Key;
    // Reverse segment ease so the curve between keyframes mirrors cleanly across time.
    const easeSource = i < n - 1 ? (keys[n - 2 - i] as Key) : (keys[n - 1] as Key);
    const nextEase = cloneEase(easeSource.ease);

    if (slot.value === mirror.value && easeEqual(slot.ease, nextEase)) continue;
    commands.push({
      op: 'key.set',
      id: clip.id,
      channel,
      key: { at: slot.at, value: mirror.value, ease: nextEase },
    });
  }

  return validateCommands(commands);
}

/**
 * Stretch or compress keyframe timing around the channel's first visible keyframe,
 * snapping to integer frames and clamping cleanly inside the clip's source bounds.
 */
export function buildRetimeKeyframesCommands(
  clip: ClipLike,
  channel: KeyChannel,
  scaleFactor: number,
): Command[] {
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) return [];
  const keys = visibleKeys(clip, channel);
  if (keys.length < 2) return [];

  const { minAt, maxAt } = visibleRange(clip);
  const anchor = (keys[0] as Key).at;
  const oldByAt = new Map<number, Key>(keys.map((k) => [k.at, k]));
  const nextByAt = new Map<number, Key>();

  for (const k of keys) {
    const at = clamp(Math.round(anchor + (k.at - anchor) * scaleFactor), minAt, maxAt);
    nextByAt.set(at, { at, value: k.value, ease: cloneEase(k.ease) });
  }

  const unchanged =
    oldByAt.size === nextByAt.size &&
    [...nextByAt.entries()].every(([at, next]) => {
      const prev = oldByAt.get(at);
      return prev !== undefined && prev.value === next.value && easeEqual(prev.ease, next.ease);
    });
  if (unchanged) return [];

  const commands: Command[] = [];
  for (const oldKey of keys) {
    if (!nextByAt.has(oldKey.at)) {
      commands.push({ op: 'key.remove', id: clip.id, channel, at: oldKey.at });
    }
  }

  const sortedNext = [...nextByAt.values()].sort((a, b) => a.at - b.at);
  for (const next of sortedNext) {
    const prev = oldByAt.get(next.at);
    if (prev && prev.value === next.value && easeEqual(prev.ease, next.ease)) continue;
    commands.push({ op: 'key.set', id: clip.id, channel, key: next });
  }

  return validateCommands(commands);
}

/**
 * Apply a chosen `Easing` to every visible keyframe on a channel in one undoable batch.
 */
export function buildBatchEaseCommands(clip: ClipLike, channel: KeyChannel, ease: Easing): Command[] {
  const parsedEase = EasingSchema.parse(ease);
  const keys = visibleKeys(clip, channel);
  if (!keys.length) return [];

  const commands: Command[] = [];
  for (const k of keys) {
    if (easeEqual(k.ease, parsedEase)) continue;
    commands.push({
      op: 'key.set',
      id: clip.id,
      channel,
      key: { at: k.at, value: k.value, ease: cloneEase(parsedEase) },
    });
  }

  return validateCommands(commands);
}
