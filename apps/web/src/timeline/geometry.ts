import { type Clip, clipEnd, MAX_FRAMES, type Project, TRACK_ACCEPTS } from '@motion-studio/core';

export const pixels = (frame: number, zoom: number) => frame * zoom;
export const frames = (px: number, zoom: number) => Math.round(px / zoom);
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export type Mode = 'move' | 'left' | 'right';

function lowerBound<T>(items: T[], target: number, value: (item: T) => number) {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (value(items[mid] as T) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function indexTracks(project: Project) {
  const tracks = new Map(project.tracks.map((track) => [track.id, [] as Clip[]]));
  for (const c of Object.values(project.clips)) tracks.get(c.trackId)?.push(c);
  for (const row of tracks.values()) row.sort((a, b) => a.start - b.start);
  return tracks;
}

// End frames also increase monotonically because nested windows are illegal.
export function visible(row: Clip[], from: number, to: number) {
  return row.slice(
    lowerBound(row, Math.floor(from) + 1, clipEnd),
    lowerBound(row, to, (c) => c.start),
  );
}

export function edges(project: Project, except: string) {
  return [
    ...Object.values(project.clips)
      .filter((c) => c.id !== except)
      .flatMap((c) => [c.start, clipEnd(c)]),
    ...Object.values(project.markers).map((m) => m.at),
  ].sort((a, b) => a - b);
}

export function snap(points: number[], targets: number[], head: number, zoom: number) {
  let best = Infinity;
  for (const point of points) {
    const i = lowerBound(targets, point, (n) => n);
    for (const target of [head, targets[i - 1], targets[i]]) {
      if (target !== undefined && Math.abs(target - point) < Math.abs(best)) best = target - point;
    }
  }
  return Math.abs(best) * zoom <= 6 ? best : 0;
}

export function trim(c: Clip, mode: 'left' | 'right', delta: number, sourceLength: number) {
  if (mode === 'left') {
    const shift = clamp(delta, -Math.min(c.in, c.start), c.length - 1);
    return { ...c, start: c.start + shift, in: c.in + shift, length: c.length - shift };
  }
  return { ...c, length: clamp(c.length + delta, 1, Math.min(MAX_FRAMES - c.start, sourceLength - c.in)) };
}

export function draft(
  project: Project,
  c: Clip,
  mode: Mode,
  trackId: string,
  dx: number,
  zoom: number,
  targets: number[],
  head: number,
) {
  const raw = dx / zoom;
  const points = mode === 'move' ? [c.start, clipEnd(c)] : [mode === 'left' ? c.start : clipEnd(c)];
  const delta = Math.round(
    raw +
      snap(
        points.map((p) => p + raw),
        targets,
        head,
        zoom,
      ),
  );
  if (mode === 'move') return { ...c, trackId, start: clamp(c.start + delta, 0, MAX_FRAMES - c.length) };
  const limit =
    c.kind === 'motion'
      ? c.designDurationInFrames
      : c.kind === 'video' || c.kind === 'audio'
        ? project.assets[c.assetId]?.length
        : null;
  return trim(c, mode, delta, limit ?? MAX_FRAMES);
}

export function validDrop(project: Project, row: Clip[], c: Clip) {
  const track = project.tracks.find((t) => t.id === c.trackId);
  if (!track || track.locked || !TRACK_ACCEPTS[track.kind].includes(c.kind)) return false;
  const overlaps = visible(row, c.start, clipEnd(c)).filter((other) => other.id !== c.id);
  // The incoming and outgoing overlap must both survive a trim.
  const edges = Object.values(project.transitions).filter((t) => t.left === c.id || t.right === c.id);
  if (overlaps.length !== edges.length || edges.reduce((sum, t) => sum + t.frames, 0) > c.length)
    return false;
  return edges.every((t) => {
    const other = overlaps.find((o) => o.id === (t.left === c.id ? t.right : t.left));
    if (!other || t.frames >= c.length) return false;
    return t.left === c.id ? clipEnd(c) - other.start === t.frames : clipEnd(other) - c.start === t.frames;
  });
}
