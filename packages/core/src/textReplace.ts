// Pure timeline clip search and bulk find-and-replace command builder.
// Emits only validated `caption.text` and `clip.props` commands (rule R1).
import { componentName, fieldsFor } from './catalog';
import { type Command, CommandSchema } from './commands';
import type { Props } from './fields';
import type { Clip, Project, Track, TrackKind } from './model';

const CAPTION_MAX_LENGTH = 500;
const PRIMARY_TEXT_KEYS = ['text', 'headline', 'title', 'name', 'quote', 'label', 'subtitle', 'body'];
const WORD_CHAR_BEFORE = '(?<![A-Za-z0-9_])';
const WORD_CHAR_AFTER = '(?![A-Za-z0-9_])';

export type ClipSearchOptions = {
  trackKind?: TrackKind;
  templateId?: string;
};

export type ClipSearchMatch = {
  clipId: string;
  trackId: string;
  start: number;
  length: number;
  label: string;
  matchedField: string;
  snippet: string;
};

export type FindReplaceOptions = {
  find: string;
  replace: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  clipIds?: readonly string[];
};

export type FindReplaceCommand = Extract<Command, { op: 'caption.text' | 'clip.props' }>;

export type FindReplaceResult = {
  commands: FindReplaceCommand[];
  matchCount: number;
  clipCount: number;
  skippedLocked: number;
  truncatedCount: number;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex(find: string, caseSensitive: boolean, wholeWord: boolean): RegExp {
  const escaped = escapeRegExp(find);
  const pattern = wholeWord ? `${WORD_CHAR_BEFORE}${escaped}${WORD_CHAR_AFTER}` : escaped;
  return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
}

function truncateText(text: string, max = 64): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function makeSnippet(text: string, matchIndex: number, matchLength: number, radius = 28): string {
  const clean = text.replace(/\s+/g, ' ');
  if (matchLength <= 0 || clean.length <= radius * 2 + matchLength) {
    return truncateText(clean, 80);
  }
  const start = Math.max(0, matchIndex - radius);
  const end = Math.min(clean.length, matchIndex + matchLength + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function clipLabel(project: Pick<Project, 'assets' | 'components'>, clip: Clip): string {
  if (clip.kind === 'caption') {
    const trimmed = clip.text.trim();
    return trimmed ? truncateText(trimmed, 60) : 'Empty caption';
  }
  if (clip.kind !== 'motion') {
    return project.assets[clip.assetId]?.name ?? clip.assetId;
  }
  const name = componentName(project, clip.component) ?? clip.component.id;
  for (const key of PRIMARY_TEXT_KEYS) {
    const val = clip.props[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return `${name} — ${truncateText(val, 40)}`;
    }
  }
  return name;
}

function primarySnippet(
  project: Pick<Project, 'assets' | 'components'>,
  clip: Clip,
): {
  matchedField: string;
  snippet: string;
} {
  if (clip.kind === 'caption') {
    return { matchedField: 'text', snippet: truncateText(clip.text, 80) || 'Empty caption' };
  }
  if (clip.kind !== 'motion') {
    return { matchedField: 'asset', snippet: project.assets[clip.assetId]?.name ?? clip.assetId };
  }
  for (const key of PRIMARY_TEXT_KEYS) {
    const val = clip.props[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return { matchedField: key, snippet: truncateText(val, 80) };
    }
  }
  return { matchedField: 'component', snippet: componentName(project, clip.component) ?? clip.component.id };
}

function findFirstMatchInClip(
  project: Pick<Project, 'assets' | 'components'>,
  clip: Clip,
  needle: string,
): { matchedField: string; snippet: string } | undefined {
  if (clip.kind === 'caption') {
    const idx = clip.text.toLowerCase().indexOf(needle);
    if (idx >= 0) return { matchedField: 'text', snippet: makeSnippet(clip.text, idx, needle.length) };
    return undefined;
  }
  if (clip.kind === 'motion') {
    const fields = fieldsFor(project, clip.component);
    for (const [key, value] of Object.entries(clip.props)) {
      if (typeof value !== 'string') continue;
      const fieldType = fields?.[key]?.type;
      if (fieldType === 'image' || fieldType === 'color') continue;
      const idx = value.toLowerCase().indexOf(needle);
      if (idx >= 0) return { matchedField: key, snippet: makeSnippet(value, idx, needle.length) };
    }
    const name = componentName(project, clip.component);
    if (name) {
      const idx = name.toLowerCase().indexOf(needle);
      if (idx >= 0) return { matchedField: 'component', snippet: makeSnippet(name, idx, needle.length) };
    }
    const idIdx = clip.component.id.toLowerCase().indexOf(needle);
    if (idIdx >= 0) {
      return { matchedField: 'component', snippet: makeSnippet(clip.component.id, idIdx, needle.length) };
    }
    return undefined;
  }
  const assetName = project.assets[clip.assetId]?.name ?? clip.assetId;
  const idx = assetName.toLowerCase().indexOf(needle);
  if (idx >= 0) return { matchedField: 'asset', snippet: makeSnippet(assetName, idx, needle.length) };
  return undefined;
}

/**
 * Search clips in a project across caption text, motion string props, component names, and asset names.
 * Returns matches sorted by timeline `start` frame (then clip id).
 */
export function searchProjectClips(
  project: Pick<Project, 'assets' | 'components' | 'tracks' | 'clips'>,
  query: string,
  opts?: ClipSearchOptions,
): ClipSearchMatch[] {
  const trackMap = new Map<string, Track>(project.tracks.map((t) => [t.id, t]));
  const needle = query.trim().toLowerCase();
  const matches: ClipSearchMatch[] = [];

  for (const clip of Object.values(project.clips)) {
    const track = trackMap.get(clip.trackId);
    if (opts?.trackKind && track?.kind !== opts.trackKind) continue;
    if (opts?.templateId) {
      if (clip.kind !== 'motion' || clip.component.id !== opts.templateId) continue;
    }

    const hit = needle ? findFirstMatchInClip(project, clip, needle) : primarySnippet(project, clip);
    if (!hit) continue;

    matches.push({
      clipId: clip.id,
      trackId: clip.trackId,
      start: clip.start,
      length: clip.length,
      label: clipLabel(project, clip),
      matchedField: hit.matchedField,
      snippet: hit.snippet,
    });
  }

  return matches.sort((a, b) => a.start - b.start || a.clipId.localeCompare(b.clipId));
}

function replaceText(
  value: string,
  regex: RegExp,
  replace: string,
  maxLength: number,
): { next: string; count: number; truncated: boolean } {
  let count = 0;
  const replaced = value.replace(regex, () => {
    count++;
    return replace;
  });
  if (count === 0) return { next: value, count: 0, truncated: false };
  const truncated = replaced.length > maxLength;
  const next = truncated ? replaced.slice(0, maxLength) : replaced;
  return { next, count, truncated };
}

/**
 * Build validated `caption.text` and `clip.props` commands for bulk find-and-replace across unlocked
 * caption clips and motion clip text fields. Respects each field's `maxLength` and skips locked tracks.
 */
export function buildFindReplaceTextCommands(
  project: Pick<Project, 'components' | 'tracks' | 'clips'>,
  options: FindReplaceOptions,
): FindReplaceResult {
  const { find, replace, caseSensitive = false, wholeWord = false, clipIds } = options;
  if (find.length === 0) {
    return { commands: [], matchCount: 0, clipCount: 0, skippedLocked: 0, truncatedCount: 0 };
  }

  const allowedIds = clipIds ? new Set(clipIds) : undefined;
  const trackMap = new Map<string, Track>(project.tracks.map((t) => [t.id, t]));
  const regex = buildSearchRegex(find, caseSensitive, wholeWord);
  const commands: FindReplaceCommand[] = [];
  let matchCount = 0;
  let clipCount = 0;
  let skippedLocked = 0;
  let truncatedCount = 0;

  const sortedClips = Object.values(project.clips).sort(
    (a, b) => a.start - b.start || a.id.localeCompare(b.id),
  );

  for (const clip of sortedClips) {
    if (allowedIds && !allowedIds.has(clip.id)) continue;
    if (clip.kind !== 'caption' && clip.kind !== 'motion') continue;
    const isLocked = trackMap.get(clip.trackId)?.locked === true;

    if (clip.kind === 'caption') {
      const result = replaceText(clip.text, regex, replace, CAPTION_MAX_LENGTH);
      if (result.count === 0 || result.next === clip.text) continue;
      if (isLocked) {
        skippedLocked++;
        continue;
      }
      const command: FindReplaceCommand = { op: 'caption.text', id: clip.id, text: result.next };
      if (!CommandSchema.safeParse(command).success) continue;
      commands.push(command);
      matchCount += result.count;
      clipCount++;
      if (result.truncated) truncatedCount++;
      continue;
    }

    const fields = fieldsFor(project, clip.component);
    if (!fields) continue;

    const patch: Props = {};
    let clipMatches = 0;
    let clipTruncated = 0;
    let hasLockedMatch = false;

    for (const [key, field] of Object.entries(fields)) {
      if (field.type !== 'text') continue;
      const current = clip.props[key];
      if (typeof current !== 'string') continue;
      const result = replaceText(current, regex, replace, field.maxLength);
      if (result.count === 0 || result.next === current) continue;
      if (isLocked) {
        hasLockedMatch = true;
        break;
      }
      patch[key] = result.next;
      clipMatches += result.count;
      if (result.truncated) clipTruncated++;
    }

    if (hasLockedMatch) {
      skippedLocked++;
      continue;
    }
    if (Object.keys(patch).length === 0) continue;

    const command: FindReplaceCommand = { op: 'clip.props', id: clip.id, patch };
    if (!CommandSchema.safeParse(command).success) continue;
    commands.push(command);
    matchCount += clipMatches;
    clipCount++;
    truncatedCount += clipTruncated;
  }

  return { commands, matchCount, clipCount, skippedLocked, truncatedCount };
}
