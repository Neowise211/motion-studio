export type VisionMode =
  'normal' | 'grayscale' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'highContrastCheck';

export type ColorVisionMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface VisionModeSpec {
  readonly id: VisionMode;
  readonly label: string;
  readonly description: string;
  readonly filterId: string;
  readonly colorInterpolation: 'linearRGB' | 'sRGB';
  readonly matrix: ColorVisionMatrix;
}

// 5x4 color matrices for SVG <feColorMatrix type="matrix" />.
// CVD matrices use Machado, Oliveira & Fernandes (2009), severity 1.0 (linear RGB).
// Grayscale uses Rec. 709 broadcast luminance weights.
// High Contrast stretches Rec. 709 luminance by 1.75x around mid-gray (0.5) in sRGB.
export const COLOR_VISION_MATRICES: Readonly<Record<VisionMode, ColorVisionMatrix>> = {
  normal: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
  grayscale: [
    0.2126, 0.7152, 0.0722, 0, 0, 0.2126, 0.7152, 0.0722, 0, 0, 0.2126, 0.7152, 0.0722, 0, 0, 0, 0, 0, 1, 0,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0, 0, 0.280085, 0.672501, 0.047413, 0, 0, -0.01182, 0.04294, 0.968881, 0,
    0, 0, 0, 0, 1, 0,
  ],
  protanopia: [
    0.152286, 1.052583, -0.204868, 0, 0, 0.114503, 0.786281, 0.099216, 0, 0, -0.003882, -0.048116, 1.051998,
    0, 0, 0, 0, 0, 1, 0,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, 0, 0, -0.078411, 0.930809, 0.147602, 0, 0, 0.004733, 0.691367, 0.3039, 0,
    0, 0, 0, 0, 1, 0,
  ],
  highContrastCheck: [
    0.37205, 1.2516, 0.12635, 0, -0.375, 0.37205, 1.2516, 0.12635, 0, -0.375, 0.37205, 1.2516, 0.12635, 0,
    -0.375, 0, 0, 0, 1, 0,
  ],
};

export const VISION_MODES: readonly VisionModeSpec[] = [
  {
    id: 'normal',
    label: 'Normal',
    description: 'Unfiltered preview output',
    filterId: 'ms-vision-normal',
    colorInterpolation: 'linearRGB',
    matrix: COLOR_VISION_MATRICES.normal,
  },
  {
    id: 'grayscale',
    label: 'Grayscale',
    description: 'Broadcast luminance (Rec. 709)',
    filterId: 'ms-vision-grayscale',
    colorInterpolation: 'linearRGB',
    matrix: COLOR_VISION_MATRICES.grayscale,
  },
  {
    id: 'deuteranopia',
    label: 'Deuteranopia',
    description: 'Green-blind simulation (Machado 2009)',
    filterId: 'ms-vision-deuteranopia',
    colorInterpolation: 'linearRGB',
    matrix: COLOR_VISION_MATRICES.deuteranopia,
  },
  {
    id: 'protanopia',
    label: 'Protanopia',
    description: 'Red-blind simulation (Machado 2009)',
    filterId: 'ms-vision-protanopia',
    colorInterpolation: 'linearRGB',
    matrix: COLOR_VISION_MATRICES.protanopia,
  },
  {
    id: 'tritanopia',
    label: 'Tritanopia',
    description: 'Blue-yellow simulation (Machado 2009)',
    filterId: 'ms-vision-tritanopia',
    colorInterpolation: 'linearRGB',
    matrix: COLOR_VISION_MATRICES.tritanopia,
  },
  {
    id: 'highContrastCheck',
    label: 'High Contrast',
    description: 'High-contrast luminance inspection (1.75x Rec. 709)',
    filterId: 'ms-vision-high-contrast',
    colorInterpolation: 'sRGB',
    matrix: COLOR_VISION_MATRICES.highContrastCheck,
  },
];

const MODE_BY_ID: Readonly<Record<VisionMode, VisionModeSpec>> = Object.fromEntries(
  VISION_MODES.map((spec) => [spec.id, spec]),
) as Record<VisionMode, VisionModeSpec>;

export function visionFilterId(mode: VisionMode): string {
  return MODE_BY_ID[mode].filterId;
}

export function colorVisionMatrix(mode: VisionMode): ColorVisionMatrix {
  return COLOR_VISION_MATRICES[mode];
}

export function colorVisionMatrixString(mode: VisionMode): string {
  return COLOR_VISION_MATRICES[mode].map((value) => String(value === 0 ? 0 : value)).join(' ');
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

function parseHexColor(hex: string): [number, number, number] {
  const trimmed = hex.trim();
  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const r = Number.parseInt(raw.charAt(0).repeat(2), 16) / 255;
    const g = Number.parseInt(raw.charAt(1).repeat(2), 16) / 255;
    const b = Number.parseInt(raw.charAt(2).repeat(2), 16) / 255;
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    const r = Number.parseInt(raw.slice(0, 2), 16) / 255;
    const g = Number.parseInt(raw.slice(2, 4), 16) / 255;
    const b = Number.parseInt(raw.slice(4, 6), 16) / 255;
    return [r, g, b];
  }
  throw new RangeError(`Invalid hex color: "${hex}"`);
}

function toHexByte(channel: number): string {
  return Math.round(clamp01(channel) * 255)
    .toString(16)
    .padStart(2, '0');
}

export function simulateRgbColor(hex: string, mode: VisionMode): string {
  const [sr, sg, sb] = parseHexColor(hex);
  if (mode === 'normal') {
    return `#${toHexByte(sr)}${toHexByte(sg)}${toHexByte(sb)}`;
  }

  const spec = MODE_BY_ID[mode];
  const m = spec.matrix;
  const isLinear = spec.colorInterpolation === 'linearRGB';
  const r = isLinear ? srgbToLinear(sr) : sr;
  const g = isLinear ? srgbToLinear(sg) : sg;
  const b = isLinear ? srgbToLinear(sb) : sb;

  const mr = clamp01(m[0] * r + m[1] * g + m[2] * b + m[3] + m[4]);
  const mg = clamp01(m[5] * r + m[6] * g + m[7] * b + m[8] + m[9]);
  const mb = clamp01(m[10] * r + m[11] * g + m[12] * b + m[13] + m[14]);

  const outR = isLinear ? linearToSrgb(mr) : mr;
  const outG = isLinear ? linearToSrgb(mg) : mg;
  const outB = isLinear ? linearToSrgb(mb) : mb;

  return `#${toHexByte(outR)}${toHexByte(outG)}${toHexByte(outB)}`;
}
