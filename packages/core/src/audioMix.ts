import type { Command } from './commands';
import { CHANNEL_DEFAULTS, type Clip, type Id, type Project } from './model';
import { clipEnd, sourceFrameAt } from './time';

export interface AutoDuckOptions {
  musicClipId: Id;
  voiceTrackId: Id;
  /** Target music volume while voice is active. Default: 0.25. */
  duckLevel?: number;
  /** Resting music volume outside voice spans. Default: 1.0. */
  normalLevel?: number;
  /** Ramp-down frames leading into each voice span. Default: 8. */
  attackFrames?: number;
  /** Ramp-up frames trailing out of each voice span. Default: 12. */
  releaseFrames?: number;
}

export interface AudioFadeOptions {
  /** Fade-in duration in frames from clip start. Default: 0. */
  fadeInFrames?: number;
  /** Fade-out duration in frames ending at clip end. Default: 0. */
  fadeOutFrames?: number;
  /** Plateau volume level. Defaults to the clip's current static volume (or 1.0). */
  peakVolume?: number;
}

function clampNonNegative(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

/**
 * Compute volume keyframe commands (`key.remove` + `key.set`) that duck `musicClipId`
 * smoothly beneath every overlapping audio clip on `voiceTrackId`.
 *
 * All generated timestamps lie on the music clip's source clock (`[clip.in, clip.in + clip.length - 1]`)
 * with strictly increasing frames so adjacent or overlapping voice clips never collide.
 */
export function buildAutoDuckCommands(project: Project, options: AutoDuckOptions): Command[] {
  const music = project.clips[options.musicClipId];
  const voiceTrack = project.tracks.find((t) => t.id === options.voiceTrackId);
  if (music?.kind !== 'audio' || voiceTrack?.kind !== 'audio' || voiceTrack.id === music.trackId) {
    return [];
  }

  const musicStart = music.start;
  const musicEnd = clipEnd(music);
  const musicLast = musicEnd - 1;

  const duckLevel = clampNonNegative(options.duckLevel, 0.25);
  const normalLevel = clampNonNegative(options.normalLevel, CHANNEL_DEFAULTS.volume);
  const attack = Math.round(clampNonNegative(options.attackFrames, 8));
  const release = Math.round(clampNonNegative(options.releaseFrames, 12));

  // Collect overlapping voice intervals as inclusive timeline frame ranges [start, last].
  const rawSpans: Array<{ start: number; last: number }> = [];
  for (const clip of Object.values(project.clips)) {
    if (clip.trackId !== voiceTrack.id || clip.kind !== 'audio') continue;
    const start = Math.max(clip.start, musicStart);
    const end = Math.min(clipEnd(clip), musicEnd);
    if (end > start) rawSpans.push({ start, last: end - 1 });
  }
  if (rawSpans.length === 0) return [];

  rawSpans.sort((a, b) => a.start - b.start || a.last - b.last);

  // Merge overlapping or closely spaced spans whose release/attack ramps would cross or collide.
  const attackPad = Math.max(1, attack);
  const releasePad = Math.max(1, release);
  const merged: Array<{ start: number; last: number }> = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    if (prev && prev.last + releasePad > span.start - attackPad) {
      prev.last = Math.max(prev.last, span.last);
    } else {
      merged.push({ ...span });
    }
  }

  const wanted = new Map<number, number>();
  const setPoint = (timelineFrame: number, value: number) => {
    wanted.set(sourceFrameAt(music, timelineFrame), value);
  };

  for (const span of merged) {
    // Leading attack ramp.
    const attackStart = span.start - attackPad;
    if (attack === 0) {
      if (span.start > musicStart) setPoint(span.start - 1, normalLevel);
      setPoint(span.start, duckLevel);
    } else if (attackStart >= musicStart) {
      setPoint(attackStart, normalLevel);
      setPoint(span.start, duckLevel);
    } else if (span.start > musicStart) {
      const ratio = (span.start - musicStart) / attack;
      setPoint(musicStart, duckLevel + (normalLevel - duckLevel) * ratio);
      setPoint(span.start, duckLevel);
    } else {
      setPoint(musicStart, duckLevel);
    }

    // Hold duck level across the span (Map deduplicates when span.last === span.start).
    setPoint(span.last, duckLevel);

    // Trailing release ramp.
    const releaseEnd = span.last + releasePad;
    if (release === 0) {
      if (span.last < musicLast) setPoint(span.last + 1, normalLevel);
    } else if (releaseEnd <= musicLast) {
      setPoint(releaseEnd, normalLevel);
    } else if (span.last < musicLast) {
      const ratio = (musicLast - span.last) / release;
      setPoint(musicLast, duckLevel + (normalLevel - duckLevel) * ratio);
    }
  }

  const commands: Command[] = (music.keys.volume ?? []).map((k) => ({
    op: 'key.remove',
    id: music.id,
    channel: 'volume',
    at: k.at,
  }));
  for (const [at, value] of [...wanted.entries()].sort((a, b) => a[0] - b[0])) {
    commands.push({ op: 'key.set', id: music.id, channel: 'volume', key: { at, value, ease: 'linear' } });
  }
  return commands;
}

/**
 * Compute fade-in / fade-out volume keyframe commands respecting `clip.in` and `clip.length`.
 * Replaces any existing volume keys on the clip and keeps the static volume aligned when `peakVolume` is given.
 */
export function buildAudioFadeCommands(
  clip: Pick<Clip, 'id' | 'in' | 'length' | 'keys' | 'values'>,
  options: AudioFadeOptions,
): Command[] {
  const room = Math.max(0, clip.length - 1);
  const fadeIn = Math.min(Math.round(clampNonNegative(options.fadeInFrames, 0)), room);
  const fadeOut = Math.min(Math.round(clampNonNegative(options.fadeOutFrames, 0)), room - fadeIn);
  const peak = clampNonNegative(options.peakVolume, clip.values.volume ?? CHANNEL_DEFAULTS.volume);
  const start = clip.in;
  const end = clip.in + clip.length - 1;

  const wanted = new Map<number, number>();
  if (fadeIn > 0) {
    wanted.set(start, 0);
    wanted.set(start + fadeIn, peak);
  }
  if (fadeOut > 0) {
    wanted.set(end - fadeOut, peak);
    wanted.set(end, 0);
  }

  const commands: Command[] = (clip.keys.volume ?? []).map((k) => ({
    op: 'key.remove',
    id: clip.id,
    channel: 'volume',
    at: k.at,
  }));
  if (options.peakVolume !== undefined) {
    commands.push({ op: 'clip.value', id: clip.id, channel: 'volume', value: peak });
  }
  for (const [at, value] of [...wanted.entries()].sort((a, b) => a[0] - b[0])) {
    commands.push({ op: 'key.set', id: clip.id, channel: 'volume', key: { at, value, ease: 'linear' } });
  }
  return commands;
}

/** Whether `trackId` is currently soloed among the project's audio tracks. */
export function isTrackSoloed(project: Project, trackId: Id): boolean {
  const target = project.tracks.find((t) => t.id === trackId);
  if (target?.kind !== 'audio' || target.muted) return false;
  const others = project.tracks.filter((t) => t.kind === 'audio' && t.id !== trackId);
  return others.length > 0 && others.every((t) => t.muted);
}

/**
 * Toggle solo for an audio track by emitting `track.update` mute commands across
 * the other audio tracks (and unmuting the target if it was muted) in a single batch.
 */
export function buildSoloTrackCommands(project: Project, trackId: Id): Command[] {
  const target = project.tracks.find((t) => t.id === trackId);
  if (target?.kind !== 'audio') return [];

  const others = project.tracks.filter((t) => t.kind === 'audio' && t.id !== trackId);
  const commands: Command[] = [];

  if (isTrackSoloed(project, trackId)) {
    for (const track of others) {
      if (track.muted) commands.push({ op: 'track.update', id: track.id, muted: false });
    }
    return commands;
  }

  if (target.muted) commands.push({ op: 'track.update', id: target.id, muted: false });
  for (const track of others) {
    if (!track.muted) commands.push({ op: 'track.update', id: track.id, muted: true });
  }
  return commands;
}
