import { describe, expect, it } from 'vitest';
import {
  COLOR_VISION_MATRICES,
  colorVisionMatrix,
  colorVisionMatrixString,
  simulateRgbColor,
  VISION_MODES,
  type VisionMode,
  visionFilterId,
} from './colorVision';

const ALL_MODES: readonly VisionMode[] = [
  'normal',
  'grayscale',
  'deuteranopia',
  'protanopia',
  'tritanopia',
  'highContrastCheck',
];

function hexToRgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function rgbDistance(a: string, b: string): number {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

describe('colorVision matrices', () => {
  it('defines a 20-element 5x4 matrix for every vision mode', () => {
    expect(VISION_MODES.map((m) => m.id)).toEqual(ALL_MODES);
    for (const mode of ALL_MODES) {
      const matrix = colorVisionMatrix(mode);
      expect(matrix).toHaveLength(20);
      expect(matrix).toEqual(COLOR_VISION_MATRICES[mode]);
      // Alpha row always preserves alpha identically.
      expect(matrix.slice(15)).toEqual([0, 0, 0, 1, 0]);
      // Formatted SVG matrix string has exactly 20 space-separated numeric tokens.
      const tokens = colorVisionMatrixString(mode).split(' ');
      expect(tokens).toHaveLength(20);
      for (const token of tokens) {
        expect(Number.isFinite(Number(token))).toBe(true);
      }
      expect(visionFilterId(mode)).toMatch(/^ms-vision-/);
    }
  });

  it('keeps row sums at 1.0 for neutral-preserving modes', () => {
    const neutralModes: readonly VisionMode[] = [
      'normal',
      'grayscale',
      'deuteranopia',
      'protanopia',
      'tritanopia',
    ];
    for (const mode of neutralModes) {
      const m = colorVisionMatrix(mode);
      const rows = [
        [m[0], m[1], m[2], m[3], m[4]],
        [m[5], m[6], m[7], m[8], m[9]],
        [m[10], m[11], m[12], m[13], m[14]],
      ] as const;
      for (const [r, g, b, a, offset] of rows) {
        expect(r + g + b).toBeCloseTo(1, 5);
        expect(a).toBe(0);
        expect(offset).toBe(0);
      }
    }
  });
});

describe('simulateRgbColor', () => {
  it('normalizes shorthand and uppercase hex colors identically in normal mode', () => {
    expect(simulateRgbColor('#F0A', 'normal')).toBe('#ff00aa');
    expect(simulateRgbColor('336699', 'normal')).toBe('#336699');
    expect(simulateRgbColor('#12ab34', 'normal')).toBe('#12ab34');
  });

  it('preserves pure black, pure white, and neutral gray across all modes', () => {
    for (const mode of ALL_MODES) {
      expect(simulateRgbColor('#000000', mode)).toBe('#000000');
      expect(simulateRgbColor('#ffffff', mode)).toBe('#ffffff');
      expect(simulateRgbColor('#808080', mode)).toBe('#808080');
    }
  });

  it('converts saturated colors to equal-channel Rec. 709 luminance in grayscale mode', () => {
    const red = simulateRgbColor('#ff0000', 'grayscale');
    const green = simulateRgbColor('#00ff00', 'grayscale');
    const blue = simulateRgbColor('#0000ff', 'grayscale');

    for (const gray of [red, green, blue]) {
      const [r, g, b] = hexToRgb(gray);
      expect(r).toBe(g);
      expect(g).toBe(b);
    }

    // Rec. 709 luminance order: green > red > blue.
    expect(hexToRgb(green)[0]).toBeGreaterThan(hexToRgb(red)[0]);
    expect(hexToRgb(red)[0]).toBeGreaterThan(hexToRgb(blue)[0]);
  });

  it('reduces red-green separation under deuteranopia and protanopia', () => {
    const normalDist = rgbDistance('#ff0000', '#00ff00');
    const deutDist = rgbDistance(
      simulateRgbColor('#ff0000', 'deuteranopia'),
      simulateRgbColor('#00ff00', 'deuteranopia'),
    );
    const protDist = rgbDistance(
      simulateRgbColor('#ff0000', 'protanopia'),
      simulateRgbColor('#00ff00', 'protanopia'),
    );
    expect(deutDist).toBeLessThan(normalDist * 0.65);
    expect(protDist).toBeLessThan(normalDist * 0.75);
  });

  it('reduces blue-green/blue-cyan separation under tritanopia', () => {
    const normalDist = rgbDistance('#0000ff', '#00ff80');
    const tritDist = rgbDistance(
      simulateRgbColor('#0000ff', 'tritanopia'),
      simulateRgbColor('#00ff80', 'tritanopia'),
    );
    expect(tritDist).toBeLessThan(normalDist * 0.6);
  });

  it('stretches luminance contrast around mid-gray in highContrastCheck mode', () => {
    const dark = simulateRgbColor('#606060', 'highContrastCheck');
    const light = simulateRgbColor('#a0a0a0', 'highContrastCheck');
    const originalGap = rgbDistance('#606060', '#a0a0a0');
    const checkedGap = rgbDistance(dark, light);
    expect(checkedGap).toBeGreaterThan(originalGap * 1.5);
    const [dr, dg, db] = hexToRgb(dark);
    expect(dr).toBe(dg);
    expect(dg).toBe(db);
  });

  it('throws RangeError on invalid hex strings', () => {
    expect(() => simulateRgbColor('not-a-color', 'grayscale')).toThrow(RangeError);
    expect(() => simulateRgbColor('#12345', 'normal')).toThrow(RangeError);
  });
});
