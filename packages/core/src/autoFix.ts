// Pure, undoable visual & structural quality auto-fixer.
// Scans a project and emits validated Command batches ready for commit() or edit_propose.
import { fieldsFor } from './catalog';
import { type Command, CommandSchema } from './commands';
import type { Clip, Id, MotionClip, Project, Track } from './model';
import { clipEnd } from './time';

export type AutoFixCategory = 'camera-order' | 'tiny-text' | 'safe-area' | 'micro-gap' | 'contrast';

export type AutoFixOptions = {
  fixCameraOrder?: boolean;
  fixTinyText?: boolean;
  fixSafeArea?: boolean;
  fixMicroGaps?: boolean;
  fixContrast?: boolean;
};

export type AutoFixItem = {
  category: AutoFixCategory;
  clipId?: Id;
  trackId?: Id;
  description: string;
};

export type AutoFixPlan = {
  commands: Command[];
  fixes: AutoFixItem[];
  summary: string;
};

const TEXT_BUILTIN_IDS = new Set(['title', 'quote', 'endCard', 'lowerThird']);
const TEXT_TEMPLATE_IDS = new Set(['typeText']);
const SAFE_AREA_RATIO = 0.44;
const MICRO_GAP_MIN = 1;
const MICRO_GAP_MAX = 3;
const MIN_CONTRAST_RATIO = 4.5;
const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#1d1c1d';
const BG_TRACK_NAME_RE = /\b(background|bg)\b/i;

function isCameraClip(clip: Clip): clip is MotionClip {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

function isBackgroundClip(clip: Clip): clip is MotionClip {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'background';
}

function isTextMotionClip(clip: Clip): clip is MotionClip {
  if (clip.kind !== 'motion') return false;
  if (clip.component.type === 'builtin') return TEXT_BUILTIN_IDS.has(clip.component.id);
  if (clip.component.type === 'template') return TEXT_TEMPLATE_IDS.has(clip.component.id);
  return false;
}

function isBackgroundTrack(track: Track): boolean {
  return track.kind === 'video' || (track.kind === 'overlay' && BG_TRACK_NAME_RE.test(track.name));
}

function parseHexRgb(hex: string): [number, number, number] | undefined {
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(hex);
  if (short?.[1] && short[2] && short[3]) {
    return [
      Number.parseInt(short[1] + short[1], 16),
      Number.parseInt(short[2] + short[2], 16),
      Number.parseInt(short[3] + short[3], 16),
    ];
  }
  const full = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!full?.[1]) return undefined;
  const n = Number.parseInt(full[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function channelToLinear(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance (0..1) for a `#rgb` or `#rrggbb` hex color. */
export function relativeLuminance(hex: string): number | undefined {
  const rgb = parseHexRgb(hex);
  if (!rgb) return undefined;
  const [r, g, b] = rgb;
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

/** WCAG 2.1 contrast ratio (1..21) between two hex colors. */
export function contrastRatio(hexA: string, hexB: string): number | undefined {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  if (la === undefined || lb === undefined) return undefined;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function pickReadableColor(bgHex: string): string {
  const lightRatio = contrastRatio(LIGHT_TEXT, bgHex) ?? 0;
  const darkRatio = contrastRatio(DARK_TEXT, bgHex) ?? 0;
  return lightRatio >= darkRatio ? LIGHT_TEXT : DARK_TEXT;
}

function buildSummary(fixes: readonly AutoFixItem[]): string {
  if (fixes.length === 0) return 'No quality issues found; project looks clean.';
  const counts = new Map<AutoFixCategory, number>();
  for (const fix of fixes) counts.set(fix.category, (counts.get(fix.category) ?? 0) + 1);
  const breakdown = [...counts.entries()].map(([category, count]) => `${count} ${category}`).join(', ');
  return `Planned ${fixes.length} quality ${fixes.length === 1 ? 'fix' : 'fixes'} (${breakdown}).`;
}

/**
 * Scan a project and emit validated, undoable commands that fix common visual and structural issues:
 * camera track order, tiny text, safe-area overflow, 1–3 frame background gaps, and low-contrast text.
 */
export function buildAutoFixCommands(project: Project, opts: AutoFixOptions = {}): AutoFixPlan {
  const {
    fixCameraOrder = true,
    fixTinyText = true,
    fixSafeArea = true,
    fixMicroGaps = true,
    fixContrast = true,
  } = opts;

  const commands: Command[] = [];
  const fixes: AutoFixItem[] = [];

  const trackById = new Map(project.tracks.map((t) => [t.id, t]));
  const trackIndexById = new Map(project.tracks.map((t, i) => [t.id, i]));
  const clipsByTrack = new Map<Id, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const list = clipsByTrack.get(clip.trackId);
    if (list) list.push(clip);
    else clipsByTrack.set(clip.trackId, [clip]);
  }
  for (const list of clipsByTrack.values()) {
    list.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  }

  const orderedClips = project.tracks.flatMap((t) => clipsByTrack.get(t.id) ?? []);
  const emit = (command: Command) => {
    commands.push(CommandSchema.parse(command));
  };

  // 1. Camera track order: move any track holding a camera clip above all other visual tracks.
  if (fixCameraOrder && project.tracks.length > 1) {
    const cameraTrackIds = project.tracks
      .filter((t) => (clipsByTrack.get(t.id) ?? []).some(isCameraClip))
      .map((t) => t.id);
    if (cameraTrackIds.length > 0) {
      const cameraTrackSet = new Set(cameraTrackIds);
      const trackOrder = project.tracks.map((t) => t.id);
      const topIndex = project.tracks.length - 1;
      for (const camId of cameraTrackIds) {
        const currentIndex = trackOrder.indexOf(camId);
        let highestVisualIndex = -1;
        for (let i = 0; i < trackOrder.length; i++) {
          const id = trackOrder[i];
          if (!id || cameraTrackSet.has(id)) continue;
          const track = trackById.get(id);
          if (track && (track.kind === 'video' || track.kind === 'overlay')) highestVisualIndex = i;
        }
        if (currentIndex >= 0 && currentIndex < highestVisualIndex) {
          emit({ op: 'track.move', id: camId, index: topIndex });
          trackOrder.splice(currentIndex, 1);
          trackOrder.splice(topIndex, 0, camId);
          fixes.push({
            category: 'camera-order',
            trackId: camId,
            description: `Moved camera track "${trackById.get(camId)?.name ?? camId}" to the top (index ${topIndex}).`,
          });
        }
      }
    }
  }

  // 2. Tiny typography: bump text/headline motion clips below readable minimum.
  if (fixTinyText) {
    const isVertical = project.preset === '9:16' || project.height > project.width;
    const minFontSize = isVertical ? 46 : 56;
    const preferredFontSize = isVertical ? 58 : 72;
    for (const clip of orderedClips) {
      if (!isTextMotionClip(clip)) continue;
      if (trackById.get(clip.trackId)?.locked) continue;
      const fields = fieldsFor(project, clip.component);
      const fontSizeField = fields?.fontSize;
      if (fontSizeField?.type !== 'number') continue;
      const raw = clip.props.fontSize;
      const currentSize = typeof raw === 'number' && Number.isFinite(raw) ? raw : fontSizeField.default;
      const targetSize = Math.min(fontSizeField.max, Math.max(fontSizeField.min, preferredFontSize));
      if (currentSize < minFontSize && targetSize > currentSize) {
        emit({ op: 'clip.props', id: clip.id, patch: { fontSize: targetSize } });
        fixes.push({
          category: 'tiny-text',
          clipId: clip.id,
          trackId: clip.trackId,
          description: `Bumped fontSize from ${currentSize}px to ${targetSize}px for legibility on ${project.preset}.`,
        });
      }
    }
  }

  // 3. Safe-area clamping: keep non-background, non-camera visual clips within ±44% of frame size.
  if (fixSafeArea) {
    const maxAbsX = Math.round(project.width * SAFE_AREA_RATIO);
    const maxAbsY = Math.round(project.height * SAFE_AREA_RATIO);
    for (const clip of orderedClips) {
      if (clip.kind === 'audio' || clip.kind === 'caption') continue;
      if (isBackgroundClip(clip) || isCameraClip(clip)) continue;
      if (trackById.get(clip.trackId)?.locked) continue;
      for (const channel of ['x', 'y'] as const) {
        const value = clip.values[channel];
        if (value === undefined || !Number.isFinite(value)) continue;
        const limit = channel === 'x' ? maxAbsX : maxAbsY;
        if (Math.abs(value) > limit) {
          const clamped = Math.max(-limit, Math.min(limit, value));
          emit({ op: 'clip.value', id: clip.id, channel, value: clamped });
          fixes.push({
            category: 'safe-area',
            clipId: clip.id,
            trackId: clip.trackId,
            description: `Clamped ${channel} from ${value}px to ${clamped}px inside action-safe bounds (±${limit}px).`,
          });
        }
      }
    }
  }

  // 4. Micro-gaps: close 1–3 frame gaps between consecutive non-audio clips on video/background tracks.
  if (fixMicroGaps) {
    for (const track of project.tracks) {
      if (track.locked || !isBackgroundTrack(track)) continue;
      const clips = (clipsByTrack.get(track.id) ?? []).filter((c) => c.kind !== 'audio');
      for (let i = 0; i < clips.length - 1; i++) {
        const left = clips[i];
        const right = clips[i + 1];
        if (!left || !right) continue;
        const gap = right.start - clipEnd(left);
        if (gap < MICRO_GAP_MIN || gap > MICRO_GAP_MAX) continue;
        const newLength = left.length + gap;
        const neededSourceEnd = left.in + newLength;
        if (left.kind === 'motion') {
          if (neededSourceEnd > left.designDurationInFrames) {
            emit({ op: 'clip.retime', id: left.id, designDurationInFrames: neededSourceEnd });
          }
        } else if (left.kind === 'video') {
          const asset = project.assets[left.assetId];
          if (!asset || (asset.length !== null && neededSourceEnd > asset.length)) continue;
        }
        emit({ op: 'clip.trim', id: left.id, start: left.start, length: newLength });
        fixes.push({
          category: 'micro-gap',
          clipId: left.id,
          trackId: track.id,
          description: `Extended clip ${left.id} by ${gap} ${gap === 1 ? 'frame' : 'frames'} to close gap before ${right.id}.`,
        });
      }
    }
  }

  // 5. Low-contrast text: ensure WCAG 4.5:1 contrast against underlying overlapping background clip.
  if (fixContrast) {
    const backgroundClips = orderedClips.filter((clip): clip is MotionClip => {
      if (!isBackgroundClip(clip)) return false;
      const track = trackById.get(clip.trackId);
      return Boolean(track && !track.hidden);
    });
    for (const clip of orderedClips) {
      if (!isTextMotionClip(clip)) continue;
      if (trackById.get(clip.trackId)?.locked) continue;
      const fields = fieldsFor(project, clip.component);
      const colorField = fields?.color;
      if (colorField?.type !== 'color') continue;
      const fg = typeof clip.props.color === 'string' ? clip.props.color : colorField.default;
      const textTrackIndex = trackIndexById.get(clip.trackId) ?? -1;
      const textEnd = clipEnd(clip);

      let bgColor: string | undefined;
      if (clip.props.transparent === false && typeof clip.props.background === 'string') {
        bgColor = clip.props.background;
      } else {
        let bestTrackIndex = -1;
        for (const bg of backgroundClips) {
          const bgTrackIndex = trackIndexById.get(bg.trackId) ?? -1;
          if (bgTrackIndex >= textTrackIndex || bgTrackIndex < bestTrackIndex) continue;
          if (bg.start < textEnd && clipEnd(bg) > clip.start) {
            bestTrackIndex = bgTrackIndex;
            const bgFields = fieldsFor(project, bg.component);
            const bgDefault = bgFields?.color?.type === 'color' ? bgFields.color.default : '#101014';
            bgColor = typeof bg.props.color === 'string' ? bg.props.color : bgDefault;
          }
        }
      }
      if (!bgColor) continue;
      const ratio = contrastRatio(fg, bgColor);
      if (ratio === undefined || ratio >= MIN_CONTRAST_RATIO) continue;
      const replacement = pickReadableColor(bgColor);
      if (replacement.toLowerCase() === fg.toLowerCase()) continue;
      emit({ op: 'clip.props', id: clip.id, patch: { color: replacement } });
      fixes.push({
        category: 'contrast',
        clipId: clip.id,
        trackId: clip.trackId,
        description: `Changed text color from ${fg} to ${replacement} over ${bgColor} (contrast ${ratio.toFixed(2)}:1 < ${MIN_CONTRAST_RATIO}:1).`,
      });
    }
  }

  return { commands, fixes, summary: buildSummary(fixes) };
}
