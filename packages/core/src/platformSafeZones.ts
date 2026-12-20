export type PlatformSafeZoneProfile =
  'none' | 'verticalShort' | 'verticalStory' | 'landscapePlayer' | 'broadcastTitle';

export type NormalizedRect = {
  /** Left edge normalized to [0, 1]. */
  x: number;
  /** Top edge normalized to [0, 1]. */
  y: number;
  /** Width normalized to [0, 1]. */
  w: number;
  /** Height normalized to [0, 1]. */
  h: number;
};

export type ObstructionRect = NormalizedRect & {
  id: string;
  label: string;
};

export type PixelRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PlatformSafeZoneSpec = {
  profile: PlatformSafeZoneProfile;
  label: string;
  shortLabel: string;
  aspectHint: 'any' | '9:16' | '16:9';
  obstructions: readonly ObstructionRect[];
  safeContent: NormalizedRect;
  actionSafe?: NormalizedRect;
};

export const PLATFORM_SAFE_ZONE_PROFILES: readonly PlatformSafeZoneProfile[] = [
  'none',
  'verticalShort',
  'verticalStory',
  'landscapePlayer',
  'broadcastTitle',
];

export const PLATFORM_SAFE_ZONES: Readonly<Record<PlatformSafeZoneProfile, PlatformSafeZoneSpec>> = {
  none: {
    profile: 'none',
    label: 'Off',
    shortLabel: 'Off',
    aspectHint: 'any',
    obstructions: [],
    safeContent: { x: 0, y: 0, w: 1, h: 1 },
  },
  verticalShort: {
    profile: 'verticalShort',
    label: 'Vertical Short (9:16)',
    shortLabel: '9:16 Short',
    aspectHint: '9:16',
    obstructions: [
      { id: 'top-nav', label: 'Status / Nav', x: 0, y: 0, w: 1, h: 0.12 },
      { id: 'right-rail', label: 'UI Rail', x: 0.84, y: 0.36, w: 0.16, h: 0.42 },
      { id: 'bottom-captions', label: 'Captions / Audio', x: 0, y: 0.78, w: 1, h: 0.22 },
    ],
    safeContent: { x: 0, y: 0.12, w: 0.84, h: 0.66 },
  },
  verticalStory: {
    profile: 'verticalStory',
    label: 'Vertical Story (9:16)',
    shortLabel: '9:16 Story',
    aspectHint: '9:16',
    obstructions: [
      { id: 'top-progress', label: 'Progress / Profile', x: 0, y: 0, w: 1, h: 0.14 },
      { id: 'bottom-reply', label: 'Reply / CTA', x: 0, y: 0.84, w: 1, h: 0.16 },
    ],
    safeContent: { x: 0, y: 0.14, w: 1, h: 0.7 },
  },
  landscapePlayer: {
    profile: 'landscapePlayer',
    label: 'Landscape Player (16:9)',
    shortLabel: '16:9 Player',
    aspectHint: '16:9',
    obstructions: [
      { id: 'top-right-info', label: 'Info Pill', x: 0.78, y: 0.04, w: 0.18, h: 0.1 },
      { id: 'bottom-right-watermark', label: 'Watermark', x: 0.86, y: 0.74, w: 0.11, h: 0.12 },
      { id: 'bottom-player-bar', label: 'Player Bar', x: 0, y: 0.88, w: 1, h: 0.12 },
    ],
    safeContent: { x: 0.04, y: 0.14, w: 0.82, h: 0.74 },
  },
  broadcastTitle: {
    profile: 'broadcastTitle',
    label: 'Broadcast Action / Title',
    shortLabel: 'Broadcast',
    aspectHint: 'any',
    obstructions: [
      { id: 'title-margin-top', label: 'Title Margin', x: 0, y: 0, w: 1, h: 0.1 },
      { id: 'title-margin-bottom', label: 'Title Margin', x: 0, y: 0.9, w: 1, h: 0.1 },
      { id: 'title-margin-left', label: '', x: 0, y: 0.1, w: 0.1, h: 0.8 },
      { id: 'title-margin-right', label: '', x: 0.9, y: 0.1, w: 0.1, h: 0.8 },
    ],
    actionSafe: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 },
    safeContent: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  },
};

function sanitizeSize(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function toPixelRect(rect: NormalizedRect, width: number, height: number): PixelRect {
  const w = sanitizeSize(width);
  const h = sanitizeSize(height);
  if (w === 0 || h === 0) return { x: 0, y: 0, width: 0, height: 0 };
  return {
    x: rect.x * w,
    y: rect.y * h,
    width: rect.w * w,
    height: rect.h * h,
  };
}

/** Returns the primary unobstructed safe-content rectangle in composition pixels. */
export function platformSafeContentRect(
  profile: PlatformSafeZoneProfile,
  width: number,
  height: number,
): PixelRect {
  return toPixelRect(PLATFORM_SAFE_ZONES[profile].safeContent, width, height);
}

/** Returns the broadcast action-safe rectangle in pixels, when defined for the profile. */
export function platformActionSafeRect(
  profile: PlatformSafeZoneProfile,
  width: number,
  height: number,
): PixelRect | undefined {
  const action = PLATFORM_SAFE_ZONES[profile].actionSafe;
  return action ? toPixelRect(action, width, height) : undefined;
}

/** Returns all obstructed UI region rectangles in composition pixels. */
export function platformObstructionRects(
  profile: PlatformSafeZoneProfile,
  width: number,
  height: number,
): Array<PixelRect & { id: string; label: string }> {
  return PLATFORM_SAFE_ZONES[profile].obstructions.map((rect) => ({
    id: rect.id,
    label: rect.label,
    ...toPixelRect(rect, width, height),
  }));
}

const BOUNDARY_EPS = 1e-9;

function inSpan(value: number, start: number, size: number): boolean {
  const end = start + size;
  if (value < start - BOUNDARY_EPS) return false;
  return end >= 1 - BOUNDARY_EPS ? value <= end + BOUNDARY_EPS : value < end - BOUNDARY_EPS;
}

/** Returns the obstructing UI region containing `(x, y)` in composition pixels, or `undefined` if clear. */
export function checkPointInObstruction(
  profile: PlatformSafeZoneProfile,
  x: number,
  y: number,
  width: number,
  height: number,
): ObstructionRect | undefined {
  const w = sanitizeSize(width);
  const h = sanitizeSize(height);
  if (w === 0 || h === 0 || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  const nx = x / w;
  const ny = y / h;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return undefined;
  for (const rect of PLATFORM_SAFE_ZONES[profile].obstructions) {
    if (inSpan(nx, rect.x, rect.w) && inSpan(ny, rect.y, rect.h)) {
      return rect;
    }
  }
  return undefined;
}
