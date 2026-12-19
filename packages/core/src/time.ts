// Time math on the unified source clock. Pure.
import { CHANNEL_DEFAULTS, type Channel, type Clip, type Key, type Project } from './model';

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

const EASE: Record<string, (x: number) => number> = {
  linear: (x) => x,
  easeIn: (x) => x * x * x,
  easeOut: (x) => 1 - (1 - x) ** 3,
  easeInOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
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
  const keys: Key[] | undefined = clip.keys[channel];
  if (!keys || keys.length === 0) return clip.values[channel] ?? CHANNEL_DEFAULTS[channel];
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
