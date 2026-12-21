import { describe, expect, it } from 'vitest';
import {
  buildStudioPaletteFromSwatches,
  colorDistanceLabApprox,
  contrastRatio,
  extractDominantColorsFromRgb,
  hexToRgb,
  hslToHex,
  relativeLuminance,
  rgbToHsl,
} from './paletteExtract';

function makeRgbBuffer(segments: Array<{ r: number; g: number; b: number; pixels: number }>): Uint8Array {
  const total = segments.reduce((sum, seg) => sum + seg.pixels, 0);
  const out = new Uint8Array(total * 3);
  let idx = 0;
  for (const seg of segments) {
    for (let i = 0; i < seg.pixels; i += 1) {
      out[idx++] = seg.r;
      out[idx++] = seg.g;
      out[idx++] = seg.b;
    }
  }
  return out;
}

describe('color helpers', () => {
  it('converts RGB to HSL and back to hex accurately', () => {
    const red = rgbToHsl(255, 0, 0);
    expect(red.h).toBeCloseTo(0, 5);
    expect(red.s).toBeCloseTo(1, 5);
    expect(red.l).toBeCloseTo(0.5, 5);
    expect(hslToHex(red.h, red.s, red.l)).toBe('#ff0000');

    const green = rgbToHsl(0, 255, 0);
    expect(green.h).toBeCloseTo(120, 5);
    expect(hslToHex(green.h, green.s, green.l)).toBe('#00ff00');

    const blue = rgbToHsl(0, 0, 255);
    expect(blue.h).toBeCloseTo(240, 5);
    expect(hslToHex(blue.h, blue.s, blue.l)).toBe('#0000ff');

    const white = rgbToHsl(255, 255, 255);
    expect(white.s).toBe(0);
    expect(white.l).toBe(1);
    expect(hslToHex(0, 0, 1)).toBe('#ffffff');

    const gray = rgbToHsl(128, 128, 128);
    expect(gray.s).toBe(0);
    expect(hslToHex(-30, 1, 0.5)).toBe(hslToHex(330, 1, 0.5));
  });

  it('parses short and full hex strings and computes contrast ratios', () => {
    expect(hexToRgb('#0af')).toEqual({ r: 0, g: 170, b: 255 });
    expect(hexToRgb('#102030')).toEqual({ r: 16, g: 32, b: 48 });
    expect(hexToRgb('not-a-color')).toBeNull();

    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#334155', '#334155')).toBeCloseTo(1, 5);
  });

  it('computes perceptual Lab distance approximation', () => {
    expect(colorDistanceLabApprox('#123456', '#123456')).toBeCloseTo(0, 6);
    expect(colorDistanceLabApprox({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeGreaterThan(95);
    expect(colorDistanceLabApprox('#ff0000', '#fc0404')).toBeLessThan(
      colorDistanceLabApprox('#ff0000', '#0000ff'),
    );
  });
});

describe('extractDominantColorsFromRgb', () => {
  it('deterministically extracts distinct swatches from a synthetic multi-color buffer', () => {
    const rgb = makeRgbBuffer([
      { r: 15, g: 23, b: 42, pixels: 500 }, // dark navy (50%)
      { r: 239, g: 68, b: 68, pixels: 250 }, // red accent (25%)
      { r: 56, g: 189, b: 248, pixels: 150 }, // sky blue (15%)
      { r: 245, g: 158, b: 11, pixels: 70 }, // amber (7%)
      { r: 16, g: 185, b: 129, pixels: 30 }, // emerald (3%)
    ]);

    const first = extractDominantColorsFromRgb(rgb, 100, 10, 5);
    const second = extractDominantColorsFromRgb(rgb, 100, 10, 5);
    expect(first).toEqual(second);
    expect(first).toHaveLength(5);

    const hexes = first.map((s) => s.hex);
    expect(hexes[0]).toBe('#0f172a');
    expect(hexes).toContain('#ef4444');
    expect(hexes).toContain('#38bdf8');
    expect(hexes).toContain('#f59e0b');
    expect(hexes).toContain('#10b981');

    const totalRatio = first.reduce((sum, s) => sum + s.ratio, 0);
    expect(totalRatio).toBeCloseTo(1, 3);
  });

  it('merges near-identical noisy shades into a single weighted cluster', () => {
    const rgb = makeRgbBuffer([
      { r: 20, g: 30, b: 60, pixels: 400 },
      { r: 22, g: 31, b: 62, pixels: 200 },
      { r: 240, g: 90, b: 40, pixels: 400 },
    ]);
    const swatches = extractDominantColorsFromRgb(rgb, 100, 10, 5);
    expect(swatches).toHaveLength(2);
    expect(swatches[0]?.ratio).toBeCloseTo(0.6, 3);
    expect(swatches[1]?.ratio).toBeCloseTo(0.4, 3);
  });

  it('respects count limit and handles edge cases cleanly', () => {
    const single = makeRgbBuffer([{ r: 12, g: 34, b: 56, pixels: 1 }]);
    expect(extractDominantColorsFromRgb(single, 1, 1)).toEqual([
      {
        hex: '#0c2238',
        ratio: 1,
        hsl: expect.objectContaining({ h: expect.any(Number), s: expect.any(Number), l: expect.any(Number) }),
      },
    ]);

    const mono = makeRgbBuffer([{ r: 128, g: 128, b: 128, pixels: 64 }]);
    expect(extractDominantColorsFromRgb(mono, 8, 8, 5)).toHaveLength(1);

    expect(extractDominantColorsFromRgb(new Uint8Array(0), 0, 0)).toEqual([]);
    expect(extractDominantColorsFromRgb(new Uint8Array(2), 1, 1)).toEqual([]);
    expect(extractDominantColorsFromRgb(single, 1, 1, 0)).toEqual([]);
    expect(extractDominantColorsFromRgb(single, 1, 1, -2)).toEqual([]);

    const five = makeRgbBuffer([
      { r: 10, g: 10, b: 10, pixels: 10 },
      { r: 250, g: 0, b: 0, pixels: 10 },
      { r: 0, g: 250, b: 0, pixels: 10 },
      { r: 0, g: 0, b: 250, pixels: 10 },
      { r: 250, g: 250, b: 0, pixels: 10 },
    ]);
    expect(extractDominantColorsFromRgb(five, 5, 10, 2)).toHaveLength(2);
  });
});

describe('buildStudioPaletteFromSwatches', () => {
  it('guarantees WCAG AA contrast (>= 4.5) on dark, light, mid-gray, monochrome, and empty inputs', () => {
    const cases: Array<readonly { hex: string; ratio: number }[]> = [
      [],
      [{ hex: '#000000', ratio: 1 }],
      [{ hex: '#ffffff', ratio: 1 }],
      [{ hex: '#808080', ratio: 1 }],
      [{ hex: '#777777', ratio: 1 }],
      [
        { hex: '#0b1220', ratio: 0.55 },
        { hex: '#f43f5e', ratio: 0.25 },
        { hex: '#38bdf8', ratio: 0.2 },
      ],
      [
        { hex: '#f8fafc', ratio: 0.6 },
        { hex: '#2563eb', ratio: 0.25 },
        { hex: '#d97706', ratio: 0.15 },
      ],
      [
        { hex: '#fef08a', ratio: 0.7 },
        { hex: '#facc15', ratio: 0.3 },
      ],
      [
        { hex: '#invalid', ratio: 1 },
        { hex: '#334155', ratio: 0.5 },
      ],
    ];

    for (const swatches of cases) {
      const palette = buildStudioPaletteFromSwatches(swatches);
      for (const role of [
        palette.background,
        palette.surface,
        palette.text,
        palette.accent,
        palette.highlight,
      ]) {
        expect(role).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(palette.contrastTextOnBg).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.text, palette.background)).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrastAccentOnBg).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(palette.accent, palette.background)).toBeGreaterThanOrEqual(3.0);
      expect(palette.surface).not.toBe(palette.background);
    }
  });

  it('produces dark mode for dark dominant swatches and light mode for bright dominant swatches', () => {
    const dark = buildStudioPaletteFromSwatches([
      { hex: '#101828', ratio: 0.7 },
      { hex: '#ff6b6b', ratio: 0.3 },
    ]);
    const light = buildStudioPaletteFromSwatches([
      { hex: '#f5f7fa', ratio: 0.7 },
      { hex: '#2563eb', ratio: 0.3 },
    ]);

    expect(relativeLuminance(dark.background)).toBeLessThan(0.15);
    expect(relativeLuminance(dark.text)).toBeGreaterThan(0.7);
    expect(relativeLuminance(light.background)).toBeGreaterThan(0.75);
    expect(relativeLuminance(light.text)).toBeLessThan(0.15);
  });
});
