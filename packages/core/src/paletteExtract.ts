// Pure, deterministic image palette extraction and WCAG-AA studio harmony generation.
// Zero native dependencies, zero Math.random(), safe in both browser and server realms.

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  /** Hue in [0, 360). */
  h: number;
  /** Saturation in [0, 1]. */
  s: number;
  /** Lightness in [0, 1]. */
  l: number;
}

export interface PaletteSwatch {
  hex: string;
  /** Fraction of sampled pixels represented by this swatch, in (0, 1]. */
  ratio: number;
  hsl: HslColor;
}

export interface StudioPalette {
  background: string;
  surface: string;
  text: string;
  accent: string;
  highlight: string;
  contrastTextOnBg: number;
  contrastAccentOnBg: number;
}

const DEFAULT_STUDIO_PALETTE_HEX = {
  background: '#0f172a',
  surface: '#1e293b',
  text: '#f8fafc',
  accent: '#38bdf8',
  highlight: '#a78bfa',
} as const;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const MAX_SAMPLE_PIXELS = 16_384;
const MERGE_DISTANCE_LAB = 12;
const DISTINCT_DISTANCE_LAB = 18;
const WCAGA_AA_RATIO = 4.5;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clampByte(value: number): number {
  return Math.round(clamp(value, 0, 255));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function floorTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.floor(value * factor) / factor;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (channel: number) => clampByte(channel).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Parse a `#rgb` or `#rrggbb` hex string into 0..255 RGB channels. */
export function hexToRgb(hex: string): RgbColor | null {
  const match = HEX_RE.exec(hex.trim());
  if (!match) return null;
  const raw = match[1];
  if (!raw) return null;
  if (raw.length === 3) {
    const r = Number.parseInt(`${raw[0]}${raw[0]}`, 16);
    const g = Number.parseInt(`${raw[1]}${raw[1]}`, 16);
    const b = Number.parseInt(`${raw[2]}${raw[2]}`, 16);
    return { r, g, b };
  }
  return {
    r: Number.parseInt(raw.slice(0, 2), 16),
    g: Number.parseInt(raw.slice(2, 4), 16),
    b: Number.parseInt(raw.slice(4, 6), 16),
  };
}

/** Convert 0..255 RGB channels to HSL (`h` in [0, 360), `s` and `l` in [0, 1]). */
export function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) {
    return { h: 0, s: 0, l };
  }

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === rn) {
    h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / delta + 2) * 60;
  } else {
    h = ((rn - gn) / delta + 4) * 60;
  }
  h = ((h % 360) + 360) % 360;
  return { h, s, l };
}

/** Convert HSL (`h` degrees, `s` and `l` in [0, 1]) to a lowercase `#rrggbb` hex string. */
export function hslToHex(h: number, s: number, l: number): string {
  const hn = Number.isFinite(h) ? ((h % 360) + 360) % 360 : 0;
  const sn = clamp(s, 0, 1);
  const ln = clamp(l, 0, 1);

  if (sn === 0) {
    const gray = ln * 255;
    return rgbToHex(gray, gray, gray);
  }

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hn < 60) {
    rn = c;
    gn = x;
  } else if (hn < 120) {
    rn = x;
    gn = c;
  } else if (hn < 180) {
    gn = c;
    bn = x;
  } else if (hn < 240) {
    gn = x;
    bn = c;
  } else if (hn < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }

  return rgbToHex((rn + m) * 255, (gn + m) * 255, (bn + m) * 255);
}

function srgbToLinear(channel: number): number {
  const c = clamp(channel, 0, 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance for an RGB color or hex string, in [0, 1]. */
export function relativeLuminance(color: RgbColor | string): number {
  const rgb = typeof color === 'string' ? hexToRgb(color) : color;
  if (!rgb) return 0;
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio between two colors, in [1, 21]. */
export function contrastRatio(colorA: RgbColor | string, colorB: RgbColor | string): number {
  const lumA = relativeLuminance(colorA);
  const lumB = relativeLuminance(colorB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToLab(rgb: RgbColor): [number, number, number] {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);

  // sRGB to XYZ (D65 reference white: 0.95047, 1.00000, 1.08883)
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Approximate perceptual CIE76 L*a*b* distance (Delta-E) between two RGB colors or hex strings. */
export function colorDistanceLabApprox(a: RgbColor | string, b: RgbColor | string): number {
  const rgbA = typeof a === 'string' ? hexToRgb(a) : a;
  const rgbB = typeof b === 'string' ? hexToRgb(b) : b;
  if (!rgbA || !rgbB) return 0;
  const [l1, a1, b1] = rgbToLab(rgbA);
  const [l2, a2, b2] = rgbToLab(rgbB);
  const dl = l1 - l2;
  const da = a1 - a2;
  const db = b1 - b2;
  return Math.sqrt(dl * dl + da * da + db * db);
}

interface ColorCluster {
  bucket: number;
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
  r: number;
  g: number;
  b: number;
}

function swatchSalience(ratio: number, hsl: HslColor): number {
  const chromaBoost = hsl.s * (1 - Math.abs(hsl.l - 0.5) * 1.3);
  return ratio * (1 + 0.35 * Math.max(0, chromaBoost));
}

/**
 * Extract up to `count` (default 5) dominant, perceptually distinct colors from a tightly
 * packed 8-bit RGB buffer using deterministic 5-bit histogram quantization and Lab clustering.
 */
export function extractDominantColorsFromRgb(
  rgb: Uint8Array,
  width: number,
  height: number,
  count = 5,
): PaletteSwatch[] {
  const targetCount = Math.floor(count);
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (targetCount <= 0 || w <= 0 || h <= 0 || rgb.length < 3) return [];

  const totalPixels = Math.min(w * h, Math.floor(rgb.length / 3));
  if (totalPixels <= 0) return [];

  const step = totalPixels > MAX_SAMPLE_PIXELS ? Math.floor(totalPixels / MAX_SAMPLE_PIXELS) : 1;
  const bucketCount = 32 * 32 * 32;
  const counts = new Uint32Array(bucketCount);
  const sumR = new Float64Array(bucketCount);
  const sumG = new Float64Array(bucketCount);
  const sumB = new Float64Array(bucketCount);

  let sampled = 0;
  for (let px = 0; px < totalPixels; px += step) {
    const offset = px * 3;
    const r = rgb[offset] ?? 0;
    const g = rgb[offset + 1] ?? 0;
    const b = rgb[offset + 2] ?? 0;
    const bucket = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    counts[bucket] = (counts[bucket] ?? 0) + 1;
    sumR[bucket] = (sumR[bucket] ?? 0) + r;
    sumG[bucket] = (sumG[bucket] ?? 0) + g;
    sumB[bucket] = (sumB[bucket] ?? 0) + b;
    sampled += 1;
  }

  if (sampled === 0) return [];

  const buckets: ColorCluster[] = [];
  for (let bucket = 0; bucket < bucketCount; bucket += 1) {
    const c = counts[bucket] ?? 0;
    if (c === 0) continue;
    const sr = sumR[bucket] ?? 0;
    const sg = sumG[bucket] ?? 0;
    const sb = sumB[bucket] ?? 0;
    buckets.push({
      bucket,
      count: c,
      sumR: sr,
      sumG: sg,
      sumB: sb,
      r: sr / c,
      g: sg / c,
      b: sb / c,
    });
  }

  // Deterministic order: largest bucket first, then lowest bucket index.
  buckets.sort((a, b) => b.count - a.count || a.bucket - b.bucket);

  // Merge nearby histogram bins into weighted clusters to collapse gradient/noise bands.
  const clusters: ColorCluster[] = [];
  for (const bin of buckets) {
    let bestCluster: ColorCluster | null = null;
    let bestDist = MERGE_DISTANCE_LAB;
    for (const cluster of clusters) {
      const dist = colorDistanceLabApprox(bin, cluster);
      if (dist < bestDist) {
        bestDist = dist;
        bestCluster = cluster;
      }
    }
    if (bestCluster) {
      bestCluster.count += bin.count;
      bestCluster.sumR += bin.sumR;
      bestCluster.sumG += bin.sumG;
      bestCluster.sumB += bin.sumB;
      bestCluster.r = bestCluster.sumR / bestCluster.count;
      bestCluster.g = bestCluster.sumG / bestCluster.count;
      bestCluster.b = bestCluster.sumB / bestCluster.count;
    } else {
      clusters.push({ ...bin });
    }
  }

  const candidates = clusters
    .map((cluster) => {
      const hex = rgbToHex(cluster.r, cluster.g, cluster.b);
      const rgbExact = { r: clampByte(cluster.r), g: clampByte(cluster.g), b: clampByte(cluster.b) };
      const hsl = rgbToHsl(rgbExact.r, rgbExact.g, rgbExact.b);
      const ratio = cluster.count / sampled;
      const salience = swatchSalience(ratio, hsl);
      return { hex, rgb: rgbExact, hsl, ratio, salience, count: cluster.count };
    })
    .sort((a, b) => b.salience - a.salience || b.count - a.count || a.hex.localeCompare(b.hex));

  const selected: typeof candidates = [];
  for (const candidate of candidates) {
    if (selected.length >= targetCount) break;
    const isDistinct = selected.every(
      (chosen) => colorDistanceLabApprox(chosen.rgb, candidate.rgb) >= DISTINCT_DISTANCE_LAB,
    );
    if (isDistinct) selected.push(candidate);
  }

  return selected.map((item) => ({
    hex: item.hex,
    ratio: roundTo(item.ratio, 4),
    hsl: {
      h: roundTo(item.hsl.h, 2),
      s: roundTo(item.hsl.s, 4),
      l: roundTo(item.hsl.l, 4),
    },
  }));
}

function ensureContrastAgainst(
  baseHex: string,
  targetHex: string,
  minRatio: number,
  preferLighter: boolean,
  minLightness = 0.04,
  maxLightness = 0.98,
): string {
  if (contrastRatio(baseHex, targetHex) >= minRatio) return baseHex;
  const rgb = hexToRgb(baseHex);
  if (!rgb) return preferLighter ? '#ffffff' : '#000000';
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

  const tryDirection = (lighter: boolean): string | null => {
    for (let step = 1; step <= 40; step += 1) {
      const nextL = lighter
        ? clamp(hsl.l + step * 0.025, 0, maxLightness)
        : clamp(hsl.l - step * 0.025, minLightness, 1);
      const candidate = hslToHex(hsl.h, hsl.s, nextL);
      if (contrastRatio(candidate, targetHex) >= minRatio) return candidate;
      if ((lighter && nextL >= maxLightness) || (!lighter && nextL <= minLightness)) break;
    }
    return null;
  };

  const primary = tryDirection(preferLighter);
  if (primary) return primary;
  const fallback = tryDirection(!preferLighter);
  if (fallback) return fallback;

  const whiteContrast = contrastRatio('#ffffff', targetHex);
  const blackContrast = contrastRatio('#000000', targetHex);
  return whiteContrast >= blackContrast ? '#ffffff' : '#000000';
}

/**
 * Derive a cohesive 5-role studio palette from extracted swatches while guaranteeing
 * `contrastTextOnBg >= 4.5` (WCAG AA) for all inputs including monochrome and extremes.
 */
export function buildStudioPaletteFromSwatches(
  swatches: readonly { hex: string; ratio: number }[],
): StudioPalette {
  const valid = swatches
    .map((swatch, index) => {
      const rgb = hexToRgb(swatch.hex);
      if (!rgb) return null;
      const ratio = Number.isFinite(swatch.ratio) && swatch.ratio > 0 ? swatch.ratio : 0;
      const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      return { hex: rgbToHex(rgb.r, rgb.g, rgb.b), rgb, hsl, ratio, index };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (valid.length === 0) {
    return {
      ...DEFAULT_STUDIO_PALETTE_HEX,
      contrastTextOnBg: floorTo(
        contrastRatio(DEFAULT_STUDIO_PALETTE_HEX.text, DEFAULT_STUDIO_PALETTE_HEX.background),
        2,
      ),
      contrastAccentOnBg: floorTo(
        contrastRatio(DEFAULT_STUDIO_PALETTE_HEX.accent, DEFAULT_STUDIO_PALETTE_HEX.background),
        2,
      ),
    };
  }

  // Anchor theme polarity on the dominant swatch (highest ratio, tie-break by original order).
  const byArea = [...valid].sort((a, b) => b.ratio - a.ratio || a.index - b.index);
  const dominant = byArea[0] ?? valid[0];
  if (!dominant) {
    return {
      ...DEFAULT_STUDIO_PALETTE_HEX,
      contrastTextOnBg: floorTo(
        contrastRatio(DEFAULT_STUDIO_PALETTE_HEX.text, DEFAULT_STUDIO_PALETTE_HEX.background),
        2,
      ),
      contrastAccentOnBg: floorTo(
        contrastRatio(DEFAULT_STUDIO_PALETTE_HEX.accent, DEFAULT_STUDIO_PALETTE_HEX.background),
        2,
      ),
    };
  }

  const isLightTheme = dominant.hsl.l >= 0.72;

  const bgHue = dominant.hsl.h;
  const bgSat = isLightTheme ? Math.min(dominant.hsl.s, 0.25) : Math.min(dominant.hsl.s, 0.38);
  const bgLight = isLightTheme ? clamp(dominant.hsl.l, 0.92, 0.97) : clamp(dominant.hsl.l, 0.06, 0.14);
  const background = hslToHex(bgHue, bgSat, bgLight);

  const surfaceLight = isLightTheme ? clamp(bgLight - 0.05, 0.85, 0.93) : clamp(bgLight + 0.06, 0.11, 0.22);
  const surface = hslToHex(bgHue, Math.min(bgSat, isLightTheme ? 0.22 : 0.34), surfaceLight);

  const baseText = isLightTheme
    ? hslToHex(bgHue, Math.min(bgSat, 0.18), 0.11)
    : hslToHex(bgHue, Math.min(bgSat, 0.12), 0.95);
  const text = ensureContrastAgainst(baseText, background, WCAGA_AA_RATIO, !isLightTheme, 0, 1);

  // Pick the most vibrant swatch distinct from the background for accent.
  const chromaticScore = (item: (typeof valid)[number]) => {
    const midLightBonus = 1 - Math.abs(item.hsl.l - 0.5) * 1.15;
    const dist = colorDistanceLabApprox(item.hex, background);
    return (
      item.hsl.s * Math.max(0.2, midLightBonus) * (0.6 + 0.4 * Math.min(1, dist / 60)) + item.ratio * 0.1
    );
  };
  const rankedAccent = [...valid].sort((a, b) => chromaticScore(b) - chromaticScore(a) || a.index - b.index);
  const accentSource = rankedAccent[0] ?? dominant;
  const isMonochrome = accentSource.hsl.s < 0.1;

  const baseAccent = isMonochrome
    ? hslToHex(210, 0.65, isLightTheme ? 0.42 : 0.62)
    : hslToHex(
        accentSource.hsl.h,
        clamp(accentSource.hsl.s, 0.52, 0.88),
        isLightTheme ? clamp(accentSource.hsl.l, 0.32, 0.46) : clamp(accentSource.hsl.l, 0.56, 0.72),
      );
  const accent = ensureContrastAgainst(baseAccent, background, 3.0, !isLightTheme, 0.18, 0.82);

  // Pick a distinct secondary chromatic swatch for highlight, or synthesize an analogous shift.
  const accentRgb = hexToRgb(accent) ?? accentSource.rgb;
  const accentHsl = rgbToHsl(accentRgb.r, accentRgb.g, accentRgb.b);
  const highlightCandidate = rankedAccent.find(
    (item) => item.hsl.s >= 0.15 && colorDistanceLabApprox(item.rgb, accentRgb) >= 22,
  );
  const baseHighlight = highlightCandidate
    ? hslToHex(
        highlightCandidate.hsl.h,
        clamp(highlightCandidate.hsl.s, 0.48, 0.86),
        isLightTheme
          ? clamp(highlightCandidate.hsl.l, 0.34, 0.48)
          : clamp(highlightCandidate.hsl.l, 0.62, 0.78),
      )
    : hslToHex((accentHsl.h + 38) % 360, clamp(accentHsl.s * 0.9, 0.45, 0.85), isLightTheme ? 0.42 : 0.72);
  const highlight = ensureContrastAgainst(baseHighlight, background, 2.5, !isLightTheme, 0.18, 0.88);

  return {
    background,
    surface,
    text,
    accent,
    highlight,
    contrastTextOnBg: floorTo(contrastRatio(text, background), 2),
    contrastAccentOnBg: floorTo(contrastRatio(accent, background), 2),
  };
}
