import {
  type Command,
  type Fields,
  fieldsFor,
  type MotionClip,
  materializeProps,
  type Preset,
  type Project,
  type Props,
  schemaFor,
} from '@motion-studio/core';

export type BrandColorRole = 'background' | 'surface' | 'text' | 'accent' | 'highlight';

export type BrandColors = Record<BrandColorRole, string>;

export type BrandPalette = {
  id: string;
  name: string;
  colors: BrandColors;
};

export type TypeRole = 'hero' | 'headline' | 'subhead' | 'body' | 'caption';

export type TypeScalePreset = {
  role: TypeRole;
  label: string;
  size16x9: number;
  size9x16: number;
  fontWeight: '400' | '500' | '600' | '700';
  letterSpacing: number;
  description: string;
  sampleText: string;
};

export type WcagGrade = 'AAA' | 'AA' | 'AA Large' | 'Fail';

export const BRAND_COLOR_FIELDS: { role: BrandColorRole; label: string }[] = [
  { role: 'background', label: 'Background' },
  { role: 'surface', label: 'Surface' },
  { role: 'text', label: 'Primary Text' },
  { role: 'accent', label: 'Accent' },
  { role: 'highlight', label: 'Highlight' },
];

export const STARTER_PALETTES: BrandPalette[] = [
  {
    id: 'studio-slate',
    name: 'Studio Slate',
    colors: {
      background: '#101114',
      surface: '#1c1e26',
      text: '#f2f3f7',
      accent: '#8fa4ff',
      highlight: '#ffd166',
    },
  },
  {
    id: 'paper-light',
    name: 'Paper Light',
    colors: {
      background: '#f7f6f2',
      surface: '#ffffff',
      text: '#18181b',
      accent: '#1d4ed8',
      highlight: '#b45309',
    },
  },
  {
    id: 'forest-dusk',
    name: 'Forest Dusk',
    colors: {
      background: '#0c1714',
      surface: '#142621',
      text: '#eef7f3',
      accent: '#5eead4',
      highlight: '#fbbf24',
    },
  },
  {
    id: 'warm-editorial',
    name: 'Warm Editorial',
    colors: {
      background: '#1a1412',
      surface: '#2a201c',
      text: '#faf3ee',
      accent: '#fb923c',
      highlight: '#facc15',
    },
  },
];

export const DEFAULT_BRAND_COLORS: BrandColors = STARTER_PALETTES[0]?.colors ?? {
  background: '#101114',
  surface: '#1c1e26',
  text: '#f2f3f7',
  accent: '#8fa4ff',
  highlight: '#ffd166',
};

export const TYPE_SCALE: TypeScalePreset[] = [
  {
    role: 'hero',
    label: 'Hero',
    size16x9: 108,
    size9x16: 88,
    fontWeight: '700',
    letterSpacing: -2.4,
    description: 'Opening hooks and single-line statements.',
    sampleText: 'Bold intro',
  },
  {
    role: 'headline',
    label: 'Headline',
    size16x9: 84,
    size9x16: 72,
    fontWeight: '700',
    letterSpacing: -1.6,
    description: 'Primary chapter titles and key claims.',
    sampleText: 'Key headline',
  },
  {
    role: 'subhead',
    label: 'Subhead',
    size16x9: 56,
    size9x16: 48,
    fontWeight: '600',
    letterSpacing: -0.6,
    description: 'Supporting lines and lower-third context.',
    sampleText: 'Supporting line',
  },
  {
    role: 'body',
    label: 'UI Body',
    size16x9: 34,
    size9x16: 30,
    fontWeight: '500',
    letterSpacing: 0,
    description: 'Panel rows, list items, and callouts.',
    sampleText: 'Readable interface copy',
  },
  {
    role: 'caption',
    label: 'Caption',
    size16x9: 26,
    size9x16: 24,
    fontWeight: '400',
    letterSpacing: 0.4,
    description: 'Subtitles, footnotes, and source labels.',
    sampleText: 'Crisp subtitle detail',
  },
];

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#[0-9a-fA-F]{3}$/;

export function isValidHex(hex: string): boolean {
  return HEX6_RE.test(hex.trim());
}

/** Normalize `#rgb` or `#rrggbb` to lowercase `#rrggbb`, or return null when invalid. */
export function normalizeHex(hex: string): string | null {
  const value = hex.trim();
  if (HEX6_RE.test(value)) return value.toLowerCase();
  if (HEX3_RE.test(value)) {
    const r = value[1] ?? '0';
    const g = value[2] ?? '0';
    const b = value[3] ?? '0';
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

function linearChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb: [number, number, number]): number {
  return 0.2126 * linearChannel(rgb[0]) + 0.7152 * linearChannel(rgb[1]) + 0.0722 * linearChannel(rgb[2]);
}

/** Compute WCAG 2.1 contrast ratio between two hex colors (`1.0` to `21.0`). Returns `1` if invalid. */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const fg = parseHexRgb(fgHex);
  const bg = parseHexRgb(bgHex);
  if (!fg || !bg) return 1;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Map a WCAG contrast ratio to its compliance badge. */
export function wcagBadge(ratio: number): WcagGrade {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA Large';
  return 'Fail';
}

export function formatContrastRatio(ratio: number): string {
  return `${ratio.toFixed(ratio >= 10 ? 1 : 2)}:1`;
}

export function typeSizeForPreset(scale: TypeScalePreset, preset: Preset): number {
  return preset === '9:16' ? scale.size9x16 : scale.size16x9;
}

function clampAndStep(value: number, min: number, max: number, step?: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  if (!step || step <= 0) return clamped;
  const snapped = Math.round((clamped - min) / step) * step + min;
  const precision = step < 1 ? Math.max(0, String(step).split('.')[1]?.length ?? 2) : 0;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(precision))));
}

function isTrackLocked(project: Project, clip: MotionClip): boolean {
  return Boolean(project.tracks.find((track) => track.id === clip.trackId)?.locked);
}

function patchMatchesSchema(fields: Fields, clip: MotionClip, patch: Props): boolean {
  const candidate = materializeProps(fields, { ...clip.props, ...patch });
  return schemaFor(fields).safeParse(candidate).success;
}

function filterChangedProps(fields: Fields, clip: MotionClip, patch: Props): Props {
  const changed: Props = {};
  for (const [key, nextValue] of Object.entries(patch)) {
    const current = clip.props[key] ?? fields[key]?.default;
    const same =
      typeof current === 'string' && typeof nextValue === 'string'
        ? current.toLowerCase() === nextValue.toLowerCase()
        : current === nextValue;
    if (!same) changed[key] = nextValue;
  }
  return changed;
}

/**
 * Build validated `clip.props` commands that apply a typography scale role to matching unlocked text clips.
 * Updates `fontSize`, plus `fontWeight` and `letterSpacing` when supported by the clip's field schema.
 */
export function buildApplyTypeScaleCommands(project: Project, clipIds: string[], role: TypeRole): Command[] {
  const scale = TYPE_SCALE.find((item) => item.role === role);
  if (!scale) return [];
  const targetSize = typeSizeForPreset(scale, project.preset);
  const targetWeight = Number(scale.fontWeight);
  const seen = new Set<string>();
  const commands: Command[] = [];

  for (const id of clipIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const clip = project.clips[id];
    if (clip?.kind !== 'motion' || isTrackLocked(project, clip)) continue;
    const fields = fieldsFor(project, clip.component);
    const sizeField = fields?.fontSize;
    if (!fields || sizeField?.type !== 'number') continue;

    const candidate: Props = {
      fontSize: clampAndStep(targetSize, sizeField.min, sizeField.max, sizeField.step),
    };

    const weightField = fields.fontWeight;
    if (weightField?.type === 'enum' && weightField.values.includes(scale.fontWeight)) {
      candidate.fontWeight = scale.fontWeight;
    } else if (weightField?.type === 'number') {
      candidate.fontWeight = clampAndStep(targetWeight, weightField.min, weightField.max, weightField.step);
    }

    const spacingField = fields.letterSpacing;
    if (spacingField?.type === 'number') {
      candidate.letterSpacing = clampAndStep(
        scale.letterSpacing,
        spacingField.min,
        spacingField.max,
        spacingField.step,
      );
    }

    const patch = filterChangedProps(fields, clip, candidate);
    if (Object.keys(patch).length > 0 && patchMatchesSchema(fields, clip, patch)) {
      commands.push({ op: 'clip.props', id: clip.id, patch });
    }
  }
  return commands;
}

const COMPONENT_COLOR_MAPS: Record<string, Partial<Record<string, BrandColorRole>>> = {
  // Builtins
  title: { color: 'text', background: 'background' },
  lowerThird: { color: 'text', accent: 'accent' },
  counter: { color: 'text', background: 'background' },
  quote: { color: 'text', background: 'background' },
  endCard: { accent: 'accent', background: 'background' },
  // Templates
  typeText: {
    color: 'text',
    background: 'background',
    cursorColor: 'accent',
    highlightColor: 'highlight',
    highlightColor2: 'accent',
    annotateColor: 'accent',
    fxColor: 'highlight',
    gradientFrom: 'accent',
    gradientTo: 'highlight',
  },
  background: { color: 'background', color2: 'surface' },
  uiPanel: {
    background: 'surface',
    textColor: 'text',
    accentColor: 'accent',
    titleBarColor: 'background',
  },
  pill: { background: 'surface', color: 'text', dotColorOn: 'accent' },
  checkbox: {
    color: 'text',
    boxColor: 'accent',
    tickColor: 'background',
    highlightColor: 'highlight',
  },
  imageCard: { background: 'surface', labelColor: 'text' },
  appWindow: {
    titleColor: 'text',
    barColor: 'surface',
    bodyFrom: 'background',
    bodyTo: 'surface',
    buttonColor: 'accent',
  },
  avatar: {
    color: 'accent',
    initialsColor: 'background',
    nameColor: 'text',
    nameBackground: 'surface',
    speakingColor: 'highlight',
  },
  avatarStack: { initialsColor: 'background', badgeColor: 'accent' },
  icon: { color: 'text', backgroundColor: 'surface' },
  shape: { fill: 'accent', color2: 'highlight', strokeColor: 'text' },
  speakingIndicator: { colorFrom: 'accent', colorTo: 'highlight' },
  waveform: { colorFrom: 'accent', colorTo: 'highlight' },
  posterArt: {
    paper: 'background',
    titleColor: 'text',
    colorA: 'accent',
    colorB: 'highlight',
    colorC: 'surface',
  },
  halftone: { paperColor: 'background', inkColor: 'text' },
  pointer: { color: 'text', outline: 'background', rippleColor: 'accent' },
  scribble: { color: 'highlight' },
  cropMarks: { color: 'accent' },
};

const GENERIC_COLOR_MAP: Record<string, BrandColorRole> = {
  background: 'background',
  backgroundColor: 'surface',
  surface: 'surface',
  color: 'text',
  textColor: 'text',
  titleColor: 'text',
  labelColor: 'text',
  accent: 'accent',
  accentColor: 'accent',
  highlight: 'highlight',
  highlightColor: 'highlight',
};

function normalizeBrandColors(colors: BrandColors): BrandColors | null {
  const background = normalizeHex(colors.background);
  const surface = normalizeHex(colors.surface);
  const text = normalizeHex(colors.text);
  const accent = normalizeHex(colors.accent);
  const highlight = normalizeHex(colors.highlight);
  if (!background || !surface || !text || !accent || !highlight) return null;
  return { background, surface, text, accent, highlight };
}

/**
 * Inspect all unlocked motion clips in `project` and emit validated `clip.props` commands
 * only for existing color fields on each clip's template/component schema.
 */
export function buildApplyBrandColorsCommands(project: Project, colors: BrandColors): Command[] {
  const normalized = normalizeBrandColors(colors);
  if (!normalized) return [];
  const commands: Command[] = [];

  for (const clip of Object.values(project.clips)) {
    if (clip.kind !== 'motion' || isTrackLocked(project, clip)) continue;
    const fields = fieldsFor(project, clip.component);
    if (!fields) continue;

    const componentMap =
      clip.component.type === 'generated' ? undefined : COMPONENT_COLOR_MAPS[clip.component.id];
    const colorMap = componentMap ?? GENERIC_COLOR_MAP;

    const candidate: Props = {};
    for (const [fieldName, field] of Object.entries(fields)) {
      if (field.type !== 'color') continue;
      const role = colorMap[fieldName];
      if (!role) continue;
      candidate[fieldName] = normalized[role];
    }

    const patch = filterChangedProps(fields, clip, candidate);
    if (Object.keys(patch).length > 0 && patchMatchesSchema(fields, clip, patch)) {
      commands.push({ op: 'clip.props', id: clip.id, patch });
    }
  }

  return commands;
}

/** True when at least one selected unlocked clip accepts typography scale properties. */
export function hasTypographyTarget(project: Project, clipIds: string[]): boolean {
  return clipIds.some((id) => {
    const clip = project.clips[id];
    if (clip?.kind !== 'motion' || isTrackLocked(project, clip)) return false;
    return fieldsFor(project, clip.component)?.fontSize?.type === 'number';
  });
}
