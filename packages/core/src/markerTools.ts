// Pure helpers for chapter export/import, auto-scene markers, interval guides, and bulk clear.
import { type Command, CommandSchema } from './commands';
import { type Clip, FPS, MAX_FRAMES, type Marker, type Project } from './model';
import { projectDuration } from './time';
import { newId } from './writer';

export type ParsedChapter = { at: number; label: string };

const CHAPTER_LINE_RE = /^\s*(?:[-*•]\s+)?(?:(\d+):)?(\d{1,2}):(\d{2})(?:\s*[-–—:|]\s*|\s+)(.+?)\s*$/;
const FILE_EXT_RE = /\.[a-zA-Z0-9]{1,8}$/;
const MAX_LABEL_LEN = 100;

/** Sort markers chronologically by frame, tie-breaking deterministically by id. */
export function sortMarkers(markers: Record<string, Marker>): Marker[] {
  return Object.values(markers).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** Format a frame position as `MM:SS` (or `H:MM:SS` at 1 hour and above). */
export function formatChapterTime(frame: number, fps: number = FPS): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : FPS;
  const totalSeconds = Math.max(0, Math.floor(frame / safeFps));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Export sorted project markers as standard `MM:SS Label` (or `H:MM:SS Label` for >= 1h)
 * YouTube/Vimeo chapter timestamps. Ensures a `00:00` intro chapter when markers exist and none
 * starts in the opening second. Returns an empty string when the project has no markers.
 */
export function formatYouTubeChapters(project: Project): string {
  const sorted = sortMarkers(project.markers);
  if (sorted.length === 0) return '';
  const lines: string[] = [];
  const firstSecond = Math.floor((sorted[0] as Marker).at / project.fps);
  if (firstSecond > 0) lines.push('00:00 Intro');
  for (const marker of sorted) {
    const label = marker.label.trim() || 'Chapter';
    lines.push(`${formatChapterTime(marker.at, project.fps)} ${label}`);
  }
  return lines.join('\n');
}

/**
 * Parse a pasted `MM:SS Label` / `H:MM:SS Label` chapter list into frame-accurate `{ at, label }`
 * entries sorted chronologically. Invalid or out-of-range lines are ignored.
 */
export function parseChapterList(raw: string, fps: number = FPS): ParsedChapter[] {
  if (!Number.isFinite(fps) || fps <= 0) return [];
  const parsed: ParsedChapter[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = CHAPTER_LINE_RE.exec(line);
    if (!match) continue;
    const hoursRaw = match[1];
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const labelRaw = match[4]?.trim() ?? '';
    if (!labelRaw || seconds >= 60) continue;
    if (hoursRaw !== undefined && minutes >= 60) continue;
    const hours = hoursRaw !== undefined ? Number(hoursRaw) : 0;
    const totalSeconds = hours * 3600 + minutes * 60 + seconds;
    const at = Math.round(totalSeconds * fps);
    if (!Number.isInteger(at) || at < 0 || at > MAX_FRAMES) continue;
    parsed.push({ at, label: labelRaw.slice(0, MAX_LABEL_LEN) });
  }
  return parsed.sort((a, b) => a.at - b.at);
}

/** Emit validated `marker.set` commands for every chapter parsed from `raw`. */
export function buildImportChaptersCommands(
  project: Project,
  raw: string,
  idFactory: () => string = () => newId('mrk'),
): Command[] {
  return parseChapterList(raw, project.fps).map((entry) =>
    CommandSchema.parse({
      op: 'marker.set',
      id: idFactory(),
      at: entry.at,
      label: entry.label,
    }),
  );
}

function sceneLabel(project: Project, clip: Clip, index: number): string {
  const fallback = `Scene ${index + 1}`;
  if (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'audio') {
    const assetName = project.assets[clip.assetId]?.name.trim();
    if (assetName) {
      const stripped = assetName.replace(FILE_EXT_RE, '').trim();
      if (stripped) return stripped.slice(0, MAX_LABEL_LEN);
    }
    return fallback;
  }
  if (clip.kind === 'motion') {
    for (const key of ['title', 'headline', 'label', 'text']) {
      const val = clip.props[key];
      if (typeof val === 'string' && val.trim()) return val.trim().slice(0, MAX_LABEL_LEN);
    }
    if (clip.component.type === 'generated') {
      const name = project.components[clip.component.id]?.name.trim();
      if (name) return name.slice(0, MAX_LABEL_LEN);
    }
    return fallback;
  }
  return fallback;
}

/**
 * Scan clips on the primary video/background track and emit validated `marker.set` commands at
 * every scene boundary, skipping frames that already have a marker.
 */
export function buildAutoSceneMarkersCommands(
  project: Project,
  idFactory: () => string = () => newId('mrk'),
): Command[] {
  const byTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const list = byTrack.get(clip.trackId);
    if (list) list.push(clip);
    else byTrack.set(clip.trackId, [clip]);
  }
  const primaryTrack = project.tracks.find((t) => t.kind === 'video' && (byTrack.get(t.id)?.length ?? 0) > 0);
  if (!primaryTrack) return [];
  const clips = (byTrack.get(primaryTrack.id) ?? []).sort(
    (a, b) => a.start - b.start || a.id.localeCompare(b.id),
  );
  const seen = new Set(Object.values(project.markers).map((m) => m.at));
  const commands: Command[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i] as Clip;
    if (clip.start < 0 || clip.start > MAX_FRAMES || seen.has(clip.start)) continue;
    seen.add(clip.start);
    commands.push(
      CommandSchema.parse({
        op: 'marker.set',
        id: idFactory(),
        at: clip.start,
        label: sceneLabel(project, clip, i),
      }),
    );
  }
  return commands;
}

/**
 * Place evenly spaced rhythmic guide markers across the project duration, skipping frames that
 * already have a marker.
 */
export function buildIntervalMarkersCommands(
  project: Project,
  everyFrames: number,
  prefix = 'Beat',
  idFactory: () => string = () => newId('mrk'),
): Command[] {
  if (!Number.isFinite(everyFrames) || everyFrames <= 0) return [];
  if (Object.keys(project.clips).length === 0) return [];
  const step = Math.round(everyFrames);
  if (step < 1) return [];
  const duration = projectDuration(project);
  const existing = new Set(Object.values(project.markers).map((m) => m.at));
  const cleanPrefix = prefix.trim() || 'Beat';
  const commands: Command[] = [];
  for (let at = 0, index = 1; at < duration && at <= MAX_FRAMES; at += step, index++) {
    if (existing.has(at)) continue;
    const label = `${cleanPrefix} ${index}`.slice(0, MAX_LABEL_LEN);
    commands.push(
      CommandSchema.parse({
        op: 'marker.set',
        id: idFactory(),
        at,
        label,
      }),
    );
  }
  return commands;
}

/** Emit `marker.remove` commands for every existing marker so callers can clear in one batch. */
export function buildClearMarkersCommands(project: Project): Command[] {
  return sortMarkers(project.markers).map((marker) => ({
    op: 'marker.remove',
    id: marker.id,
  }));
}
