// Pure audio-reactive beat-sync command generators.
// Produces standard Command batches (`key.set`, `clip.move`, `clip.trim`, `marker.set`) so preview and export
// stay 100% frame-driven and undoable through the single writer.
import { z } from 'zod';
import type { Command } from './commands';
import { CHANNEL_DEFAULTS, type Clip, FPS, type Key, MAX_FRAMES, type Marker, type Project } from './model';
import { clipEnd, sourceFrameAt } from './time';
import { newId } from './writer';

export const BeatPulsePresetSchema = z.enum(['scalePop', 'opacityFlash', 'bounceY', 'rotateWiggle']);
export type BeatPulsePreset = z.infer<typeof BeatPulsePresetSchema>;

export const BeatPulseChannelSchema = z.enum(['scale', 'opacity', 'y', 'rotate']);
export type BeatPulseChannel = z.infer<typeof BeatPulseChannelSchema>;

export interface BeatPulsePresetConfig {
  label: string;
  channel: BeatPulseChannel;
  /** Peak delta at intensity = 1. */
  maxDelta: number;
  attackFrames: number;
  decayFrames: number;
  attackEase: 'easeOut' | 'backOut' | 'linear';
  decayEase: 'easeOut' | 'backOut' | 'linear';
  /** Flip delta sign on alternating beats. */
  alternate?: boolean;
}

export const BEAT_PULSE_PRESETS: Record<BeatPulsePreset, BeatPulsePresetConfig> = {
  scalePop: {
    label: 'Scale Pop',
    channel: 'scale',
    maxDelta: 0.18,
    attackFrames: 1,
    decayFrames: 6,
    attackEase: 'backOut',
    decayEase: 'easeOut',
  },
  bounceY: {
    label: 'Bounce',
    channel: 'y',
    maxDelta: -28,
    attackFrames: 1,
    decayFrames: 7,
    attackEase: 'backOut',
    decayEase: 'easeOut',
  },
  opacityFlash: {
    label: 'Opacity Flash',
    channel: 'opacity',
    maxDelta: -0.45,
    attackFrames: 1,
    decayFrames: 5,
    attackEase: 'easeOut',
    decayEase: 'easeOut',
  },
  rotateWiggle: {
    label: 'Wiggle',
    channel: 'rotate',
    maxDelta: 6,
    attackFrames: 1,
    decayFrames: 6,
    attackEase: 'backOut',
    decayEase: 'easeOut',
    alternate: true,
  },
};

const MAX_KEYS_PER_CHANNEL = 256;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Deduplicate, sort, and optionally thin beat frames to valid timeline integers in `[0, MAX_FRAMES]`. */
export function normalizeBeatFrames(beatFrames: readonly number[], everyNthBeat = 1): number[] {
  const step = Math.max(1, Math.floor(everyNthBeat));
  const unique = new Set<number>();
  for (const frame of beatFrames) {
    if (!Number.isFinite(frame)) continue;
    const rounded = Math.round(frame);
    if (rounded >= 0 && rounded <= MAX_FRAMES) unique.add(rounded);
  }
  const sorted = [...unique].sort((a, b) => a - b);
  if (step === 1) return sorted;
  return sorted.filter((_, index) => index % step === 0);
}

/** Map detected beat timestamps (seconds within an audio asset) onto timeline frames for an audio clip. */
export function audioBeatsToTimelineFrames(
  clip: Pick<Clip, 'start' | 'in' | 'length'>,
  beatSeconds: readonly number[],
  fps = FPS,
): number[] {
  const frames: number[] = [];
  for (const seconds of beatSeconds) {
    if (!Number.isFinite(seconds)) continue;
    const offset = seconds * fps - clip.in;
    if (offset < 0 || offset >= clip.length) continue;
    frames.push(clip.start + Math.min(clip.length - 1, Math.round(offset)));
  }
  return normalizeBeatFrames(frames);
}

export interface BeatPulseOptions {
  clip: Pick<Clip, 'id' | 'start' | 'length' | 'in' | 'values'>;
  /** Timeline beat frames (sorted integers; normalized internally). */
  beatFrames: readonly number[];
  preset: BeatPulsePreset;
  /** Pulse strength in `0..1`. Default `0.6`. */
  intensity?: number;
  /** Optional channel override. Defaults to the preset's channel. */
  channel?: BeatPulseChannel;
  /** Attack frames before the beat peak (integer >= 0). */
  attackFrames?: number;
  /** Decay frames after the beat peak (integer >= 1). */
  decayFrames?: number;
  /** Keep every Nth beat (integer >= 1). Default `1`. */
  everyNthBeat?: number;
  /** Base rest value override. Defaults to the clip's static channel value or channel default. */
  baseValue?: number;
}

/**
 * Generate deterministic `key.set` commands pulsing a clip channel on every beat inside `[clip.start, clip.start + clip.length)`.
 * All emitted keyframe positions are in SOURCE frames (`clip.in + (beat - clip.start)`), preserving sync across trims and splits.
 */
export function buildBeatPulseCommands(opts: BeatPulseOptions): Command[] {
  const config = BEAT_PULSE_PRESETS[opts.preset];
  const channel = opts.channel ?? config.channel;
  const intensity = Math.max(0, Math.min(1, opts.intensity ?? 0.6));
  if (intensity === 0) return [];

  const attackFrames = Math.max(0, Math.floor(opts.attackFrames ?? config.attackFrames));
  const decayFrames = Math.max(1, Math.floor(opts.decayFrames ?? config.decayFrames));
  const base = round4(opts.baseValue ?? opts.clip.values[channel] ?? CHANNEL_DEFAULTS[channel]);

  const start = opts.clip.start;
  const end = clipEnd(opts.clip);
  const srcMin = opts.clip.in;
  const srcMax = opts.clip.in + opts.clip.length - 1;

  const activeBeats = normalizeBeatFrames(opts.beatFrames, opts.everyNthBeat).filter(
    (t) => t >= start && t < end,
  );
  if (!activeBeats.length) return [];

  const keys = new Map<number, Key>();
  const peakSrcFrames = activeBeats.map((t) => sourceFrameAt(opts.clip, t));

  for (let i = 0; i < peakSrcFrames.length; i++) {
    const peakSrc = peakSrcFrames[i] as number;
    const prevPeak = i > 0 ? (peakSrcFrames[i - 1] as number) : undefined;
    const nextPeak = i + 1 < peakSrcFrames.length ? (peakSrcFrames[i + 1] as number) : undefined;

    const sign = config.alternate ? (i % 2 === 0 ? 1 : -1) : 1;
    let delta = config.maxDelta * intensity * sign;
    if (channel === 'opacity' && base <= 0.1 && delta < 0) delta = -delta;

    let peakValue = base + delta;
    if (channel === 'opacity') peakValue = Math.max(0, Math.min(1, peakValue));
    else if (channel === 'scale') peakValue = Math.max(0.05, peakValue);
    peakValue = round4(peakValue);

    const attackSrc = Math.max(srcMin, peakSrc - attackFrames);
    if (attackSrc < peakSrc && (prevPeak === undefined || attackSrc > prevPeak) && !keys.has(attackSrc)) {
      keys.set(attackSrc, { at: attackSrc, value: base, ease: config.attackEase });
    }

    keys.set(peakSrc, { at: peakSrc, value: peakValue, ease: config.decayEase });

    let decaySrc = Math.min(srcMax, peakSrc + decayFrames);
    if (nextPeak !== undefined && decaySrc >= nextPeak) {
      decaySrc = nextPeak - 1;
    }
    if (decaySrc > peakSrc && !keys.has(decaySrc)) {
      keys.set(decaySrc, { at: decaySrc, value: base, ease: 'linear' });
    }
  }

  return [...keys.values()]
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_KEYS_PER_CHANNEL)
    .map((key) => ({ op: 'key.set' as const, id: opts.clip.id, channel, key }));
}

function nearestBeat(frame: number, beats: readonly number[], maxShift: number): number | undefined {
  let best: number | undefined;
  let bestDist = maxShift + 1;
  for (const beat of beats) {
    const dist = Math.abs(beat - frame);
    if (dist < bestDist) {
      bestDist = dist;
      best = beat;
    } else if (beat > frame && dist > bestDist) {
      break;
    }
  }
  return best;
}

function maxSourceLength(project: Pick<Project, 'assets'>, clip: Clip): number {
  if (clip.kind === 'motion') return clip.designDurationInFrames;
  if (clip.kind === 'video' || clip.kind === 'audio') {
    const asset = project.assets[clip.assetId];
    return asset?.length ?? 0;
  }
  return MAX_FRAMES;
}

export interface SnapClipsToBeatsOptions {
  project: Pick<Project, 'clips' | 'assets'>;
  clipIds: readonly string[];
  beatFrames: readonly number[];
  /** Maximum frame distance allowed to snap a clip boundary. Default `12`. */
  maxShiftFrames?: number;
  /** Also snap clip end boundaries with `clip.trim`. Default `false`. */
  snapEnd?: boolean;
  /** Keep every Nth beat (integer >= 1). Default `1`. */
  everyNthBeat?: number;
}

/**
 * Snap target clip start (and optionally end) boundaries onto the nearest beat frames without introducing
 * overlaps with neighboring clips on the same track or exceeding source media limits.
 */
export function buildSnapClipsToBeatsCommands(opts: SnapClipsToBeatsOptions): Command[] {
  const maxShift = Math.max(0, Math.floor(opts.maxShiftFrames ?? 12));
  const beats = normalizeBeatFrames(opts.beatFrames, opts.everyNthBeat);
  if (!beats.length || !opts.clipIds.length) return [];

  const targets = new Set(opts.clipIds.filter((id) => Object.hasOwn(opts.project.clips, id)));
  if (!targets.size) return [];

  const byTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(opts.project.clips)) {
    const list = byTrack.get(clip.trackId);
    if (list) list.push(clip);
    else byTrack.set(clip.trackId, [clip]);
  }

  const commands: Command[] = [];
  for (const clips of byTrack.values()) {
    if (!clips.some((c) => targets.has(c.id))) continue;
    clips.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

    // Preserve any existing overlaps untouched (e.g. declared transitions).
    const preOverlapping = new Set<string>();
    for (let i = 0; i < clips.length - 1; i++) {
      const curr = clips[i] as Clip;
      const next = clips[i + 1] as Clip;
      if (clipEnd(curr) > next.start) {
        preOverlapping.add(curr.id);
        preOverlapping.add(next.id);
      }
    }

    // Track resolved [start, end) for each clip on the track.
    const planned = clips.map((clip) => ({ clip, start: clip.start, length: clip.length }));

    for (let i = 0; i < planned.length; i++) {
      const item = planned[i] as (typeof planned)[number];
      const { clip } = item;
      if (!targets.has(clip.id) || preOverlapping.has(clip.id)) continue;

      const prevEnd =
        i > 0
          ? (planned[i - 1] as (typeof planned)[number]).start +
            (planned[i - 1] as (typeof planned)[number]).length
          : 0;
      const nextItem = i + 1 < planned.length ? planned[i + 1] : undefined;
      const nextLimit = nextItem ? nextItem.start : MAX_FRAMES;

      let nextStart = clip.start;
      const snappedStart = nearestBeat(clip.start, beats, maxShift);
      if (snappedStart !== undefined && snappedStart >= prevEnd && snappedStart + clip.length <= MAX_FRAMES) {
        // When only moving start, require no overlap against the next clip's current start.
        if (snappedStart + clip.length <= nextLimit) {
          nextStart = snappedStart;
        } else if (opts.snapEnd && nextLimit - snappedStart >= 1) {
          nextStart = snappedStart;
        }
      }

      let nextLength = clip.length;
      if (opts.snapEnd) {
        const currentEnd = nextStart + clip.length;
        const maxLen = Math.max(0, maxSourceLength(opts.project, clip) - clip.in);
        const snappedEnd = nearestBeat(currentEnd, beats, maxShift);
        if (snappedEnd !== undefined) {
          const candidateLen = Math.min(snappedEnd, nextLimit, MAX_FRAMES) - nextStart;
          if (candidateLen >= 1 && candidateLen <= maxLen) {
            nextLength = candidateLen;
          }
        }
        // Fallback: if start snapped right and end wasn't within tolerance, trim tail to avoid overlap.
        if (nextStart + nextLength > nextLimit) {
          const clampedLen = nextLimit - nextStart;
          if (clampedLen >= 1 && clampedLen <= maxLen) nextLength = clampedLen;
          else nextStart = clip.start;
        }
      }

      if (nextStart < prevEnd || nextStart + nextLength > nextLimit) continue;

      item.start = nextStart;
      item.length = nextLength;

      if (nextStart !== clip.start) {
        commands.push({ op: 'clip.move', id: clip.id, trackId: clip.trackId, start: nextStart });
      }
      if (nextLength !== clip.length) {
        commands.push({ op: 'clip.trim', id: clip.id, start: nextStart, length: nextLength });
      }
    }
  }

  return commands;
}

export interface BeatMarkerOptions {
  beatFrames: readonly number[];
  existingMarkers?: Readonly<Record<string, Pick<Marker, 'at' | 'label'>>>;
  /** Beats per musical bar. Values >= 2 label downbeats `Bar N` and subdivisions `Beat M`. Default `4`. */
  beatsPerBar?: number;
  /** Keep every Nth beat (integer >= 1). Default `1`. */
  everyNthBeat?: number;
  /** Optional prefix prepended to generated labels. */
  prefix?: string;
  /** Optional half-open timeline range `[start, end)` filter. */
  range?: { start: number; end: number };
}

/**
 * Generate `marker.set` commands labeling beats (`Bar 1`, `Beat 2`, ...) on the timeline, skipping frames that
 * already contain a marker.
 */
export function buildBeatMarkerCommands(opts: BeatMarkerOptions): Command[] {
  const beatsPerBar = Math.max(1, Math.floor(opts.beatsPerBar ?? 4));
  const step = Math.max(1, Math.floor(opts.everyNthBeat ?? 1));
  const prefix = opts.prefix?.trim();
  const occupied = new Set(Object.values(opts.existingMarkers ?? {}).map((m) => m.at));

  const grid = normalizeBeatFrames(opts.beatFrames).filter(
    (at) => !opts.range || (at >= opts.range.start && at < opts.range.end),
  );

  const commands: Command[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (i % step !== 0) continue;
    const at = grid[i] as number;
    if (occupied.has(at)) continue;
    occupied.add(at);

    let coreLabel: string;
    if (beatsPerBar >= 2) {
      const bar = Math.floor(i / beatsPerBar) + 1;
      const beatInBar = (i % beatsPerBar) + 1;
      coreLabel = beatInBar === 1 ? `Bar ${bar}` : `Beat ${i + 1}`;
    } else {
      coreLabel = `Beat ${i + 1}`;
    }
    const label = (prefix ? `${prefix} ${coreLabel}` : coreLabel).slice(0, 100);
    commands.push({ op: 'marker.set', id: newId('mrk'), at, label });
  }
  return commands;
}
