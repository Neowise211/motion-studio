// Pure TypeScript static quality linter for Project documents.
// Runs in <5ms with no headless browser: inspects typography, UI sizing, safe areas,
// pacing, camera layering, WCAG contrast, and background continuity.
import { z } from 'zod';
import { fieldsFor } from './catalog';
import type { Clip, MotionClip, Project } from './model';
import { clipEnd, projectDuration } from './time';

export const AuditSeveritySchema = z.enum(['error', 'warning', 'info']);
export type AuditSeverity = z.infer<typeof AuditSeveritySchema>;

export const AuditCategorySchema = z.enum([
  'typography',
  'layout',
  'safe-area',
  'pacing',
  'layering',
  'contrast',
  'continuity',
]);
export type AuditCategory = z.infer<typeof AuditCategorySchema>;

export const AuditIssueSchema = z.strictObject({
  id: z.string(),
  severity: AuditSeveritySchema,
  category: AuditCategorySchema,
  frame: z.number().int().min(0).optional(),
  clipId: z.string().optional(),
  message: z.string(),
  fixHint: z.string(),
});
export type AuditIssue = z.infer<typeof AuditIssueSchema>;

export const AuditGradeSchema = z.enum(['A', 'B', 'C', 'D', 'F']);
export type AuditGrade = z.infer<typeof AuditGradeSchema>;

export const AuditResultSchema = z.strictObject({
  score: z.number().int().min(0).max(100),
  grade: AuditGradeSchema,
  issues: z.array(AuditIssueSchema),
  summary: z.string(),
});
export type AuditResult = z.infer<typeof AuditResultSchema>;

/** Minimum recommended dead-air threshold (4 seconds at 30 fps). */
const MAX_STATIC_FRAMES = 120;
/** Maximum safe offset from frame center as a fraction of frame width/height. */
const SAFE_AREA_OFFSET_RATIO = 0.45;
/** Minimum WCAG 2.1 AA contrast ratio for text over background. */
const MIN_WCAG_CONTRAST = 4.5;
/** Minimum UI panel/window width as a fraction of frame width. */
const MIN_UI_WIDTH_RATIO = 0.35;

const UI_TEMPLATES = new Set(['uiPanel', 'appWindow', 'imageCard', 'posterArt']);
const TEXT_TEMPLATES = new Set(['typeText', 'checkbox', 'pill']);
const TEXT_BUILTINS = new Set(['title', 'lowerThird', 'quote', 'counter', 'endCard']);
const OPAQUE_BUILTINS = new Set(['title', 'quote', 'counter', 'endCard']);

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/** Parse #RGB, #RRGGBB, or #RRGGBBAA into [r, g, b] in 0..255, or undefined if unparseable. */
export function parseHexColor(hex: string): [number, number, number] | undefined {
  const clean = hex.trim();
  if (!clean.startsWith('#')) return undefined;
  const body = clean.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(body)) {
    const r = Number.parseInt(`${body[0]}${body[0]}`, 16);
    const g = Number.parseInt(`${body[1]}${body[1]}`, 16);
    const b = Number.parseInt(`${body[2]}${body[2]}`, 16);
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(body)) {
    const r = Number.parseInt(body.slice(0, 2), 16);
    const g = Number.parseInt(body.slice(2, 4), 16);
    const b = Number.parseInt(body.slice(4, 6), 16);
    return [r, g, b];
  }
  return undefined;
}

function channelLuminance(byte: number): number {
  const s = byte / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance (0..1) of a hex color. */
export function relativeLuminance(hex: string): number | undefined {
  const rgb = parseHexColor(hex);
  if (!rgb) return undefined;
  return (
    0.2126 * channelLuminance(rgb[0]) + 0.7152 * channelLuminance(rgb[1]) + 0.0722 * channelLuminance(rgb[2])
  );
}

/** WCAG 2.1 contrast ratio between two hex colors (1..21). */
export function wcagContrastRatio(fgHex: string, bgHex: string): number | undefined {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  if (l1 === undefined || l2 === undefined) return undefined;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function resolveProp(project: Project, clip: MotionClip, name: string): unknown {
  if (Object.hasOwn(clip.props, name)) return clip.props[name];
  const fields = fieldsFor(project, clip.component);
  return fields?.[name]?.default;
}

function clipTemplateId(clip: Clip): string | undefined {
  return clip.kind === 'motion' && clip.component.type === 'template' ? clip.component.id : undefined;
}

function clipBuiltinId(clip: Clip): string | undefined {
  return clip.kind === 'motion' && clip.component.type === 'builtin' ? clip.component.id : undefined;
}

function overlaps(a: Clip, b: Clip): boolean {
  return a.start < clipEnd(b) && b.start < clipEnd(a);
}

function overlapStart(a: Clip, b: Clip): number {
  return Math.max(a.start, b.start);
}

function backgroundColorsOf(project: Project, clip: Clip): string[] {
  if (clip.kind !== 'motion') return [];
  const tpl = clipTemplateId(clip);
  const builtin = clipBuiltinId(clip);
  if (tpl === 'background') {
    const mode = str(resolveProp(project, clip, 'mode')) ?? 'solid';
    const c1 = str(resolveProp(project, clip, 'color'));
    const c2 = str(resolveProp(project, clip, 'color2'));
    const colors: string[] = [];
    if (c1 && parseHexColor(c1)) colors.push(c1);
    if (mode !== 'solid' && c2 && parseHexColor(c2)) colors.push(c2);
    return colors;
  }
  if (tpl === 'uiPanel') {
    const bg = str(resolveProp(project, clip, 'background'));
    return bg && parseHexColor(bg) ? [bg] : [];
  }
  if (tpl === 'typeText') {
    const transparent = bool(resolveProp(project, clip, 'transparent')) ?? true;
    if (!transparent) {
      const bg = str(resolveProp(project, clip, 'background'));
      return bg && parseHexColor(bg) ? [bg] : [];
    }
    return [];
  }
  if (builtin && OPAQUE_BUILTINS.has(builtin)) {
    const bg = str(resolveProp(project, clip, 'background'));
    return bg && parseHexColor(bg) ? [bg] : [];
  }
  return [];
}

function gradeFor(score: number): AuditGrade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

const PENALTY: Record<AuditSeverity, number> = {
  error: 15,
  warning: 8,
  info: 2,
};

/**
 * Statically inspect a Project document for visual, layout, contrast, layering, and pacing issues.
 * Pure, deterministic, and fast (<5ms). Never mutates the project.
 */
export function auditProject(project: Project): AuditResult {
  const issues: AuditIssue[] = [];
  let seq = 0;
  const addIssue = (issue: Omit<AuditIssue, 'id'>) => {
    issues.push({ id: `aud_${++seq}`, ...issue });
  };

  const trackIndex = new Map<string, number>();
  const trackById = new Map<string, Project['tracks'][number]>();
  project.tracks.forEach((t, i) => {
    trackIndex.set(t.id, i);
    trackById.set(t.id, t);
  });

  const allClips = Object.values(project.clips).filter((c) => {
    const track = trackById.get(c.trackId);
    return track !== undefined && !track.hidden;
  });
  const visualClips = allClips.filter((c) => {
    const track = trackById.get(c.trackId);
    return track !== undefined && track.kind !== 'audio';
  });

  const isVertical = project.height > project.width;
  const minHeadlineFont = isVertical ? 42 : 48;
  const minUiFont = isVertical ? 22 : 24;
  const maxSafeX = project.width * SAFE_AREA_OFFSET_RATIO;
  const maxSafeY = project.height * SAFE_AREA_OFFSET_RATIO;

  // 1. Typography, 2. Tiny UI Panels, 3. Safe-area clipping, 5. Camera layering
  for (const clip of visualClips) {
    const tpl = clipTemplateId(clip);
    const clipScale = num(clip.values.scale) ?? 1;
    const myTrackIdx = trackIndex.get(clip.trackId) ?? 0;

    // Rule 1: Tiny typography
    if (clip.kind === 'motion') {
      if (tpl === 'typeText') {
        const rawFont = num(resolveProp(project, clip, 'fontSize'));
        if (rawFont !== undefined) {
          const effFont = rawFont * clipScale;
          if (effFont < minHeadlineFont) {
            addIssue({
              severity: effFont < minHeadlineFont * 0.6 ? 'error' : 'warning',
              category: 'typography',
              frame: clip.start,
              clipId: clip.id,
              message: `Headline font size (${Math.round(effFont)}px) is too small for ${project.width}x${project.height} (minimum ${minHeadlineFont}px).`,
              fixHint: `Increase props.fontSize to at least ${isVertical ? 54 : 72}px (90-110px for hero headlines on 1080p).`,
            });
          }
        }
      } else if (tpl && (tpl === 'uiPanel' || tpl === 'checkbox' || tpl === 'pill')) {
        const rawFont = num(resolveProp(project, clip, 'fontSize'));
        const propScale = num(resolveProp(project, clip, 'scale')) ?? 1;
        if (rawFont !== undefined) {
          const effFont = rawFont * propScale * clipScale;
          if (effFont < minUiFont) {
            addIssue({
              severity: 'warning',
              category: 'typography',
              frame: clip.start,
              clipId: clip.id,
              message: `Text size (${Math.round(effFont)}px) on ${tpl} reads too small on ${project.width}x${project.height} (minimum ${minUiFont}px).`,
              fixHint: `Increase props.fontSize or props.scale so rendered text is at least ${isVertical ? 28 : 30}px.`,
            });
          }
        }
      }

      // Rule 2: Tiny UI panels
      if (tpl && UI_TEMPLATES.has(tpl)) {
        const rawWidth = num(resolveProp(project, clip, 'width'));
        const propScale = num(resolveProp(project, clip, 'scale')) ?? 1;
        if (rawWidth !== undefined) {
          const effWidth = rawWidth * propScale * clipScale;
          const minWidth = project.width * MIN_UI_WIDTH_RATIO;
          if (effWidth < minWidth) {
            addIssue({
              severity: 'warning',
              category: 'layout',
              frame: clip.start,
              clipId: clip.id,
              message: `UI element ${tpl} is only ${Math.round(effWidth)}px wide (${Math.round((effWidth / project.width) * 100)}% of ${project.width}px frame width; minimum 35%).`,
              fixHint: `Increase props.width to at least ${Math.ceil(minWidth)}px or increase props.scale.`,
            });
          }
        }
      }

      // Rule 5: Camera layer bug
      if (tpl === 'camera') {
        const affectedAbove = visualClips.filter((other) => {
          if (other.id === clip.id) return false;
          if (clipTemplateId(other) === 'camera') return false;
          const otherTrack = trackById.get(other.trackId);
          if (!otherTrack || otherTrack.kind === 'caption') return false;
          const otherIdx = trackIndex.get(other.trackId) ?? 0;
          return otherIdx > myTrackIdx && overlaps(clip, other);
        });
        if (affectedAbove.length > 0) {
          const firstAbove = affectedAbove[0] as Clip;
          addIssue({
            severity: 'error',
            category: 'layering',
            frame: overlapStart(clip, firstAbove),
            clipId: clip.id,
            message: `Camera clip sits on track index ${myTrackIdx}, below ${affectedAbove.length} overlapping content clip(s) (e.g. ${firstAbove.id}).`,
            fixHint: `Move the camera track above all content tracks it should animate using track.move.`,
          });
        }
      }
    }

    // Rule 3: Safe-area clipping
    if (tpl !== 'camera' && tpl !== 'background') {
      const valX = num(clip.values.x) ?? 0;
      const valY = num(clip.values.y) ?? 0;
      const propX = clip.kind === 'motion' ? (num(resolveProp(project, clip, 'x')) ?? 0) : 0;
      const propY = clip.kind === 'motion' ? (num(resolveProp(project, clip, 'y')) ?? 0) : 0;
      const totalX = valX + propX;
      const totalY = valY + propY;
      if (Math.abs(totalX) > maxSafeX || Math.abs(totalY) > maxSafeY) {
        addIssue({
          severity: 'warning',
          category: 'safe-area',
          frame: clip.start,
          clipId: clip.id,
          message: `Clip is positioned at (${Math.round(totalX)}, ${Math.round(totalY)}) which exceeds the 45% safe-area offset (±${Math.round(maxSafeX)}, ±${Math.round(maxSafeY)}) on ${project.width}x${project.height}.`,
          fixHint: `Clamp x within [-${Math.round(project.width * 0.4)}, ${Math.round(project.width * 0.4)}] and y within [-${Math.round(project.height * 0.4)}, ${Math.round(project.height * 0.4)}].`,
        });
      }
    }
  }

  // Rule 4: Dead static stretches (> 120 frames with zero entrances, transitions, or keyframes)
  if (visualClips.length > 0) {
    const duration = Math.max(...visualClips.map(clipEnd), projectDuration(project));
    const events = new Set<number>([0, duration]);
    for (const clip of visualClips) {
      events.add(clip.start);
      events.add(clipEnd(clip));
      for (const keys of Object.values(clip.keys)) {
        for (const k of keys) {
          const timelineFrame = clip.start + (k.at - clip.in);
          if (timelineFrame >= clip.start && timelineFrame <= clipEnd(clip)) {
            events.add(timelineFrame);
          }
        }
      }
    }
    for (const t of Object.values(project.transitions)) {
      const left = project.clips[t.left];
      const right = project.clips[t.right];
      if (left && right) {
        events.add(right.start);
        events.add(clipEnd(left));
      }
    }
    const sorted = [...events].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i] as number;
      const to = sorted[i + 1] as number;
      const span = to - from;
      if (span > MAX_STATIC_FRAMES) {
        addIssue({
          severity: 'warning',
          category: 'pacing',
          frame: from,
          message: `Dead static stretch of ${span} frames (${(span / project.fps).toFixed(1)}s) from frame ${from} to ${to} with no clip entrances, transitions, or keyframes.`,
          fixHint: `Add a keyframe (e.g. subtle scale/camera push), transition, or cut every ${MAX_STATIC_FRAMES} frames (4s) or less.`,
        });
      }
    }
  }

  // Rule 6: Low-contrast text vs background pairs (WCAG < 4.5:1)
  for (const clip of visualClips) {
    if (clip.kind !== 'motion') continue;
    const tpl = clipTemplateId(clip);
    const builtin = clipBuiltinId(clip);
    const isText =
      (tpl !== undefined && TEXT_TEMPLATES.has(tpl)) ||
      tpl === 'uiPanel' ||
      (builtin !== undefined && TEXT_BUILTINS.has(builtin));
    if (!isText) continue;

    const fgColor =
      tpl === 'uiPanel'
        ? str(resolveProp(project, clip, 'textColor'))
        : str(resolveProp(project, clip, 'color'));
    if (!fgColor || !parseHexColor(fgColor)) continue;

    // If clip has its own opaque fill, check against that first.
    const ownBgColors = backgroundColorsOf(project, clip);
    if (ownBgColors.length > 0) {
      let worstRatio = Number.POSITIVE_INFINITY;
      let worstBg = ownBgColors[0] as string;
      for (const bg of ownBgColors) {
        const ratio = wcagContrastRatio(fgColor, bg);
        if (ratio !== undefined && ratio < worstRatio) {
          worstRatio = ratio;
          worstBg = bg;
        }
      }
      if (worstRatio < MIN_WCAG_CONTRAST) {
        addIssue({
          severity: worstRatio < 3 ? 'error' : 'warning',
          category: 'contrast',
          frame: clip.start,
          clipId: clip.id,
          message: `Low contrast (${worstRatio.toFixed(2)}:1) between text ${fgColor} and background ${worstBg} (WCAG AA requires >= 4.5:1).`,
          fixHint: `Choose a brighter text color or darker background (or vice versa) to reach at least 4.5:1 contrast.`,
        });
      }
      continue;
    }

    // Transparent text clip: check against the topmost overlapping background clip below it.
    const myIdx = trackIndex.get(clip.trackId) ?? 0;
    const underlays = visualClips
      .filter((other) => {
        if (other.id === clip.id) return false;
        const otherIdx = trackIndex.get(other.trackId) ?? 0;
        return otherIdx < myIdx && overlaps(clip, other) && backgroundColorsOf(project, other).length > 0;
      })
      .sort((a, b) => (trackIndex.get(b.trackId) ?? 0) - (trackIndex.get(a.trackId) ?? 0));

    const bgClip = underlays[0];
    if (!bgClip) continue;
    const bgColors = backgroundColorsOf(project, bgClip);
    let worstRatio = Number.POSITIVE_INFINITY;
    let worstBg = bgColors[0] as string;
    for (const bg of bgColors) {
      const ratio = wcagContrastRatio(fgColor, bg);
      if (ratio !== undefined && ratio < worstRatio) {
        worstRatio = ratio;
        worstBg = bg;
      }
    }
    if (worstRatio < MIN_WCAG_CONTRAST) {
      addIssue({
        severity: worstRatio < 3 ? 'error' : 'warning',
        category: 'contrast',
        frame: overlapStart(clip, bgClip),
        clipId: clip.id,
        message: `Low contrast (${worstRatio.toFixed(2)}:1) between text ${fgColor} and underlying clip ${bgClip.id} (${worstBg}); WCAG AA requires >= 4.5:1.`,
        fixHint: `Adjust the text color or underlying background color to achieve at least 4.5:1 contrast.`,
      });
    }
  }

  // Rule 7: Accidental 1-3 frame dark gaps between consecutive clips on video tracks (or tracks with background clips)
  for (const track of project.tracks) {
    if (track.hidden || track.kind === 'audio' || track.kind === 'caption') continue;
    const clipsOnTrack = visualClips
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    const checkTrack = track.kind === 'video' || clipsOnTrack.some((c) => clipTemplateId(c) === 'background');
    if (!checkTrack) continue;

    for (let i = 0; i < clipsOnTrack.length - 1; i++) {
      const curr = clipsOnTrack[i] as Clip;
      const next = clipsOnTrack[i + 1] as Clip;
      const gap = next.start - clipEnd(curr);
      if (gap >= 1 && gap <= 3) {
        addIssue({
          severity: 'warning',
          category: 'continuity',
          frame: clipEnd(curr),
          clipId: curr.id,
          message: `Accidental ${gap}-frame gap on track "${track.name}" between clip ${curr.id} (ends ${clipEnd(curr)}) and clip ${next.id} (starts ${next.start}).`,
          fixHint: `Close the gap with clips.concat or extend clip ${curr.id} length by ${gap} frame(s).`,
        });
      }
    }
  }

  let penalty = 0;
  for (const issue of issues) penalty += PENALTY[issue.severity];
  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const grade = gradeFor(score);

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const summary =
    issues.length === 0
      ? `Score ${score}/100 (${grade}): No visual, layout, contrast, or pacing issues detected.`
      : `Score ${score}/100 (${grade}): Found ${errorCount} error(s) and ${warningCount} warning(s) across ${issues.length} issue(s).`;

  return { score, grade, issues, summary };
}
