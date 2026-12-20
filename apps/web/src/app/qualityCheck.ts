import {
  type Clip,
  clipEnd,
  fieldsFor,
  type MotionClip,
  type Project,
  projectDuration,
  type Track,
} from '@motion-studio/core';

export type QualitySeverity = 'error' | 'warning' | 'info';
export type QualityGrade = 'A' | 'B' | 'C' | 'D' | 'F';
export type QualityCategory = 'typography' | 'camera' | 'safeArea' | 'contrast' | 'gap' | 'pacing';

export type QualityIssue = {
  id: string;
  severity: QualitySeverity;
  category: QualityCategory;
  message: string;
  fixHint: string;
  clipId?: string;
  frame?: number;
};

export type QualityReport = {
  score: number;
  grade: QualityGrade;
  issues: QualityIssue[];
};

const SEVERITY_WEIGHT: Record<QualitySeverity, number> = {
  error: 15,
  warning: 7,
  info: 3,
};

const SEVERITY_ORDER: Record<QualitySeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

const SAFE_AREA_RATIO = 0.44;
const STATIC_STRETCH_SECONDS = 4;

const OPAQUE_TEXT_BUILTINS = new Set(['title', 'counter', 'quote', 'endCard']);
const TEXT_BUILTINS = new Set(['title', 'lowerThird', 'counter', 'quote', 'endCard']);
const NON_HEADLINE_TEMPLATES = new Set(['uiPanel', 'checkbox', 'pill']);
const CAMERA_NAME_RE = /\bcamera\b/i;
const BG_NAME_RE = /\b(bg|background|backdrop)\b/i;

type RgbColor = { r: number; g: number; b: number; a: number };

const WHITE: RgbColor = { r: 255, g: 255, b: 255, a: 1 };

const NAMED_COLORS: Record<string, RgbColor> = {
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: WHITE,
  red: { r: 255, g: 0, b: 0, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  yellow: { r: 255, g: 255, b: 0, a: 1 },
  cyan: { r: 0, g: 255, b: 255, a: 1 },
  magenta: { r: 255, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
};

const HEX_RE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i;

/** Parse hex, rgb/rgba, or common named colors into 0..255 sRGB + 0..1 alpha. */
export function parseColor(input: unknown): RgbColor | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  const named = NAMED_COLORS[trimmed];
  if (named) return named;

  const hexMatch = HEX_RE.exec(trimmed);
  if (hexMatch) {
    const raw = hexMatch[1] ?? '';
    if (raw.length === 3 || raw.length === 4) {
      const c0 = raw.charAt(0);
      const c1 = raw.charAt(1);
      const c2 = raw.charAt(2);
      const c3 = raw.charAt(3);
      const r = Number.parseInt(c0 + c0, 16);
      const g = Number.parseInt(c1 + c1, 16);
      const b = Number.parseInt(c2 + c2, 16);
      const a = raw.length === 4 ? Number.parseInt(c3 + c3, 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    const a = raw.length === 8 ? Number.parseInt(raw.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgbMatch = RGB_RE.exec(trimmed);
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
    const g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
    const b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
    const a = rgbMatch[4] === undefined ? 1 : Math.min(1, Math.max(0, Number(rgbMatch[4])));
    return { r, g, b, a };
  }

  return null;
}

function linearize(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(c: RgbColor): number {
  return 0.2126 * linearize(c.r) + 0.7152 * linearize(c.g) + 0.0722 * linearize(c.b);
}

/** WCAG 2.1 contrast ratio between two opaque colors (1..21). */
export function contrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function isCameraClip(clip: Clip): boolean {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

function isBackgroundTemplate(clip: Clip): boolean {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'background';
}

function isPortraitProject(project: Project): boolean {
  return project.preset === '9:16' || project.height > project.width;
}

function gradeFor(score: number): QualityGrade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

function isTextHeadlineClip(clip: Clip): clip is MotionClip {
  if (clip.kind !== 'motion') return false;
  if (clip.component.type === 'builtin') return TEXT_BUILTINS.has(clip.component.id);
  if (clip.component.type === 'template') {
    if (NON_HEADLINE_TEMPLATES.has(clip.component.id)) return false;
    return clip.component.id === 'typeText' || typeof clip.props.text === 'string';
  }
  return (
    typeof clip.props.text === 'string' ||
    typeof clip.props.headline === 'string' ||
    typeof clip.props.quote === 'string'
  );
}

function colorFieldDefault(project: Project, clip: MotionClip, fieldName: string): string | undefined {
  const fields = fieldsFor(project, clip.component);
  const field = fields?.[fieldName];
  return field && field.type === 'color' ? field.default : undefined;
}

function textColorFor(project: Project, clip: Clip): RgbColor | null {
  if (clip.kind === 'caption') return WHITE;
  if (clip.kind !== 'motion') return null;
  if (isCameraClip(clip) || isBackgroundTemplate(clip)) return null;

  const explicit = clip.props.color ?? clip.props.textColor;
  if (explicit !== undefined) {
    const parsed = parseColor(explicit);
    return parsed && parsed.a >= 0.1 ? parsed : null;
  }

  const def = colorFieldDefault(project, clip, 'color') ?? colorFieldDefault(project, clip, 'textColor');
  if (def) {
    const parsed = parseColor(def);
    return parsed && parsed.a >= 0.1 ? parsed : null;
  }

  if (clip.component.type === 'builtin' && clip.component.id === 'endCard') {
    return WHITE;
  }

  return null;
}

function ownBackgroundColors(project: Project, clip: Clip): RgbColor[] {
  if (clip.kind !== 'motion') return [];
  if (isBackgroundTemplate(clip)) {
    const out: RgbColor[] = [];
    const c1 = parseColor(clip.props.color ?? colorFieldDefault(project, clip, 'color'));
    if (c1 && c1.a >= 0.1) out.push(c1);
    if (clip.props.mode !== 'solid') {
      const c2 = parseColor(clip.props.color2);
      if (c2 && c2.a >= 0.1) out.push(c2);
    }
    return out;
  }

  if (
    clip.props.transparent === true ||
    (clip.component.type === 'template' &&
      clip.component.id === 'typeText' &&
      clip.props.transparent !== false)
  ) {
    return [];
  }

  const explicitBg = clip.props.background ?? clip.props.backgroundColor;
  if (explicitBg !== undefined) {
    const parsed = parseColor(explicitBg);
    return parsed && parsed.a >= 0.1 ? [parsed] : [];
  }

  if (clip.component.type === 'builtin' && OPAQUE_TEXT_BUILTINS.has(clip.component.id)) {
    const def = colorFieldDefault(project, clip, 'background');
    const parsed = parseColor(def);
    return parsed && parsed.a >= 0.1 ? [parsed] : [];
  }

  return [];
}

function checkTypography(project: Project, clips: Clip[], issues: QualityIssue[]) {
  const minFont = isPortraitProject(project) ? 46 : 56;
  const orientation = isPortraitProject(project) ? '9:16' : '16:9';

  for (const clip of clips) {
    if (!isTextHeadlineClip(clip)) continue;
    const rawSize = clip.props.fontSize;
    let fontSize: number | undefined;
    if (typeof rawSize === 'number' && Number.isFinite(rawSize)) {
      fontSize = rawSize;
    } else if (clip.component.type === 'template' && clip.component.id === 'typeText') {
      const field = fieldsFor(project, clip.component)?.fontSize;
      if (field?.type === 'number') fontSize = field.default;
    }
    if (fontSize === undefined || fontSize >= minFont) continue;

    issues.push({
      id: `typography-${clip.id}`,
      severity: fontSize < minFont * 0.7 ? 'error' : 'warning',
      category: 'typography',
      message: `Text size ${Math.round(fontSize)}px is below the ${minFont}px floor for ${orientation}.`,
      fixHint: `Increase fontSize to at least ${minFont}px so headlines stay readable on mobile and previews.`,
      clipId: clip.id,
      frame: clip.start,
    });
  }
}

function checkCameraOrder(tracks: Track[], clipsByTrack: Map<string, Clip[]>, issues: QualityIssue[]) {
  const visualTracks = tracks
    .map((track, index) => ({ track, index, clips: clipsByTrack.get(track.id) ?? [] }))
    .filter((entry) => entry.track.kind === 'video' || entry.track.kind === 'overlay');

  for (const entry of visualTracks) {
    const cameraClips = entry.clips.filter(isCameraClip);
    const isCameraTrack = cameraClips.length > 0 || CAMERA_NAME_RE.test(entry.track.name);
    if (!isCameraTrack) continue;

    const higherContent = visualTracks.find(
      (other) => other.index > entry.index && other.clips.some((clip) => !isCameraClip(clip)),
    );
    if (!higherContent) continue;

    const anchorClip = cameraClips[0];
    issues.push({
      id: `camera-${entry.track.id}`,
      severity: 'error',
      category: 'camera',
      message: `Camera track "${entry.track.name}" is below content track "${higherContent.track.name}".`,
      fixHint:
        'Move the camera track above all content tracks so camera motion transforms every layer below it.',
      clipId: anchorClip?.id,
      frame: anchorClip?.start ?? 0,
    });
  }
}

function checkSafeArea(project: Project, clips: Clip[], issues: QualityIssue[]) {
  const maxX = project.width * SAFE_AREA_RATIO;
  const maxY = project.height * SAFE_AREA_RATIO;

  for (const clip of clips) {
    if (clip.kind === 'audio' || isCameraClip(clip)) continue;

    let worstOverflow = 0;
    let worstAxis: 'x' | 'y' = 'x';
    let worstValue = 0;
    let worstLimit = maxX;
    let worstFrame = clip.start;

    const inspect = (axis: 'x' | 'y', value: number, frame: number) => {
      const limit = axis === 'x' ? maxX : maxY;
      const abs = Math.abs(value);
      if (abs <= limit) return;
      const overflow = abs / limit;
      if (overflow > worstOverflow) {
        worstOverflow = overflow;
        worstAxis = axis;
        worstValue = value;
        worstLimit = limit;
        worstFrame = frame;
      }
    };

    const baseX = clip.values.x ?? 0;
    const baseY = clip.values.y ?? 0;
    inspect('x', baseX, clip.start);
    inspect('y', baseY, clip.start);

    const endSource = clip.in + clip.length;
    for (const axis of ['x', 'y'] as const) {
      const keys = clip.keys[axis];
      if (!keys) continue;
      for (const key of keys) {
        if (key.at < clip.in || key.at > endSource) continue;
        inspect(axis, key.value, clip.start + (key.at - clip.in));
      }
    }

    if (worstOverflow === 0) continue;
    const halfCanvas = worstAxis === 'x' ? project.width * 0.5 : project.height * 0.5;
    const severity: QualitySeverity = Math.abs(worstValue) > halfCanvas ? 'error' : 'warning';

    issues.push({
      id: `safe-area-${clip.id}`,
      severity,
      category: 'safeArea',
      message: `Clip exceeds safe area on ${worstAxis.toUpperCase()} (${Math.round(worstValue)}px vs ±${Math.round(worstLimit)}px).`,
      fixHint: `Bring ${worstAxis.toUpperCase()} within ±${Math.round(worstLimit)}px to avoid edge clipping on cropped displays.`,
      clipId: clip.id,
      frame: worstFrame,
    });
  }
}

function checkContrast(
  project: Project,
  tracks: Track[],
  trackIndexById: Map<string, number>,
  clips: Clip[],
  clipsByTrack: Map<string, Clip[]>,
  issues: QualityIssue[],
) {
  for (const clip of clips) {
    if (clip.kind === 'audio' || clip.kind === 'video' || clip.kind === 'image') continue;
    const fg = textColorFor(project, clip);
    if (!fg) continue;

    const ownBgs = ownBackgroundColors(project, clip);
    const clipTrackIndex = trackIndexById.get(clip.trackId) ?? 0;
    const end = clipEnd(clip);

    let worstRatio = Number.POSITIVE_INFINITY;
    let worstFrame = clip.start;
    let comparedAgainst = '';

    const testBg = (bg: RgbColor, frame: number, label: string) => {
      const ratio = contrastRatio(fg, bg);
      if (ratio < worstRatio) {
        worstRatio = ratio;
        worstFrame = frame;
        comparedAgainst = label;
      }
    };

    if (ownBgs.length > 0) {
      for (const bg of ownBgs) testBg(bg, clip.start, 'its background');
    } else {
      // Transparent text clip: look for the highest overlapping background clip on a lower track.
      for (let i = clipTrackIndex - 1; i >= 0; i--) {
        const lowerTrack = tracks[i];
        if (
          !lowerTrack ||
          lowerTrack.hidden ||
          lowerTrack.kind === 'audio' ||
          lowerTrack.kind === 'caption'
        ) {
          continue;
        }
        const lowerClips = clipsByTrack.get(lowerTrack.id) ?? [];
        for (const lower of lowerClips) {
          const overlapStart = Math.max(clip.start, lower.start);
          const overlapEnd = Math.min(end, clipEnd(lower));
          if (overlapStart >= overlapEnd) continue;
          const bgs = ownBackgroundColors(project, lower);
          if (bgs.length === 0) continue;
          for (const bg of bgs) testBg(bg, overlapStart, `"${lowerTrack.name}"`);
        }
        if (Number.isFinite(worstRatio)) break;
      }
    }

    if (!Number.isFinite(worstRatio) || worstRatio >= 4.5) continue;
    const formatted = worstRatio.toFixed(2);
    issues.push({
      id: `contrast-${clip.id}`,
      severity: worstRatio < 3.0 ? 'error' : 'warning',
      category: 'contrast',
      message: `Low contrast (${formatted}:1) between text and ${comparedAgainst}.`,
      fixHint: 'Adjust text or background color to reach at least 4.5:1 WCAG contrast.',
      clipId: clip.id,
      frame: worstFrame,
    });
  }
}

function checkMicroGaps(tracks: Track[], clipsByTrack: Map<string, Clip[]>, issues: QualityIssue[]) {
  for (const track of tracks) {
    const isVideoTrack = track.kind === 'video';
    const isBackgroundTrack = track.kind === 'overlay' && BG_NAME_RE.test(track.name);
    const rawClips = clipsByTrack.get(track.id) ?? [];
    const targetClips = isVideoTrack
      ? rawClips.filter((clip) => clip.kind !== 'audio')
      : isBackgroundTrack
        ? rawClips.filter((clip) => clip.kind !== 'audio')
        : rawClips.filter(isBackgroundTemplate);

    if (targetClips.length < 2) continue;
    const sorted = [...targetClips].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    const first = sorted[0];
    if (!first) continue;
    let runningEnd = clipEnd(first);

    for (let i = 1; i < sorted.length; i++) {
      const clip = sorted[i];
      if (!clip) continue;
      const gap = clip.start - runningEnd;
      if (gap >= 1 && gap <= 3) {
        const range = gap === 1 ? `frame ${runningEnd}` : `frames ${runningEnd}–${clip.start - 1}`;
        issues.push({
          id: `gap-${track.id}-${runningEnd}`,
          severity: 'warning',
          category: 'gap',
          message: `Accidental ${gap}-frame dark gap on "${track.name}" (${range}).`,
          fixHint: 'Snap or extend the previous clip to remove the brief flash of empty background.',
          clipId: clip.id,
          frame: runningEnd,
        });
      }
      runningEnd = Math.max(runningEnd, clipEnd(clip));
    }
  }
}

function checkStaticStretches(project: Project, clips: Clip[], issues: QualityIssue[]) {
  if (clips.length === 0) return;
  const duration = projectDuration(project);
  const threshold = project.fps * STATIC_STRETCH_SECONDS;
  if (duration <= threshold) return;

  const events = new Set<number>([0, duration]);
  for (const clip of clips) {
    events.add(clip.start);
    const endSource = clip.in + clip.length;
    for (const keys of Object.values(clip.keys)) {
      for (const key of keys) {
        if (key.at < clip.in || key.at > endSource) continue;
        events.add(clip.start + (key.at - clip.in));
      }
    }
  }

  for (const transition of Object.values(project.transitions)) {
    const right = project.clips[transition.right];
    if (!right) continue;
    events.add(right.start);
    events.add(Math.min(duration, right.start + transition.frames));
  }

  const sortedEvents = [...events].filter((f) => f >= 0 && f <= duration).sort((a, b) => a - b);

  for (let i = 0; i < sortedEvents.length - 1; i++) {
    const start = sortedEvents[i];
    const end = sortedEvents[i + 1];
    if (start === undefined || end === undefined) continue;
    const span = end - start;
    if (span <= threshold) continue;

    const active = clips.find((clip) => clip.start <= start && clipEnd(clip) > start);
    const seconds = (span / project.fps).toFixed(1);
    issues.push({
      id: `pacing-${start}-${end}`,
      severity: span > threshold * 2 ? 'warning' : 'info',
      category: 'pacing',
      message: `${seconds}s static stretch with no cuts, transitions, or keyframes (frames ${start}–${end}).`,
      fixHint: 'Add a subtle keyframe move, transition, or cut every 3–4 seconds to keep momentum.',
      clipId: active?.id,
      frame: start,
    });
  }
}

/** Fast, pure, read-only quality analyzer for a Motion Studio project. */
export function analyzeProjectQuality(project: Project): QualityReport {
  const clips = Object.values(project.clips);
  const tracks = project.tracks;
  const trackIndexById = new Map<string, number>();
  const clipsByTrack = new Map<string, Clip[]>();

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    if (!track) continue;
    trackIndexById.set(track.id, i);
    clipsByTrack.set(track.id, []);
  }
  for (const clip of clips) {
    const list = clipsByTrack.get(clip.trackId);
    if (list) list.push(clip);
  }

  const issues: QualityIssue[] = [];
  checkTypography(project, clips, issues);
  checkCameraOrder(tracks, clipsByTrack, issues);
  checkSafeArea(project, clips, issues);
  checkContrast(project, tracks, trackIndexById, clips, clipsByTrack, issues);
  checkMicroGaps(tracks, clipsByTrack, issues);
  checkStaticStretches(project, clips, issues);

  issues.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.frame ?? Number.MAX_SAFE_INTEGER) - (b.frame ?? Number.MAX_SAFE_INTEGER) ||
      a.id.localeCompare(b.id),
  );

  let penalty = 0;
  for (const issue of issues) penalty += SEVERITY_WEIGHT[issue.severity];
  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  return { score, grade: gradeFor(score), issues };
}
