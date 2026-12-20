// Pure SRT & WebVTT subtitle parser, exporter, and R1 command builder.
import type { Command } from './commands';
import { type CaptionClip, FPS, MAX_FRAMES, type Project } from './model';
import { newId } from './writer';

const MAX_CAPTION_TEXT = 500;

export type SubtitleCue = {
  /** First timeline frame of the cue (integer >= 0). */
  start: number;
  /** Number of timeline frames the cue occupies (integer >= 1). */
  length: number;
  /** Cleaned subtitle text (at most 500 characters). */
  text: string;
};

export type ImportSubtitlesOptions = {
  /** Frames per second used to convert timestamps. Defaults to `project.fps`. */
  fps?: number;
  /** Explicit caption track id to import into. Defaults to the first caption track or a new one. */
  trackId?: string;
  /** Name used when creating a new caption track. Defaults to `'Captions'`. */
  trackName?: string;
  /** When true, existing caption clips on the target track are removed in the same batch. */
  replaceExisting?: boolean;
  /** Frame offset added to every imported cue. Defaults to `0`. */
  offsetFrames?: number;
};

// Matches HH:MM:SS,mmm, HH:MM:SS.mmm, MM:SS.mmm, or MM:SS,mmm.
const TIMESTAMP_RE = /^(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})$/;
const TIMING_LINE_RE = /^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/;

function parseTimestamp(token: string): number | null {
  const match = TIMESTAMP_RE.exec(token.trim());
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const msText = match[4] ?? '0';
  const ms = Number(msText.padEnd(3, '0').slice(0, 3));
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(ms) ||
    minutes >= 60 ||
    seconds >= 60
  ) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

function decodeBasicEntities(text: string): string {
  return text
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

function cleanCueText(lines: readonly string[]): string {
  const joined = lines
    .join('\n')
    // Strip HTML comments, tags (e.g. <i>, <font color="...">, <c.yellow>), and VTT timestamp tags (<00:01.000>).
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z][^>]*>|<[0-9:.]+>/g, '');
  return decodeBasicEntities(joined)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
}

/**
 * Parse `.srt` or `.vtt` subtitle text into sorted, non-overlapping, frame-accurate cues.
 * Handles `HH:MM:SS,mmm`, `HH:MM:SS.mmm`, `MM:SS.mmm`, multi-line cues, HTML/VTT tag stripping,
 * WebVTT metadata blocks (`NOTE`, `STYLE`, `REGION`), and overlap clamping.
 */
export function parseSubtitles(raw: string, fps: number = FPS): SubtitleCue[] {
  const rate = Number.isFinite(fps) && fps > 0 ? fps : FPS;
  const normalized = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  const rawCues: { start: number; end: number; text: string; index: number }[] = [];

  let i = 0;
  // Skip optional WEBVTT header line.
  if (lines[0]?.trimStart().startsWith('WEBVTT')) {
    i = 1;
    while (i < lines.length && (lines[i] ?? '').trim() !== '') i++;
  }

  let order = 0;
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Skip WebVTT NOTE / STYLE / REGION blocks.
    if (/^(?:NOTE(?:\s|$)|STYLE$|REGION$)/.test(trimmed)) {
      i++;
      while (i < lines.length && (lines[i] ?? '').trim() !== '') i++;
      continue;
    }

    // A cue block may begin with an optional cue identifier before the timing line.
    let timingLine = trimmed;
    let timingMatch = TIMING_LINE_RE.exec(timingLine);
    if (!timingMatch) {
      const next = (lines[i + 1] ?? '').trim();
      const nextMatch = TIMING_LINE_RE.exec(next);
      if (nextMatch) {
        i++;
        timingLine = next;
        timingMatch = nextMatch;
      } else {
        i++;
        continue;
      }
    }

    i++;
    const textLines: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() !== '') {
      textLines.push(lines[i] ?? '');
      i++;
    }

    const startSec = parseTimestamp(timingMatch[1] ?? '');
    const endSec = parseTimestamp(timingMatch[2] ?? '');
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = cleanCueText(textLines).slice(0, MAX_CAPTION_TEXT);
    if (!text) continue;

    const start = Math.round(startSec * rate);
    const end = Math.max(start + 1, Math.round(endSec * rate));
    rawCues.push({ start, end, text, index: order++ });
  }

  // Sort stably by start frame and clamp overlaps so cues occupy half-open [start, start + length) spans.
  rawCues.sort((a, b) => a.start - b.start || a.index - b.index);
  const cues: SubtitleCue[] = [];
  for (const item of rawCues) {
    let start = Math.max(0, Math.min(MAX_FRAMES - 1, item.start));
    let end = Math.max(start + 1, Math.min(MAX_FRAMES, item.end));
    const prev = cues.at(-1);
    if (prev) {
      const prevEnd = prev.start + prev.length;
      if (start < prevEnd) {
        if (start > prev.start) {
          prev.length = start - prev.start;
        } else {
          start = prevEnd;
          if (end <= start) end = start + 1;
        }
      }
    }
    if (start >= MAX_FRAMES) continue;
    if (end > MAX_FRAMES) end = MAX_FRAMES;
    if (end <= start) continue;
    cues.push({ start, length: end - start, text: item.text });
  }
  return cues;
}

function formatTimestamp(frame: number, fps: number, separator: ',' | '.'): string {
  const rate = Number.isFinite(fps) && fps > 0 ? fps : FPS;
  const totalMs = Math.max(0, Math.round((frame / rate) * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  const pad2 = (v: number) => String(v).padStart(2, '0');
  const pad3 = (v: number) => String(v).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}${separator}${pad3(ms)}`;
}

function sortedCaptionClips(project: Project): CaptionClip[] {
  const captionTrackIds = new Set(
    project.tracks.filter((track) => track.kind === 'caption').map((track) => track.id),
  );
  return Object.values(project.clips)
    .filter((clip): clip is CaptionClip => clip.kind === 'caption' && captionTrackIds.has(clip.trackId))
    .sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Export all caption clips on caption tracks in standard SubRip (`.srt`) format. */
export function exportSrt(project: Project): string {
  const clips = sortedCaptionClips(project);
  if (clips.length === 0) return '';
  return `${clips
    .map((clip, index) => {
      const from = formatTimestamp(clip.start, project.fps, ',');
      const to = formatTimestamp(clip.start + clip.length, project.fps, ',');
      return `${index + 1}\n${from} --> ${to}\n${clip.text}`;
    })
    .join('\n\n')}\n`;
}

/** Export all caption clips on caption tracks in standard WebVTT (`.vtt`) format. */
export function exportVtt(project: Project): string {
  const clips = sortedCaptionClips(project);
  if (clips.length === 0) return 'WEBVTT\n';
  const body = clips
    .map((clip) => {
      const from = formatTimestamp(clip.start, project.fps, '.');
      const to = formatTimestamp(clip.start + clip.length, project.fps, '.');
      return `${from} --> ${to}\n${clip.text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

/**
 * Build a validated batch of commands (`track.add` if needed, optional `clip.remove` when replacing,
 * and `clip.add` for each parsed cue) suitable for a single undoable R1 batch commit.
 */
export function buildImportSubtitlesCommands(
  project: Project,
  raw: string,
  opts: ImportSubtitlesOptions = {},
): Command[] {
  const fps = opts.fps ?? project.fps;
  const offset = Math.round(opts.offsetFrames ?? 0);
  const parsed = parseSubtitles(raw, fps)
    .map((cue) => {
      const start = cue.start + offset;
      const end = Math.min(MAX_FRAMES, start + cue.length);
      if (end <= 0 || start >= MAX_FRAMES) return null;
      const clampedStart = Math.max(0, start);
      const length = end - clampedStart;
      if (length < 1) return null;
      return { start: clampedStart, length, text: cue.text };
    })
    .filter((cue): cue is SubtitleCue => cue !== null);

  if (parsed.length === 0) return [];

  const commands: Command[] = [];
  const requested = opts.trackId
    ? project.tracks.find((track) => track.id === opts.trackId && track.kind === 'caption')
    : undefined;
  const existingTrack = requested ?? project.tracks.find((track) => track.kind === 'caption');

  let trackId: string;
  if (existingTrack) {
    trackId = existingTrack.id;
    if (opts.replaceExisting) {
      for (const clip of Object.values(project.clips)) {
        if (clip.trackId === trackId) {
          commands.push({ op: 'clip.remove', id: clip.id });
        }
      }
    }
  } else {
    trackId = newId('trk');
    commands.push({
      op: 'track.add',
      id: trackId,
      kind: 'caption',
      name: (opts.trackName?.trim() || 'Captions').slice(0, 64),
    });
  }

  for (const cue of parsed) {
    commands.push({
      op: 'clip.add',
      clip: {
        id: newId('clip'),
        trackId,
        kind: 'caption',
        start: cue.start,
        length: cue.length,
        in: 0,
        values: {},
        keys: {},
        text: cue.text,
      },
    });
  }

  return commands;
}
