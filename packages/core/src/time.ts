// Time math on the unified source clock. Pure.
import type { Fields } from './fields';
import {
  CHANNEL_DEFAULTS,
  type Channel,
  type Clip,
  type Key,
  type MotionClip,
  type Project,
  propChannelField,
} from './model';

/** Exclusive end frame of a clip on the timeline. Spans are half-open: [start, start + length). */
export const clipEnd = (clip: Pick<Clip, 'start' | 'length'>): number => clip.start + clip.length;

/** Project duration in frames: the last clip end, at least 1. */
export function projectDuration(project: Pick<Project, 'clips'>): number {
  let end = 1;
  for (const clip of Object.values(project.clips)) end = Math.max(end, clipEnd(clip));
  return end;
}

/** The source frame a clip shows at timeline frame `t`: `in + (t - start)`. */
export const sourceFrameAt = (clip: Pick<Clip, 'start' | 'in'>, t: number): number =>
  clip.in + (t - clip.start);

/** Whether timeline frame `t` is inside the clip. */
export const clipContains = (clip: Pick<Clip, 'start' | 'length'>, t: number): boolean =>
  t >= clip.start && t < clipEnd(clip);

const BACK = 1.70158;
const BACK_IN_OUT = BACK * 1.525;

/** Standard bounce-out: four parabolic arcs that land on 1 at x = 1. */
function bounceOut(x: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x - 1.5 / d) ** 2 + 0.75;
  if (x < 2.5 / d) return n * (x - 2.25 / d) ** 2 + 0.9375;
  return n * (x - 2.625 / d) ** 2 + 0.984375;
}

/** Easing curves by name; every curve maps 0 to 0 and 1 to 1. Exported for tests and the renderer. */
export const EASE: Record<string, (x: number) => number> = {
  linear: (x) => x,
  easeIn: (x) => x * x * x,
  easeOut: (x) => 1 - (1 - x) ** 3,
  easeInOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  backOut: (x) => 1 + (BACK + 1) * (x - 1) ** 3 + BACK * (x - 1) ** 2,
  backIn: (x) => (BACK + 1) * x * x * x - BACK * x * x,
  backInOut: (x) =>
    x < 0.5
      ? ((2 * x) ** 2 * ((BACK_IN_OUT + 1) * 2 * x - BACK_IN_OUT)) / 2
      : ((2 * x - 2) ** 2 * ((BACK_IN_OUT + 1) * (2 * x - 2) + BACK_IN_OUT) + 2) / 2,
  elasticOut: (x) =>
    x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin(((x * 10 - 0.75) * (2 * Math.PI)) / 3) + 1,
  bounceOut,
};

function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const bx = (t: number) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3;
  const by = (t: number) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3;
  return (x) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (bx(mid) < x) lo = mid;
      else hi = mid;
    }
    return by((lo + hi) / 2);
  };
}

/**
 * Value of a channel at SOURCE frame `u`. Holds the end values outside the keyed range. Between two keys it uses
 * the LEFT key's easing; `hold` keeps the left value until the next key.
 */
export function channelValueAt(clip: Pick<Clip, 'values' | 'keys'>, channel: Channel, u: number): number {
  return keysValueAt(clip.keys[channel], clip.values[channel] ?? CHANNEL_DEFAULTS[channel], u);
}

/** Interpolated value of a key list at SOURCE frame `u`, or `fallback` with no keys. */
export function keysValueAt(keys: readonly Key[] | undefined, fallback: number, u: number): number {
  if (!keys || keys.length === 0) return fallback;
  const first = keys[0] as Key;
  const last = keys[keys.length - 1] as Key;
  if (u <= first.at) return first.value;
  if (u >= last.at) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i] as Key;
    const b = keys[i + 1] as Key;
    if (u >= a.at && u < b.at) {
      if (a.ease === 'hold') return a.value;
      const x = (u - a.at) / (b.at - a.at);
      const f = typeof a.ease === 'string' ? (EASE[a.ease] ?? EASE.linear) : cubicBezier(...a.ease.bezier);
      return a.value + (b.value - a.value) * (f as (x: number) => number)(x);
    }
  }
  return last.value;
}

/**
 * Props for a motion clip at SOURCE frame `u`: the stored props with every `prop:<field>` keyed number field replaced
 * by its interpolated value, clamped to the field's min/max. Unkeyed props are returned as stored.
 */
export function propsAt(
  clip: Pick<MotionClip, 'props' | 'keys'>,
  fields: Fields | undefined,
  u: number,
): MotionClip['props'] {
  let out: MotionClip['props'] | undefined;
  for (const [channel, keys] of Object.entries(clip.keys)) {
    const name = propChannelField(channel);
    if (name === undefined || keys.length === 0) continue;
    const field = fields?.[name];
    if (field && field.type !== 'number') continue;
    const stored = clip.props[name];
    const v = keysValueAt(keys, typeof stored === 'number' ? stored : (field?.default ?? 0), u);
    out ??= { ...clip.props };
    out[name] = field ? Math.min(field.max, Math.max(field.min, v)) : v;
  }
  return out ?? clip.props;
}
