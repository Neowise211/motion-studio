// Ready-to-spread CSSProperties helpers built on `@motion-studio/core` design system tokens.
import {
  type Palette,
  type Preset,
  RADIUS,
  SAFE_AREAS,
  type SafeZone,
  SHADOWS,
  type ShadowLevel,
  type TypeToken,
} from '@motion-studio/core';
import type { CSSProperties } from 'react';

/** Converts a typography token into React `CSSProperties` with optional overrides. */
export function typeStyle(token: TypeToken, overrides?: CSSProperties): CSSProperties {
  return {
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    letterSpacing: `${token.letterSpacing}em`,
    fontWeight: token.fontWeight,
    maxWidth: `${token.maxCharsPerLine}ch`,
    ...overrides,
  };
}

const ELEVATION_RADIUS: Record<ShadowLevel, number> = {
  none: RADIUS.none,
  subtle: RADIUS.md,
  card: RADIUS.card,
  window: RADIUS.window,
  floating: RADIUS.xl,
  modal: RADIUS.xl,
};

/** Converts a palette and elevation level into elevated surface `CSSProperties`. */
export function surfaceStyle(palette: Palette, elevation: ShadowLevel = 'card'): CSSProperties {
  const elevated = elevation === 'window' || elevation === 'floating' || elevation === 'modal';
  return {
    backgroundColor: elevated ? palette.surfaceElevated : palette.surface,
    color: palette.text,
    border: `1px solid ${palette.border}`,
    borderRadius: ELEVATION_RADIUS[elevation],
    boxShadow: SHADOWS[elevation],
  };
}

/** Returns a linear gradient `CSSProperties` object blending the palette's primary and secondary accents. */
export function accentGradient(palette: Palette, angle = 135): CSSProperties {
  return {
    backgroundImage: `linear-gradient(${angle}deg, ${palette.accent}, ${palette.accent2})`,
  };
}

/** Returns absolute-positioned box `CSSProperties` matching a preset safe-area rectangle. */
export function safeAreaRect(preset: Preset, zone: SafeZone): CSSProperties {
  const rect = SAFE_AREAS[preset][zone];
  return {
    position: 'absolute',
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  };
}
