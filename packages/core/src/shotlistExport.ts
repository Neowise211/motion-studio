// Pure, read-only production shot-list, CSV, and CMX 3600 EDL exporter.
import { componentName, fieldsFor } from './catalog';
import type { Clip, Marker, MotionClip, Project, TrackKind, Transition } from './model';
import { clipContains, clipEnd, projectDuration } from './time';

export type ShotRow = {
  index: number;
  clipId: string;
  trackName: string;
  trackKind: TrackKind;
  startFrame: number;
  endFrame: number;
  lengthFrames: number;
  startTimecode: string;
  endTimecode: string;
  durationSec: number;
  componentLabel: string;
  textSummary: string;
  transitionIn: string | null;
  markerLabels: string[];
};

export type ShotlistSummary = {
  projectId: string;
  name: string;
  preset: Project['preset'];
  width: number;
  height: number;
  fps: number;
  durationFrames: number;
  durationSec: number;
  durationTimecode: string;
  trackCount: number;
  clipCount: number;
  transitionCount: number;
  markerCount: number;
  shots: ShotRow[];
};

const MAX_SUMMARY_LENGTH = 140;
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SUMMARY_KEY_ORDER = [
  'text',
  'headline',
  'quote',
  'name',
  'title',
  'label',
  'subtitle',
  'role',
  'author',
  'cta',
  'url',
] as const;

const CSV_HEADERS = [
  'Index',
  'Clip ID',
  'Track',
  'Kind',
  'Start Frame',
  'End Frame',
  'Length Frames',
  'Start TC',
  'End TC',
  'Duration (s)',
  'Component',
  'Summary',
  'Transition In',
  'Markers',
] as const;

/** Formats a frame count as non-drop SMPTE timecode `HH:MM:SS:FF`. */
export function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(Number.isFinite(fps) ? fps : 30));
  const safeFrame = Math.max(0, Math.floor(Number.isFinite(frame) ? frame : 0));
  const ff = safeFrame % safeFps;
  const totalSeconds = Math.floor(safeFrame / safeFps);
  const ss = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mm = totalMinutes % 60;
  const hh = Math.floor(totalMinutes / 60);
  return [
    String(hh).padStart(2, '0'),
    String(mm).padStart(2, '0'),
    String(ss).padStart(2, '0'),
    String(ff).padStart(2, '0'),
  ].join(':');
}

function roundSeconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function truncateText(text: string, maxLength = MAX_SUMMARY_LENGTH): string {
  const clean = normalizeSingleLine(text);
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatTransition(transition: Transition): string {
  return `${transition.kind} (${transition.frames}f)`;
}

function labelForClip(project: Pick<Project, 'components'>, clip: Clip): string {
  switch (clip.kind) {
    case 'motion':
      return componentName(project, clip.component) ?? clip.component.id;
    case 'caption':
      return 'Caption';
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Image';
  }
}

function summarizeMotionProps(project: Pick<Project, 'components'>, clip: MotionClip): string {
  const props = clip.props;
  if (
    clip.component.type === 'builtin' &&
    clip.component.id === 'counter' &&
    typeof props.from === 'number' &&
    typeof props.to === 'number'
  ) {
    const prefix = typeof props.prefix === 'string' ? props.prefix : '';
    const suffix = typeof props.suffix === 'string' ? props.suffix : '';
    const label = typeof props.label === 'string' ? normalizeSingleLine(props.label) : '';
    return truncateText(`${prefix}${props.from} → ${prefix}${props.to}${suffix}${label ? ` ${label}` : ''}`);
  }

  const fields = fieldsFor(project, clip.component);
  const parts: string[] = [];
  const seen = new Set<string>();

  const pushValue = (key: string, value: unknown) => {
    if (seen.has(key) || typeof value !== 'string') return;
    const clean = normalizeSingleLine(value);
    if (!clean || HEX_COLOR_RE.test(clean)) return;
    seen.add(key);
    parts.push(clean);
  };

  for (const key of SUMMARY_KEY_ORDER) {
    if (Object.hasOwn(props, key)) {
      const field = fields?.[key];
      if (!field || field.type === 'text') pushValue(key, props[key]);
    }
  }

  if (parts.length < 2) {
    for (const [key, value] of Object.entries(props)) {
      const field = fields?.[key];
      if (field && field.type !== 'text') continue;
      pushValue(key, value);
      if (parts.length >= 2) break;
    }
  }

  return truncateText(parts.slice(0, 2).join(' — '));
}

function summarizeClip(project: Pick<Project, 'assets' | 'components'>, clip: Clip): string {
  switch (clip.kind) {
    case 'caption':
      return truncateText(clip.text);
    case 'motion':
      return summarizeMotionProps(project, clip);
    case 'video':
    case 'audio':
    case 'image':
      return truncateText(project.assets[clip.assetId]?.name ?? clip.assetId);
  }
}

function markersInRange(markers: readonly Marker[], start: number, end: number): Marker[] {
  return markers
    .filter((marker) => marker.at >= start && marker.at < end)
    .sort((a, b) => a.at - b.at || a.label.localeCompare(b.label));
}

/** Extracts a sorted, flat list of shot rows from a project without mutating it. */
export function extractShotRows(project: Project): ShotRow[] {
  const trackById = new Map(project.tracks.map((track, index) => [track.id, { track, index }]));
  const incomingByClip = new Map<string, Transition>();
  for (const transition of Object.values(project.transitions)) {
    if (!incomingByClip.has(transition.right)) {
      incomingByClip.set(transition.right, transition);
    }
  }
  const allMarkers = Object.values(project.markers);

  const ordered = Object.values(project.clips)
    .map((clip) => {
      const entry = trackById.get(clip.trackId);
      return {
        clip,
        trackName: entry?.track.name ?? clip.trackId,
        trackKind: entry?.track.kind ?? 'video',
        trackIndex: entry?.index ?? Number.MAX_SAFE_INTEGER,
        endFrame: clipEnd(clip),
      };
    })
    .sort(
      (a, b) =>
        a.clip.start - b.clip.start ||
        a.trackIndex - b.trackIndex ||
        a.endFrame - b.endFrame ||
        a.clip.id.localeCompare(b.clip.id),
    );

  return ordered.map(({ clip, trackName, trackKind, endFrame }, idx) => {
    const incoming = incomingByClip.get(clip.id);
    const markerLabels = allMarkers
      .filter((marker) => clipContains(clip, marker.at))
      .sort((a, b) => a.at - b.at || a.label.localeCompare(b.label))
      .map((marker) => normalizeSingleLine(marker.label))
      .filter((label) => label.length > 0);

    return {
      index: idx + 1,
      clipId: clip.id,
      trackName,
      trackKind,
      startFrame: clip.start,
      endFrame,
      lengthFrames: clip.length,
      startTimecode: formatTimecode(clip.start, project.fps),
      endTimecode: formatTimecode(endFrame, project.fps),
      durationSec: roundSeconds(clip.length / project.fps),
      componentLabel: labelForClip(project, clip),
      textSummary: summarizeClip(project, clip),
      transitionIn: incoming ? formatTransition(incoming) : null,
      markerLabels,
    };
  });
}

/** Builds full shot-list metadata and rows for JSON or Markdown export. */
export function buildShotlist(project: Project): ShotlistSummary {
  const shots = extractShotRows(project);
  const clipCount = shots.length;
  const durationFrames = clipCount === 0 ? 0 : projectDuration(project);
  return {
    projectId: project.id,
    name: project.name,
    preset: project.preset,
    width: project.width,
    height: project.height,
    fps: project.fps,
    durationFrames,
    durationSec: roundSeconds(durationFrames / project.fps),
    durationTimecode: formatTimecode(durationFrames, project.fps),
    trackCount: project.tracks.length,
    clipCount,
    transitionCount: Object.keys(project.transitions).length,
    markerCount: Object.keys(project.markers).length,
    shots,
  };
}

function escapeMarkdownCell(value: string): string {
  return normalizeSingleLine(value).replace(/\|/g, '\\|');
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Exports a production shot-list as a Markdown document with project header and table. */
export function exportShotlistMarkdown(project: Project): string {
  const summary = buildShotlist(project);
  const lines = [
    `# Shot List — ${normalizeSingleLine(summary.name)}`,
    '',
    `- **Preset:** ${summary.preset} (${summary.width}×${summary.height})`,
    `- **Frame rate:** ${summary.fps} fps`,
    `- **Duration:** ${summary.durationTimecode} (${summary.durationSec.toFixed(2)}s, ${summary.durationFrames} frames)`,
    `- **Counts:** ${plural(summary.trackCount, 'track')} · ${plural(summary.clipCount, 'clip')} · ${plural(summary.transitionCount, 'transition')} · ${plural(summary.markerCount, 'marker')}`,
    '',
    '| # | Track | Kind | Start TC | End TC | Length | Component | Summary | Transition In | Markers |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of summary.shots) {
    const cells = [
      String(row.index),
      escapeMarkdownCell(row.trackName),
      row.trackKind,
      row.startTimecode,
      row.endTimecode,
      `${row.lengthFrames}f (${row.durationSec.toFixed(2)}s)`,
      escapeMarkdownCell(row.componentLabel),
      escapeMarkdownCell(row.textSummary) || '—',
      row.transitionIn ? escapeMarkdownCell(row.transitionIn) : '—',
      row.markerLabels.length > 0 ? escapeMarkdownCell(row.markerLabels.join('; ')) : '—',
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }

  if (summary.shots.length === 0) {
    lines.push('', '_No shots in timeline._');
  }

  return `${lines.join('\n')}\n`;
}

function escapeCsvField(value: string | number | null): string {
  if (value === null) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Exports the project shot-list as an RFC-4180 compliant CSV spreadsheet. */
export function exportShotlistCsv(project: Project): string {
  const rows = extractShotRows(project);
  const lines = [CSV_HEADERS.map((header) => escapeCsvField(header)).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.index,
        row.clipId,
        row.trackName,
        row.trackKind,
        row.startFrame,
        row.endFrame,
        row.lengthFrames,
        row.startTimecode,
        row.endTimecode,
        row.durationSec.toFixed(2),
        row.componentLabel,
        row.textSummary,
        row.transitionIn,
        row.markerLabels.join('; '),
      ]
        .map((field) => escapeCsvField(field))
        .join(','),
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}

function sanitizeEdlText(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) out += ' ';
    else out += ch;
  }
  return normalizeSingleLine(out);
}

function edlClipName(project: Pick<Project, 'assets' | 'components'>, clip: Clip): string {
  if (clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'audio') {
    return sanitizeEdlText(project.assets[clip.assetId]?.name ?? clip.assetId);
  }
  const summary = summarizeClip(project, clip);
  const label = labelForClip(project, clip);
  return sanitizeEdlText(summary ? `${label} - ${summary}` : label);
}

function primaryVideoTrackClips(project: Project): Clip[] {
  const videoTracks = project.tracks.filter((track) => track.kind === 'video');
  const clipsByTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const group = clipsByTrack.get(clip.trackId) ?? [];
    group.push(clip);
    clipsByTrack.set(clip.trackId, group);
  }
  const target = videoTracks.find((track) => (clipsByTrack.get(track.id)?.length ?? 0) > 0) ?? videoTracks[0];
  if (!target) return [];
  return [...(clipsByTrack.get(target.id) ?? [])].sort(
    (a, b) => a.start - b.start || clipEnd(a) - clipEnd(b) || a.id.localeCompare(b.id),
  );
}

/**
 * Exports the primary video track as a CMX 3600 Edit Decision List (`.edl`) with cuts and dissolves
 * suitable for round-tripping into DaVinci Resolve or Premiere Pro.
 */
export function exportCmxEdl(project: Project): string {
  const title = sanitizeEdlText(project.name) || 'Untitled Project';
  const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME'];
  const clips = primaryVideoTrackClips(project);
  if (clips.length === 0) {
    return `${lines.join('\n')}\n`;
  }

  const clipById = new Map(clips.map((clip) => [clip.id, clip]));
  const incomingById = new Map<string, Transition>();
  const outgoingById = new Map<string, Transition>();
  for (const transition of Object.values(project.transitions)) {
    if (clipById.has(transition.left) && clipById.has(transition.right)) {
      incomingById.set(transition.right, transition);
      outgoingById.set(transition.left, transition);
    }
  }
  const allMarkers = Object.values(project.markers);
  const tc = (frame: number) => formatTimecode(frame, project.fps);

  clips.forEach((clip, idx) => {
    const event = String(idx + 1).padStart(3, '0');
    const incoming = incomingById.get(clip.id);
    const outgoing = outgoingById.get(clip.id);
    const recIn = clip.start;
    const recEnd = clipEnd(clip);
    const visibleEnd = outgoing ? Math.max(recIn + 1, recEnd - outgoing.frames) : recEnd;
    const visibleLength = visibleEnd - recIn;
    const srcIn = clip.in;
    const srcOut = srcIn + visibleLength;

    lines.push('');
    if (incoming) {
      const prev = clipById.get(incoming.left);
      const prevSrc = prev ? prev.in + Math.max(0, recIn - prev.start) : 0;
      const transitionDur = String(Math.min(999, Math.max(1, incoming.frames))).padStart(3, '0');
      lines.push(`${event}  AX       V     C        ${tc(prevSrc)} ${tc(prevSrc)} ${tc(recIn)} ${tc(recIn)}`);
      lines.push(
        `${event}  AX       V     D    ${transitionDur} ${tc(srcIn)} ${tc(srcOut)} ${tc(recIn)} ${tc(visibleEnd)}`,
      );
    } else {
      lines.push(
        `${event}  AX       V     C        ${tc(srcIn)} ${tc(srcOut)} ${tc(recIn)} ${tc(visibleEnd)}`,
      );
    }

    lines.push(`* FROM CLIP NAME: ${edlClipName(project, clip)}`);
    if (incoming) {
      lines.push(`* TRANSITION: ${sanitizeEdlText(formatTransition(incoming))}`);
    }
    for (const marker of markersInRange(allMarkers, recIn, visibleEnd)) {
      const label = sanitizeEdlText(marker.label);
      if (label) lines.push(`* MARKER: ${tc(marker.at)} ${label}`);
    }
  });

  return `${lines.join('\n')}\n`;
}
