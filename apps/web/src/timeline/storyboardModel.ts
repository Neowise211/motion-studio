import {
  type Clip,
  type Command,
  clipEnd,
  componentName,
  FPS,
  type MotionClip,
  type Project,
  projectDuration,
} from '@motion-studio/core';

export const LONG_STATIC_SECONDS = 5;

export interface StoryboardScene {
  index: number;
  label: string;
  start: number;
  length: number;
  durationSec: number;
  midFrame: number;
  clipIds: string[];
  primaryClipId: string | null;
  primaryTrackId: string | null;
  bgColor: string | null;
  hasTransitionIn: boolean;
  hasCameraMove: boolean;
  hasUi: boolean;
  hasAudio: boolean;
  hasMotion: boolean;
  longStaticWarning: boolean;
}

export interface PacingSummary {
  totalScenes: number;
  totalDurationSec: number;
  avgDurationSec: number;
  shortest: { index: number; label: string; durationSec: number } | null;
  longest: { index: number; label: string; durationSec: number } | null;
  longStaticCount: number;
}

const HEADLINE_COMPONENT_ORDER = [
  'title',
  'typeText',
  'kineticText',
  'endCard',
  'quote',
  'lowerThird',
] as const;

const HEADLINE_PROP_KEYS = ['text', 'headline', 'quote', 'name', 'label', 'title', 'subtitle'] as const;

const UI_TEMPLATE_IDS = new Set([
  'appWindow',
  'uiPanel',
  'checkbox',
  'pointer',
  'pill',
  'avatar',
  'avatarStack',
  'imageCard',
  'speakingIndicator',
]);

const CAMERA_CHANNELS = new Set(['x', 'y', 'scale', 'rotate', 'rotateX', 'rotateY']);

const SAFE_COLOR_RE = /^(?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\([^)]+\))$/;

function isSafeColor(value: unknown): value is string {
  return typeof value === 'string' && SAFE_COLOR_RE.test(value.trim());
}

function overlaps(clip: Pick<Clip, 'start' | 'length'>, start: number, end: number): boolean {
  return clip.start < end && clipEnd(clip) > start;
}

function roundSec(frames: number, fps: number): number {
  return Math.round((frames / fps) * 10) / 10;
}

export function formatSceneTimecode(frame: number, fps: number = FPS): string {
  const totalTenths = Math.max(0, Math.round((frame / fps) * 10));
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function hasKeyframedChannel(clip: Clip, filter?: Set<string>): boolean {
  for (const [channel, keys] of Object.entries(clip.keys)) {
    if (filter && !filter.has(channel)) continue;
    if (keys.length >= 2) return true;
  }
  return false;
}

function isBackgroundTemplate(clip: Clip): clip is MotionClip {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'background';
}

function extractHeadlineText(clip: Clip): string | null {
  if (clip.kind === 'caption') {
    const trimmed = clip.text.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (clip.kind !== 'motion') return null;
  for (const key of HEADLINE_PROP_KEYS) {
    const raw = clip.props[key];
    if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
  }
  return null;
}

function inferBgColor(overlapping: Clip[], trackOrder: Map<string, number>): string | null {
  const sorted = [...overlapping].sort(
    (a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0),
  );
  for (const clip of sorted) {
    if (isBackgroundTemplate(clip) && isSafeColor(clip.props.color)) return clip.props.color.trim();
  }
  for (const clip of sorted) {
    if (clip.kind !== 'motion') continue;
    if (isSafeColor(clip.props.background)) return clip.props.background.trim();
  }
  for (const clip of sorted) {
    if (clip.kind !== 'motion') continue;
    if (isSafeColor(clip.props.color)) return clip.props.color.trim();
  }
  return null;
}

function pickSceneLabel(
  project: Project,
  overlapping: Clip[],
  primaryClip: Clip | null,
  start: number,
  end: number,
  index: number,
): string {
  const exactMarker = Object.values(project.markers)
    .filter((m) => m.at === start && m.label.trim().length > 0)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (exactMarker) return exactMarker.label.trim();

  const motionClips = overlapping.filter((c): c is Extract<Clip, { kind: 'motion' }> => c.kind === 'motion');
  for (const targetId of HEADLINE_COMPONENT_ORDER) {
    const match = motionClips.find((c) => c.component.id === targetId);
    if (match) {
      const text = extractHeadlineText(match);
      if (text) return text;
    }
  }

  for (const clip of overlapping) {
    if (clip.kind === 'caption') {
      const text = extractHeadlineText(clip);
      if (text) return text;
    }
  }

  const insideMarker = Object.values(project.markers)
    .filter((m) => m.at > start && m.at < end && m.label.trim().length > 0)
    .sort((a, b) => a.at - b.at)[0];
  if (insideMarker) return insideMarker.label.trim();

  if (primaryClip) {
    const text = extractHeadlineText(primaryClip);
    if (text) return text;
    if (primaryClip.kind === 'motion') {
      return componentName(project, primaryClip.component) ?? primaryClip.component.id;
    }
    if (primaryClip.kind !== 'caption') {
      return project.assets[primaryClip.assetId]?.name ?? primaryClip.assetId;
    }
  }

  const firstMotion = motionClips.find((c) => !isBackgroundTemplate(c)) ?? motionClips[0];
  if (firstMotion) {
    return componentName(project, firstMotion.component) ?? firstMotion.component.id;
  }

  const firstMedia = overlapping.find((c) => c.kind === 'video' || c.kind === 'image');
  if (firstMedia && (firstMedia.kind === 'video' || firstMedia.kind === 'image')) {
    return project.assets[firstMedia.assetId]?.name ?? firstMedia.assetId;
  }

  return `Scene ${String(index + 1).padStart(2, '0')}`;
}

interface RawWindow {
  start: number;
  end: number;
  primaryClip: Clip | null;
}

function findPrimaryVisualTrack(project: Project): { trackId: string; clips: Clip[] } | null {
  const byTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const list = byTrack.get(clip.trackId);
    if (list) list.push(clip);
    else byTrack.set(clip.trackId, [clip]);
  }
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  }

  for (const kind of ['video', 'overlay'] as const) {
    for (const track of project.tracks) {
      if (track.kind !== kind) continue;
      const clips = byTrack.get(track.id);
      if (clips && clips.length > 0) return { trackId: track.id, clips };
    }
  }
  return null;
}

function buildMarkerWindows(project: Project): RawWindow[] | null {
  const markers = Object.values(project.markers).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const uniqueStarts: number[] = [];
  for (const m of markers) {
    if (uniqueStarts[uniqueStarts.length - 1] !== m.at) uniqueStarts.push(m.at);
  }
  if (uniqueStarts.length === 0) return null;

  const duration = projectDuration(project);
  const boundaries = uniqueStarts[0] && uniqueStarts[0] > 0 ? [0, ...uniqueStarts] : [...uniqueStarts];
  const windows: RawWindow[] = [];
  for (let i = 0; i < boundaries.length; i++) {
    const start = boundaries[i] as number;
    const next = boundaries[i + 1];
    const end = next !== undefined ? next : Math.max(duration, start + 1);
    if (end <= start) continue;
    windows.push({ start, end, primaryClip: null });
  }
  return windows.length > 0 ? windows : null;
}

function buildClusterWindows(clips: Clip[]): RawWindow[] {
  const sorted = [...clips].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const windows: RawWindow[] = [];
  for (const clip of sorted) {
    const end = clipEnd(clip);
    const prev = windows[windows.length - 1];
    if (prev && clip.start < prev.end) {
      prev.end = Math.max(prev.end, end);
    } else {
      windows.push({ start: clip.start, end, primaryClip: clip });
    }
  }
  return windows;
}

export function extractScenes(project: Project): StoryboardScene[] {
  const allClips = Object.values(project.clips);
  if (allClips.length === 0) return [];

  const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]));
  const primary = findPrimaryVisualTrack(project);
  const markerWindows = buildMarkerWindows(project);

  let windows: RawWindow[];
  if (primary && primary.clips.length >= 2) {
    windows = primary.clips.map((clip) => ({ start: clip.start, end: clipEnd(clip), primaryClip: clip }));
  } else if (markerWindows && markerWindows.length >= 2) {
    windows = markerWindows;
  } else if (primary && primary.clips.length === 1) {
    const only = primary.clips[0] as Clip;
    windows = [{ start: only.start, end: clipEnd(only), primaryClip: only }];
  } else {
    windows = buildClusterWindows(allClips);
  }

  const transitions = Object.values(project.transitions);
  const duration = projectDuration(project);

  return windows.map((win, index) => {
    const length = Math.max(1, win.end - win.start);
    const overlapping = allClips
      .filter((clip) => overlaps(clip, win.start, win.end))
      .sort((a, b) => {
        const trackDiff = (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0);
        return trackDiff !== 0 ? trackDiff : a.start - b.start;
      });
    const clipIds = overlapping.map((c) => c.id);
    const primaryClip = win.primaryClip;
    const primaryClipId = primaryClip?.id ?? null;
    const primaryTrackId = primaryClip?.trackId ?? null;

    const inOverlap = primaryClipId
      ? transitions.reduce(
          (max, edge) => (edge.right === primaryClipId ? Math.max(max, edge.frames) : max),
          0,
        )
      : 0;
    const outOverlap = primaryClipId
      ? transitions.reduce((max, edge) => (edge.left === primaryClipId ? Math.max(max, edge.frames) : max), 0)
      : 0;
    const bodyStart = inOverlap > 0 ? Math.min(win.end - 1, win.start + inOverlap) : win.start;
    const bodyEnd = outOverlap > 0 ? Math.max(bodyStart + 1, win.end - outOverlap) : win.end;
    const bodyClips =
      bodyStart > win.start || bodyEnd < win.end
        ? overlapping.filter((clip) => clip.id === primaryClipId || overlaps(clip, bodyStart, bodyEnd))
        : overlapping;

    const hasTransitionIn = transitions.some((edge) => {
      if (primaryClipId && edge.right === primaryClipId) return true;
      if (primaryClipId && edge.left === primaryClipId) return false;
      const right = project.clips[edge.right];
      return (
        right !== undefined &&
        clipIds.includes(edge.right) &&
        right.start >= win.start &&
        right.start < bodyEnd
      );
    });

    const hasCameraMove = bodyClips.some(
      (clip) =>
        (clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera') ||
        hasKeyframedChannel(clip, CAMERA_CHANNELS),
    );

    const hasUi = bodyClips.some(
      (clip) =>
        clip.kind === 'motion' &&
        clip.component.type === 'template' &&
        UI_TEMPLATE_IDS.has(clip.component.id),
    );

    const hasAudio = bodyClips.some((clip) => clip.kind === 'audio');
    const hasMotion = bodyClips.some((clip) => clip.kind === 'motion' && !isBackgroundTemplate(clip));
    const hasKeyframedMotion = bodyClips.some(
      (clip) => !isBackgroundTemplate(clip) && hasKeyframedChannel(clip),
    );
    const hasVideo = bodyClips.some((clip) => clip.kind === 'video');

    const durationSec = roundSec(length, project.fps);
    const rawMid = win.start + Math.floor(length / 2);
    const midFrame = Math.min(Math.max(0, duration - 1), rawMid);

    return {
      index,
      label: pickSceneLabel(project, bodyClips, primaryClip, win.start, win.end, index),
      start: win.start,
      length,
      durationSec,
      midFrame,
      clipIds,
      primaryClipId,
      primaryTrackId,
      bgColor: inferBgColor(bodyClips, trackOrder),
      hasTransitionIn,
      hasCameraMove,
      hasUi,
      hasAudio,
      hasMotion,
      longStaticWarning:
        durationSec > LONG_STATIC_SECONDS && !hasCameraMove && !hasKeyframedMotion && !hasVideo,
    };
  });
}

export function canReorderScenes(project: Project, scenes: StoryboardScene[]): boolean {
  if (scenes.length < 2) return false;
  const seen = new Set<string>();
  let sharedTrackId: string | null = null;
  for (const scene of scenes) {
    if (!scene.primaryClipId || !scene.primaryTrackId) return false;
    if (seen.has(scene.primaryClipId)) return false;
    seen.add(scene.primaryClipId);
    if (!project.clips[scene.primaryClipId]) return false;
    if (sharedTrackId === null) sharedTrackId = scene.primaryTrackId;
    else if (sharedTrackId !== scene.primaryTrackId) return false;
  }
  const track = project.tracks.find((t) => t.id === sharedTrackId);
  return !!track && !track.locked;
}

export function moveSceneOrder(ids: string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length
  ) {
    return ids;
  }
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return ids;
  next.splice(toIndex, 0, moved);
  return next;
}

export function buildReorderScenesCommands(project: Project, orderedPrimaryClipIds: string[]): Command[] {
  if (orderedPrimaryClipIds.length === 0) return [];
  const seen = new Set<string>();
  const clips: Clip[] = [];
  for (const id of orderedPrimaryClipIds) {
    if (seen.has(id)) return [];
    seen.add(id);
    const clip = project.clips[id];
    if (!clip) return [];
    clips.push(clip);
  }
  const firstClip = clips[0] as Clip;
  const trackId = firstClip.trackId;
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track || track.locked) return [];
  if (clips.some((c) => c.trackId !== trackId)) return [];

  const start = Math.min(...clips.map((c) => c.start));
  return [
    {
      op: 'clips.concat',
      ids: [...orderedPrimaryClipIds],
      trackId,
      start,
    },
  ];
}

export function summarizePacing(scenes: StoryboardScene[]): PacingSummary {
  if (scenes.length === 0) {
    return {
      totalScenes: 0,
      totalDurationSec: 0,
      avgDurationSec: 0,
      shortest: null,
      longest: null,
      longStaticCount: 0,
    };
  }
  let totalFrames = 0;
  let longStaticCount = 0;
  let shortest = scenes[0] as StoryboardScene;
  let longest = scenes[0] as StoryboardScene;

  for (const scene of scenes) {
    totalFrames += scene.length;
    if (scene.longStaticWarning) longStaticCount++;
    if (scene.length < shortest.length) shortest = scene;
    if (scene.length > longest.length) longest = scene;
  }

  const totalDurationSec = roundSec(totalFrames, FPS);
  const avgDurationSec = Math.round((totalFrames / scenes.length / FPS) * 10) / 10;

  return {
    totalScenes: scenes.length,
    totalDurationSec,
    avgDurationSec,
    shortest: { index: shortest.index, label: shortest.label, durationSec: shortest.durationSec },
    longest: { index: longest.index, label: longest.label, durationSec: longest.durationSec },
    longStaticCount,
  };
}
