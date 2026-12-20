// Pure design system tokens and taste defaults for 1080p motion graphics.
// Pure data and deterministic math only — zero timers, zero Date, zero randomness.
import { PRESET_SIZE, type Preset } from './model';

/** Named typography roles ordered from largest display text to smallest metadata label. */
export type TypeTokenName = 'hero' | 'headline' | 'subhead' | 'title' | 'body' | 'ui' | 'caption' | 'micro';

/** Typography token. `fontSize` is in px, `lineHeight` is a unitless multiplier, `letterSpacing` is in em. */
export interface TypeToken {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly fontWeight: number;
  readonly maxCharsPerLine: number;
}

/** Curated type scales sized for bold legibility at 1080p (1920x1080 and 1080x1920). */
export const TYPE_SCALE: Readonly<Record<Preset, Readonly<Record<TypeTokenName, TypeToken>>>> = {
  '16:9': {
    hero: { fontSize: 120, lineHeight: 1.0, letterSpacing: -0.04, fontWeight: 800, maxCharsPerLine: 18 },
    headline: { fontSize: 96, lineHeight: 1.05, letterSpacing: -0.035, fontWeight: 700, maxCharsPerLine: 24 },
    subhead: { fontSize: 60, lineHeight: 1.15, letterSpacing: -0.02, fontWeight: 600, maxCharsPerLine: 36 },
    title: { fontSize: 48, lineHeight: 1.2, letterSpacing: -0.015, fontWeight: 600, maxCharsPerLine: 44 },
    body: { fontSize: 36, lineHeight: 1.38, letterSpacing: -0.005, fontWeight: 400, maxCharsPerLine: 56 },
    ui: { fontSize: 30, lineHeight: 1.25, letterSpacing: 0, fontWeight: 500, maxCharsPerLine: 48 },
    caption: { fontSize: 26, lineHeight: 1.35, letterSpacing: 0.01, fontWeight: 500, maxCharsPerLine: 60 },
    micro: { fontSize: 20, lineHeight: 1.3, letterSpacing: 0.04, fontWeight: 600, maxCharsPerLine: 40 },
  },
  '9:16': {
    hero: { fontSize: 108, lineHeight: 1.0, letterSpacing: -0.04, fontWeight: 800, maxCharsPerLine: 12 },
    headline: { fontSize: 84, lineHeight: 1.06, letterSpacing: -0.035, fontWeight: 700, maxCharsPerLine: 16 },
    subhead: { fontSize: 52, lineHeight: 1.16, letterSpacing: -0.02, fontWeight: 600, maxCharsPerLine: 24 },
    title: { fontSize: 42, lineHeight: 1.22, letterSpacing: -0.015, fontWeight: 600, maxCharsPerLine: 28 },
    body: { fontSize: 34, lineHeight: 1.4, letterSpacing: -0.005, fontWeight: 400, maxCharsPerLine: 34 },
    ui: { fontSize: 28, lineHeight: 1.25, letterSpacing: 0, fontWeight: 500, maxCharsPerLine: 30 },
    caption: { fontSize: 24, lineHeight: 1.35, letterSpacing: 0.01, fontWeight: 500, maxCharsPerLine: 36 },
    micro: { fontSize: 18, lineHeight: 1.3, letterSpacing: 0.04, fontWeight: 600, maxCharsPerLine: 26 },
  },
};

/** Axis-aligned rectangle in frame pixels, originating at the top-left corner (0, 0). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Standard broadcast and vertical social-video safe zones. */
export type SafeZone = 'actionSafe' | 'titleSafe' | 'socialUiSafe';

function centeredRect(preset: Preset, ratio: number): Rect {
  const { width, height } = PRESET_SIZE[preset];
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  return {
    x: Math.round((width - w) / 2),
    y: Math.round((height - h) / 2),
    width: w,
    height: h,
  };
}

/** Safe area rectangles for each canvas preset. */
export const SAFE_AREAS: Readonly<Record<Preset, Readonly<Record<SafeZone, Rect>>>> = {
  '16:9': {
    actionSafe: centeredRect('16:9', 0.9),
    titleSafe: centeredRect('16:9', 0.8),
    // Leaves room for embedded player scrubbers at the bottom and subtle top overlays.
    socialUiSafe: { x: 96, y: 80, width: 1728, height: 860 },
  },
  '9:16': {
    actionSafe: centeredRect('9:16', 0.9),
    titleSafe: centeredRect('9:16', 0.8),
    // Clears top status bar (~200px), right action rail (~160px), bottom captions (~424px), left gutter (~64px).
    socialUiSafe: { x: 64, y: 200, width: 856, height: 1296 },
  },
};

/** True when `rect` lies completely inside the chosen safe zone for `preset`. */
export function isWithinSafeArea(rect: Rect, preset: Preset, zone: SafeZone): boolean {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width < 0 ||
    rect.height < 0
  ) {
    return false;
  }
  const safe = SAFE_AREAS[preset][zone];
  return (
    rect.x >= safe.x &&
    rect.y >= safe.y &&
    rect.x + rect.width <= safe.x + safe.width &&
    rect.y + rect.height <= safe.y + safe.height
  );
}

/** 8px base spacing scale (px). */
export const SPACE = {
  0: 0,
  1: 8,
  2: 16,
  3: 24,
  4: 32,
  5: 40,
  6: 48,
  8: 64,
  10: 80,
  12: 96,
  16: 128,
  20: 160,
  24: 192,
} as const;

export type SpaceStep = keyof typeof SPACE;

/** Snaps a pixel coordinate or dimension to the nearest multiple of `grid` (default 8px). */
export function snapToGrid(value: number, grid = 8): number {
  if (!Number.isFinite(value)) return value;
  if (!Number.isFinite(grid) || grid <= 0) return value;
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

/** Corner radius tokens (px). */
export const RADIUS = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  card: 20,
  window: 22,
  pill: 9999,
} as const;

export type RadiusToken = keyof typeof RADIUS;

/** Layered elevation shadow CSS strings plus a dynamic color glow helper. */
export const SHADOWS = {
  none: 'none',
  subtle: '0 2px 8px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.08)',
  card: '0 12px 32px rgba(0, 0, 0, 0.18), 0 4px 10px rgba(0, 0, 0, 0.10)',
  window: '0 28px 72px rgba(0, 0, 0, 0.32), 0 8px 24px rgba(0, 0, 0, 0.18)',
  floating: '0 20px 56px rgba(0, 0, 0, 0.26), 0 6px 16px rgba(0, 0, 0, 0.14)',
  modal: '0 36px 96px rgba(0, 0, 0, 0.42), 0 12px 32px rgba(0, 0, 0, 0.22)',
  glow: (color: string): string => `0 0 28px ${color}66, 0 0 64px ${color}33`,
} as const;

export type ShadowLevel = Exclude<keyof typeof SHADOWS, 'glow'>;

/** Color palette structure shared across curated themes. */
export interface Palette {
  readonly id: PaletteId;
  readonly name: string;
  readonly bg: string;
  readonly bgAlt: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly text: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly accent2: string;
  readonly highlight: string;
  readonly danger: string;
  readonly success: string;
  readonly border: string;
}

export type PaletteId =
  | 'studioDark'
  | 'editorialCream'
  | 'midnightIndigo'
  | 'boldCoral'
  | 'cleanLight'
  | 'neonDusk'
  | 'forestMint'
  | 'amberPress';

/** Eight curated, brand-neutral color palettes verified for WCAG AA contrast. */
export const PALETTES: Readonly<Record<PaletteId, Palette>> = {
  studioDark: {
    id: 'studioDark',
    name: 'Studio Dark',
    bg: '#0E0F14',
    bgAlt: '#151722',
    surface: '#1C1F2B',
    surfaceElevated: '#262A3A',
    text: '#F5F7FC',
    textMuted: '#AEB6C9',
    accent: '#6E8CFF',
    accent2: '#46D9C7',
    highlight: '#FFD166',
    danger: '#FF6B7A',
    success: '#4ADE80',
    border: '#32374C',
  },
  editorialCream: {
    id: 'editorialCream',
    name: 'Editorial Cream',
    bg: '#F6F1E7',
    bgAlt: '#ECE4D5',
    surface: '#FCF9F2',
    surfaceElevated: '#FFFFFF',
    text: '#1D1B18',
    textMuted: '#57524A',
    accent: '#B5452B',
    accent2: '#235E5B',
    highlight: '#D99B26',
    danger: '#B42318',
    success: '#1E6B43',
    border: '#D6CCB9',
  },
  midnightIndigo: {
    id: 'midnightIndigo',
    name: 'Midnight Indigo',
    bg: '#0B1026',
    bgAlt: '#11183A',
    surface: '#17214A',
    surfaceElevated: '#202D63',
    text: '#F2F5FF',
    textMuted: '#A7B4DC',
    accent: '#7C93FF',
    accent2: '#38BDF8',
    highlight: '#FDE047',
    danger: '#FB7185',
    success: '#34D399',
    border: '#2D3C7A',
  },
  boldCoral: {
    id: 'boldCoral',
    name: 'Bold Coral',
    bg: '#1A1114',
    bgAlt: '#26171C',
    surface: '#311E24',
    surfaceElevated: '#3E272F',
    text: '#FFF6F4',
    textMuted: '#D6B6B8',
    accent: '#FF6F59',
    accent2: '#FFB86C',
    highlight: '#FFE066',
    danger: '#FF4D6D',
    success: '#5CE1A0',
    border: '#54353E',
  },
  cleanLight: {
    id: 'cleanLight',
    name: 'Clean Light',
    bg: '#F5F7FA',
    bgAlt: '#E9EEF5',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    text: '#121826',
    textMuted: '#4B5568',
    accent: '#2563EB',
    accent2: '#0F766E',
    highlight: '#D97706',
    danger: '#DC2626',
    success: '#15803D',
    border: '#CBD5E1',
  },
  neonDusk: {
    id: 'neonDusk',
    name: 'Neon Dusk',
    bg: '#120C1F',
    bgAlt: '#1B1130',
    surface: '#24173E',
    surfaceElevated: '#311F54',
    text: '#F8F2FF',
    textMuted: '#C5B0E0',
    accent: '#E879F9',
    accent2: '#22D3EE',
    highlight: '#FDE68A',
    danger: '#FB7185',
    success: '#4ADE80',
    border: '#463070',
  },
  forestMint: {
    id: 'forestMint',
    name: 'Forest Mint',
    bg: '#0D1916',
    bgAlt: '#132420',
    surface: '#1A302B',
    surfaceElevated: '#233F38',
    text: '#F0FAF6',
    textMuted: '#A2C4B9',
    accent: '#34D399',
    accent2: '#86EFAC',
    highlight: '#FACC15',
    danger: '#F87171',
    success: '#4ADE80',
    border: '#2E5249',
  },
  amberPress: {
    id: 'amberPress',
    name: 'Amber Press',
    bg: '#17120B',
    bgAlt: '#221B10',
    surface: '#2D2416',
    surfaceElevated: '#3A2E1D',
    text: '#FFF8EB',
    textMuted: '#CEBEA3',
    accent: '#F59E0B',
    accent2: '#FB923C',
    highlight: '#FEF08A',
    danger: '#F87171',
    success: '#4ADE80',
    border: '#52422B',
  },
};

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const raw = hex.trim();
  if (!raw.startsWith('#')) {
    throw new Error(`Expected hex color starting with "#", received "${hex}"`);
  }
  const body = raw.slice(1);
  if (body.length === 3) {
    const r = Number.parseInt(`${body[0]}${body[0]}`, 16);
    const g = Number.parseInt(`${body[1]}${body[1]}`, 16);
    const b = Number.parseInt(`${body[2]}${body[2]}`, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b };
  }
  if (body.length === 6 || body.length === 8) {
    const r = Number.parseInt(body.slice(0, 2), 16);
    const g = Number.parseInt(body.slice(2, 4), 16);
    const b = Number.parseInt(body.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b };
  }
  throw new Error(`Invalid hex color "${hex}"`);
}

function linearizeChannel(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance in [0, 1] for a `#rgb`, `#rrggbb`, or `#rrggbbaa` color. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexRgb(hex);
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

/** WCAG 2.1 contrast ratio between two hex colors, in [1, 21]. */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Returns true when foreground/background meet WCAG AA (4.5:1 normal, 3.0:1 large text). */
export function meetsWcagAA(fg: string, bg: string, largeText = false): boolean {
  return contrastRatio(fg, bg) >= (largeText ? 3.0 : 4.5);
}

/** Spring parameters matching the analytical damped harmonic oscillator in `@motion-studio/motion`. */
export interface SpringParameters {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: number;
}

/** Curated motion timing preset combining spring feel with frame-count defaults at 30 fps. */
export interface MotionPreset {
  readonly spring: SpringParameters;
  readonly settleFrames: number;
  readonly staggerFrames: number;
  readonly transitionFrames: number;
}

export type MotionPresetName = 'snappy' | 'smooth' | 'bouncy' | 'dramatic' | 'editorial' | 'micro';

/** Default motion rhythm presets for UI, typography, and scene transitions. */
export const MOTION_PRESETS: Readonly<Record<MotionPresetName, MotionPreset>> = {
  snappy: {
    spring: { stiffness: 320, damping: 26, mass: 0.9 },
    settleFrames: 14,
    staggerFrames: 3,
    transitionFrames: 12,
  },
  smooth: {
    spring: { stiffness: 160, damping: 24, mass: 1 },
    settleFrames: 24,
    staggerFrames: 4,
    transitionFrames: 18,
  },
  bouncy: {
    spring: { stiffness: 260, damping: 14, mass: 1 },
    settleFrames: 30,
    staggerFrames: 4,
    transitionFrames: 16,
  },
  dramatic: {
    spring: { stiffness: 120, damping: 22, mass: 1.4 },
    settleFrames: 36,
    staggerFrames: 6,
    transitionFrames: 24,
  },
  editorial: {
    spring: { stiffness: 140, damping: 26, mass: 1.1 },
    settleFrames: 32,
    staggerFrames: 5,
    transitionFrames: 22,
  },
  micro: {
    spring: { stiffness: 460, damping: 32, mass: 0.7 },
    settleFrames: 10,
    staggerFrames: 2,
    transitionFrames: 8,
  },
};

/** Recommended starting pixel dimensions and scale for common motion elements. */
export interface RecommendedSizes {
  readonly headline: number;
  readonly secondary: number;
  readonly panelWidth: number;
  readonly panelScale: number;
  readonly avatarSize: number;
  readonly posterHeight: number;
  readonly pointerSize: number;
  readonly iconSize: number;
}

/** Returns bold, legible default sizes tuned for the given canvas preset. */
export function recommendedSizes(preset: Preset): RecommendedSizes {
  if (preset === '9:16') {
    return {
      headline: TYPE_SCALE['9:16'].headline.fontSize,
      secondary: TYPE_SCALE['9:16'].title.fontSize,
      panelWidth: 920,
      panelScale: 0.85,
      avatarSize: 88,
      posterHeight: 560,
      pointerSize: 44,
      iconSize: 36,
    };
  }
  return {
    headline: TYPE_SCALE['16:9'].headline.fontSize,
    secondary: TYPE_SCALE['16:9'].title.fontSize,
    panelWidth: 1120,
    panelScale: 1,
    avatarSize: 96,
    posterHeight: 640,
    pointerSize: 48,
    iconSize: 40,
  };
}
