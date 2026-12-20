// Pure deterministic math for the colorGrade adjustment overlay template.
// No React, no clocks, no timers, no randomness: output depends solely on numeric inputs and frame.

export const COLOR_GRADE_LOOKS = [
  'neutral',
  'tealOrange',
  'editorialWarm',
  'noirContrast',
  'pastelCream',
  'cyberNeon',
  'mutedFilm',
  'vintageFade',
] as const;

export type ColorGradeLook = (typeof COLOR_GRADE_LOOKS)[number];

export const LETTERBOX_RATIOS = ['none', '1.85', '2.35', '2.39'] as const;
export type LetterboxRatio = (typeof LETTERBOX_RATIOS)[number];

export type OverlayBlendMode = 'soft-light' | 'overlay' | 'screen' | 'multiply';

export type ColorGradePreset = {
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  hueRotate: number;
  overlayTop: string;
  overlayBottom: string;
  overlayOpacity: number;
  overlayBlendMode: OverlayBlendMode;
  vignetteColor: string;
  vignetteScale: number;
};

export const COLOR_GRADE_PRESETS: Readonly<Record<ColorGradeLook, ColorGradePreset>> = Object.freeze({
  neutral: {
    brightness: 1,
    contrast: 1,
    saturate: 1,
    sepia: 0,
    hueRotate: 0,
    overlayTop: '#000000',
    overlayBottom: '#000000',
    overlayOpacity: 0,
    overlayBlendMode: 'soft-light',
    vignetteColor: '#050507',
    vignetteScale: 1,
  },
  tealOrange: {
    brightness: 0.98,
    contrast: 1.14,
    saturate: 1.12,
    sepia: 0.08,
    hueRotate: -4,
    overlayTop: '#0f4c5c',
    overlayBottom: '#d97736',
    overlayOpacity: 0.24,
    overlayBlendMode: 'soft-light',
    vignetteColor: '#041016',
    vignetteScale: 1.1,
  },
  editorialWarm: {
    brightness: 1.04,
    contrast: 1.06,
    saturate: 1.08,
    sepia: 0.16,
    hueRotate: -5,
    overlayTop: '#f6d5a3',
    overlayBottom: '#c87d55',
    overlayOpacity: 0.18,
    overlayBlendMode: 'soft-light',
    vignetteColor: '#1a110a',
    vignetteScale: 0.95,
  },
  noirContrast: {
    brightness: 0.96,
    contrast: 1.32,
    saturate: 0,
    sepia: 0.04,
    hueRotate: 0,
    overlayTop: '#111318',
    overlayBottom: '#2d3138',
    overlayOpacity: 0.16,
    overlayBlendMode: 'multiply',
    vignetteColor: '#000000',
    vignetteScale: 1.3,
  },
  pastelCream: {
    brightness: 1.07,
    contrast: 0.92,
    saturate: 0.88,
    sepia: 0.12,
    hueRotate: 4,
    overlayTop: '#f7e6d8',
    overlayBottom: '#e6d9f2',
    overlayOpacity: 0.22,
    overlayBlendMode: 'screen',
    vignetteColor: '#2b2320',
    vignetteScale: 0.65,
  },
  cyberNeon: {
    brightness: 0.95,
    contrast: 1.22,
    saturate: 1.35,
    sepia: 0,
    hueRotate: 12,
    overlayTop: '#1d4ed8',
    overlayBottom: '#db2777',
    overlayOpacity: 0.24,
    overlayBlendMode: 'overlay',
    vignetteColor: '#090314',
    vignetteScale: 1.2,
  },
  mutedFilm: {
    brightness: 0.99,
    contrast: 1.08,
    saturate: 0.78,
    sepia: 0.1,
    hueRotate: -2,
    overlayTop: '#2d3a3a',
    overlayBottom: '#6e5a44',
    overlayOpacity: 0.16,
    overlayBlendMode: 'soft-light',
    vignetteColor: '#0e0e0b',
    vignetteScale: 1.05,
  },
  vintageFade: {
    brightness: 1.05,
    contrast: 0.88,
    saturate: 0.82,
    sepia: 0.28,
    hueRotate: -6,
    overlayTop: '#e8cfa6',
    overlayBottom: '#7c523e',
    overlayOpacity: 0.22,
    overlayBlendMode: 'screen',
    vignetteColor: '#1c140d',
    vignetteScale: 1.15,
  },
});

export type ColorGradeInput = {
  look?: string;
  intensity?: number;
  exposure?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  vignette?: number;
  letterbox?: string;
  letterboxAnimateFrames?: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
  frame: number;
  duration: number;
  width: number;
  height: number;
};

export type ColorGradeState = {
  look: ColorGradeLook;
  strength: number;
  fadeEnvelope: number;
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  hueRotate: number;
  backdropFilter: string;
  overlayBackground: string;
  overlayOpacity: number;
  overlayBlendMode: OverlayBlendMode;
  warmthBackground: string;
  warmthOpacity: number;
  vignetteBackground: string;
  vignetteOpacity: number;
  letterbox: LetterboxRatio;
  letterboxProgress: number;
  letterboxTargetBarHeight: number;
  letterboxBarHeight: number;
  letterboxOpacity: number;
};

function finiteOr(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function round3(n: number): number {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}

export function resolveLook(value: unknown): ColorGradeLook {
  return typeof value === 'string' && Object.hasOwn(COLOR_GRADE_PRESETS, value)
    ? (value as ColorGradeLook)
    : 'neutral';
}

export function resolveLetterbox(value: unknown): LetterboxRatio {
  return value === '1.85' || value === '2.35' || value === '2.39' ? value : 'none';
}

/** Compute clip fade envelope in [0, 1] from frame, duration, fadeInFrames, and fadeOutFrames. */
export function computeFadeEnvelope(
  frame: number,
  duration: number,
  fadeInFrames: number,
  fadeOutFrames: number,
): number {
  const f = finiteOr(frame, 0);
  const d = Math.max(1, finiteOr(duration, 1));
  const fIn = Math.max(0, finiteOr(fadeInFrames, 0));
  const fOut = Math.max(0, finiteOr(fadeOutFrames, 0));
  const inAlpha = fIn > 0 ? clamp(f / fIn, 0, 1) : 1;
  const outAlpha = fOut > 0 ? clamp((d - 1 - f) / fOut, 0, 1) : 1;
  return round3(Math.min(inAlpha, outAlpha));
}

/** Compute target single-bar height in pixels for a widescreen matte ratio. */
export function computeLetterboxTargetHeight(width: number, height: number, ratio: LetterboxRatio): number {
  if (ratio === 'none') return 0;
  const w = Math.max(0, finiteOr(width, 0));
  const h = Math.max(0, finiteOr(height, 0));
  if (w === 0 || h === 0) return 0;
  const targetAspect = Number(ratio);
  if (!Number.isFinite(targetAspect) || targetAspect <= 0) return 0;
  const visibleHeight = w / targetAspect;
  // Cap each bar at 42% of height so extreme portrait aspect ratios never fully occlude the frame.
  return round2(clamp((h - visibleHeight) / 2, 0, h * 0.42));
}

/** Compute smooth eased letterbox bar progress in [0, 1] over the clip duration. */
export function computeLetterboxProgress(
  frame: number,
  duration: number,
  ratio: LetterboxRatio,
  animateFrames: number,
): number {
  if (ratio === 'none') return 0;
  const f = finiteOr(frame, 0);
  const d = Math.max(1, finiteOr(duration, 1));
  const anim = Math.max(0, finiteOr(animateFrames, 0));
  if (anim === 0) return 1;
  const inP = easeOutCubic(f / anim);
  const outP = easeOutCubic((d - 1 - f) / anim);
  return round3(Math.min(inP, outP));
}

/** Compute complete deterministic CSS filter, gradient, vignette, and letterbox state for one frame. */
export function computeColorGrade(input: ColorGradeInput): ColorGradeState {
  const look = resolveLook(input.look);
  const preset = COLOR_GRADE_PRESETS[look];
  const letterbox = resolveLetterbox(input.letterbox);

  const intensity = clamp(finiteOr(input.intensity, 0.7), 0, 1);
  const exposure = clamp(finiteOr(input.exposure, 0), -0.5, 0.5);
  const manualContrast = clamp(finiteOr(input.contrast, 1), 0.5, 1.8);
  const manualSaturation = clamp(finiteOr(input.saturation, 1), 0, 2);
  const warmth = clamp(finiteOr(input.warmth, 0), -1, 1);
  const vignette = clamp(finiteOr(input.vignette, 0.25), 0, 1);

  const fadeEnvelope = computeFadeEnvelope(
    input.frame,
    input.duration,
    finiteOr(input.fadeInFrames, 0),
    finiteOr(input.fadeOutFrames, 0),
  );
  const strength = round3(intensity * fadeEnvelope);

  const targetBrightness = clamp(preset.brightness * (1 + exposure), 0.2, 2.5);
  const targetContrast = clamp(preset.contrast * manualContrast, 0.3, 2.5);
  const targetSaturate = clamp(preset.saturate * manualSaturation, 0, 3);
  const targetSepia = clamp(preset.sepia + Math.max(0, warmth) * 0.28, 0, 1);
  const targetHueRotate = clamp(preset.hueRotate + warmth * -10, -180, 180);

  const brightness = round3(clamp(lerp(1, targetBrightness, strength), 0.2, 2.5));
  const contrast = round3(clamp(lerp(1, targetContrast, strength), 0.3, 2.5));
  const saturate = round3(clamp(lerp(1, targetSaturate, strength), 0, 3));
  const sepia = round3(clamp(lerp(0, targetSepia, strength), 0, 1));
  const hueRotate = round2(clamp(lerp(0, targetHueRotate, strength), -180, 180));

  const backdropFilter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) sepia(${sepia}) hue-rotate(${hueRotate}deg)`;

  const overlayBackground = `linear-gradient(180deg, ${preset.overlayTop} 0%, ${preset.overlayBottom} 100%)`;
  const overlayOpacity = round3(clamp(preset.overlayOpacity * strength, 0, 1));

  const warmthBackground =
    warmth >= 0
      ? 'linear-gradient(160deg, #f5b971 0%, #c96f32 100%)'
      : 'linear-gradient(160deg, #7fb8e8 0%, #355c8a 100%)';
  const warmthOpacity = round3(clamp(Math.abs(warmth) * 0.22 * strength, 0, 1));

  const vignetteBackground = `radial-gradient(ellipse at center, transparent 42%, ${preset.vignetteColor} 100%)`;
  const vignetteOpacity = round3(clamp(vignette * preset.vignetteScale * strength, 0, 1));

  const letterboxTargetBarHeight = computeLetterboxTargetHeight(input.width, input.height, letterbox);
  const letterboxProgress = computeLetterboxProgress(
    input.frame,
    input.duration,
    letterbox,
    finiteOr(input.letterboxAnimateFrames, 18),
  );
  const letterboxBarHeight = round2(
    clamp(letterboxTargetBarHeight * letterboxProgress, 0, letterboxTargetBarHeight),
  );
  const letterboxOpacity = letterboxBarHeight > 0 ? fadeEnvelope : 0;

  return {
    look,
    strength,
    fadeEnvelope,
    brightness,
    contrast,
    saturate,
    sepia,
    hueRotate,
    backdropFilter,
    overlayBackground,
    overlayOpacity,
    overlayBlendMode: preset.overlayBlendMode,
    warmthBackground,
    warmthOpacity,
    vignetteBackground,
    vignetteOpacity,
    letterbox,
    letterboxProgress,
    letterboxTargetBarHeight,
    letterboxBarHeight,
    letterboxOpacity,
  };
}
