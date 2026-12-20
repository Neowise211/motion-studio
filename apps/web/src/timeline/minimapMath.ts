import { clipEnd, FPS, type Project, projectDuration, type TrackKind } from '@motion-studio/core';
import { clamp } from './geometry';

export const MINIMAP_COLORS: Record<TrackKind, string> = {
  video: '#4a8ad4',
  overlay: '#8b6fd1',
  audio: '#2da88e',
  caption: '#d19a47',
};

export interface MinimapBar {
  id: string;
  trackId: string;
  kind: TrackKind;
  color: string;
  start: number;
  length: number;
  xPct: number;
  widthPct: number;
}

export interface MinimapLane {
  id: string;
  name: string;
  kind: TrackKind;
  color: string;
  dimmed: boolean;
  bars: MinimapBar[];
}

export interface MinimapMarker {
  id: string;
  at: number;
  label: string;
  xPct: number;
}

export interface MinimapLayout {
  totalFrames: number;
  lanes: MinimapLane[];
  markers: MinimapMarker[];
}

/** Format a frame index as MM:SS:FF using the project FPS (default 30). */
export function formatMinimapTimecode(frame: number, fps = FPS): string {
  const safeFps = fps > 0 && Number.isFinite(fps) ? fps : FPS;
  const safe = Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0));
  const minutes = Math.floor(safe / (60 * safeFps));
  const seconds = Math.floor(safe / safeFps) % 60;
  const frames = safe % safeFps;
  return [minutes, seconds, frames].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Map a frame index to a normalized horizontal percentage [0, 100]. */
export function frameToMinimapPct(frame: number, totalFrames: number): number {
  if (!Number.isFinite(frame) || !Number.isFinite(totalFrames) || totalFrames <= 0) return 0;
  return clamp((frame / totalFrames) * 100, 0, 100);
}

/** Map pointer X inside the minimap bounds to a clamped integer frame in [0, totalFrames - 1]. */
export function frameFromMinimapX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  totalFrames: number,
): number {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(rectLeft) ||
    !Number.isFinite(rectWidth) ||
    !Number.isFinite(totalFrames) ||
    rectWidth <= 0 ||
    totalFrames <= 1
  ) {
    return 0;
  }
  const maxFrame = Math.max(0, Math.floor(totalFrames) - 1);
  const ratio = clamp((clientX - rectLeft) / rectWidth, 0, 1);
  return clamp(Math.round(ratio * maxFrame), 0, maxFrame);
}

/**
 * Compute normalized minimap swimlanes, clip bars, and marker ticks from a project.
 * Lanes are ordered front-most first to match the main timeline stack.
 */
export function computeMinimapBars(project: Project): MinimapLayout {
  let totalFrames = projectDuration(project);
  const markerList = Object.values(project.markers);
  for (const marker of markerList) {
    totalFrames = Math.max(totalFrames, marker.at + 1);
  }

  const barsByTrack = new Map<string, MinimapBar[]>();
  const trackKindById = new Map(project.tracks.map((t) => [t.id, t.kind]));
  for (const track of project.tracks) barsByTrack.set(track.id, []);

  for (const clip of Object.values(project.clips)) {
    const kind = trackKindById.get(clip.trackId);
    const list = barsByTrack.get(clip.trackId);
    if (!kind || !list) continue;
    const xPct = frameToMinimapPct(clip.start, totalFrames);
    const endPct = frameToMinimapPct(clipEnd(clip), totalFrames);
    list.push({
      id: clip.id,
      trackId: clip.trackId,
      kind,
      color: MINIMAP_COLORS[kind],
      start: clip.start,
      length: clip.length,
      xPct,
      widthPct: Math.max(0, endPct - xPct),
    });
  }

  const lanes: MinimapLane[] = project.tracks
    .slice()
    .reverse()
    .map((track) => {
      const bars = barsByTrack.get(track.id) ?? [];
      bars.sort((a, b) => a.start - b.start);
      return {
        id: track.id,
        name: track.name,
        kind: track.kind,
        color: MINIMAP_COLORS[track.kind],
        dimmed: track.hidden || track.muted,
        bars,
      };
    });

  const markers: MinimapMarker[] = markerList
    .slice()
    .sort((a, b) => a.at - b.at)
    .map((marker) => ({
      id: marker.id,
      at: marker.at,
      label: marker.label,
      xPct: frameToMinimapPct(marker.at, totalFrames),
    }));

  return { totalFrames, lanes, markers };
}
