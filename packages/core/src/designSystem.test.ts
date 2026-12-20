import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  isWithinSafeArea,
  MOTION_PRESETS,
  meetsWcagAA,
  PALETTES,
  RADIUS,
  recommendedSizes,
  relativeLuminance,
  SAFE_AREAS,
  SHADOWS,
  SPACE,
  snapToGrid,
  TYPE_SCALE,
  type TypeTokenName,
} from './designSystem';
import { PRESET_SIZE, type Preset } from './model';

const PRESETS: readonly Preset[] = ['16:9', '9:16'];
const TYPE_ORDER: readonly TypeTokenName[] = [
  'hero',
  'headline',
  'subhead',
  'title',
  'body',
  'ui',
  'caption',
  'micro',
];

describe('TYPE_SCALE', () => {
  it('descends monotonically in fontSize for both presets', () => {
    for (const preset of PRESETS) {
      const scale = TYPE_SCALE[preset];
      for (let i = 0; i < TYPE_ORDER.length - 1; i++) {
        const bigger = scale[TYPE_ORDER[i] as TypeTokenName];
        const smaller = scale[TYPE_ORDER[i + 1] as TypeTokenName];
        expect(bigger.fontSize, `${preset} ${TYPE_ORDER[i]} > ${TYPE_ORDER[i + 1]}`).toBeGreaterThan(
          smaller.fontSize,
        );
      }
    }
  });

  it('uses positive lineHeights, weights, and maxCharsPerLine', () => {
    for (const preset of PRESETS) {
      for (const name of TYPE_ORDER) {
        const token = TYPE_SCALE[preset][name];
        expect(token.lineHeight).toBeGreaterThanOrEqual(0.9);
        expect(token.fontWeight).toBeGreaterThanOrEqual(400);
        expect(token.maxCharsPerLine).toBeGreaterThan(0);
      }
    }
  });

  it('matches bold 1080p headline defaults', () => {
    expect(TYPE_SCALE['16:9'].hero.fontSize).toBe(120);
    expect(TYPE_SCALE['16:9'].headline.fontSize).toBe(96);
    expect(TYPE_SCALE['9:16'].hero.fontSize).toBe(108);
    expect(TYPE_SCALE['9:16'].headline.fontSize).toBe(84);
  });
});

describe('SAFE_AREAS and isWithinSafeArea', () => {
  it('keeps every safe zone inside its preset canvas dimensions', () => {
    for (const preset of PRESETS) {
      const { width, height } = PRESET_SIZE[preset];
      for (const [zoneName, rect] of Object.entries(SAFE_AREAS[preset])) {
        expect(rect.x, `${preset}.${zoneName}.x`).toBeGreaterThanOrEqual(0);
        expect(rect.y, `${preset}.${zoneName}.y`).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width, `${preset}.${zoneName}.right`).toBeLessThanOrEqual(width);
        expect(rect.y + rect.height, `${preset}.${zoneName}.bottom`).toBeLessThanOrEqual(height);
        expect(rect.width).toBeGreaterThan(0);
        expect(rect.height).toBeGreaterThan(0);
      }
    }
  });

  it('centers actionSafe (90%) and titleSafe (80%)', () => {
    expect(SAFE_AREAS['16:9'].actionSafe).toEqual({ x: 96, y: 54, width: 1728, height: 972 });
    expect(SAFE_AREAS['16:9'].titleSafe).toEqual({ x: 192, y: 108, width: 1536, height: 864 });
    expect(SAFE_AREAS['9:16'].actionSafe).toEqual({ x: 54, y: 96, width: 972, height: 1728 });
    expect(SAFE_AREAS['9:16'].titleSafe).toEqual({ x: 108, y: 192, width: 864, height: 1536 });
  });

  it('reserves top, bottom, and right social UI margins on 9:16', () => {
    const social = SAFE_AREAS['9:16'].socialUiSafe;
    expect(social.y).toBeGreaterThanOrEqual(160);
    expect(1920 - (social.y + social.height)).toBeGreaterThanOrEqual(360);
    expect(1080 - (social.x + social.width)).toBeGreaterThanOrEqual(140);
  });

  it('validates rectangles accurately with isWithinSafeArea', () => {
    const titleSafe = SAFE_AREAS['16:9'].titleSafe;
    expect(isWithinSafeArea(titleSafe, '16:9', 'titleSafe')).toBe(true);
    expect(isWithinSafeArea(titleSafe, '16:9', 'actionSafe')).toBe(true);
    expect(isWithinSafeArea({ x: 0, y: 0, width: 400, height: 200 }, '16:9', 'titleSafe')).toBe(false);
    expect(isWithinSafeArea({ x: 200, y: 200, width: -10, height: 50 }, '16:9', 'titleSafe')).toBe(false);
    expect(isWithinSafeArea({ x: Number.NaN, y: 200, width: 50, height: 50 }, '16:9', 'titleSafe')).toBe(
      false,
    );
  });
});

describe('SPACE, RADIUS, SHADOWS, and snapToGrid', () => {
  it('defines all spacing steps as exact multiples of 8', () => {
    for (const [step, px] of Object.entries(SPACE)) {
      expect(px).toBe(Number(step) * 8);
    }
  });

  it('snaps numbers to the grid cleanly without -0', () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(-3)).toBe(0);
    expect(snapToGrid(13)).toBe(16);
    expect(snapToGrid(11)).toBe(8);
    expect(snapToGrid(25, 10)).toBe(30);
    expect(snapToGrid(17, 0)).toBe(17);
  });

  it('exposes radius tokens and elevation shadow helpers', () => {
    expect(RADIUS.none).toBe(0);
    expect(RADIUS.pill).toBeGreaterThan(RADIUS.xl);
    expect(SHADOWS.none).toBe('none');
    expect(SHADOWS.card).toContain('rgba');
    expect(SHADOWS.glow('#6E8CFF')).toContain('#6E8CFF');
  });
});

describe('WCAG contrast helpers and PALETTES', () => {
  it('computes standard black/white luminance and contrast ratio', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 6);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(meetsWcagAA('#000000', '#FFFFFF')).toBe(true);
    expect(meetsWcagAA('#777777', '#888888')).toBe(false);
    expect(() => relativeLuminance('red')).toThrow();
    expect(() => relativeLuminance('#12345')).toThrow();
  });

  it('ensures all 8 palettes meet WCAG AA contrast requirements', () => {
    const entries = Object.entries(PALETTES);
    expect(entries).toHaveLength(8);

    for (const [key, palette] of entries) {
      expect(palette.id).toBe(key);
      // Primary text must pass AA normal (>= 4.5:1) on bg, bgAlt, surface, and surfaceElevated.
      expect(meetsWcagAA(palette.text, palette.bg), `${key} text on bg`).toBe(true);
      expect(meetsWcagAA(palette.text, palette.bgAlt), `${key} text on bgAlt`).toBe(true);
      expect(meetsWcagAA(palette.text, palette.surface), `${key} text on surface`).toBe(true);
      expect(meetsWcagAA(palette.text, palette.surfaceElevated), `${key} text on surfaceElevated`).toBe(true);

      // Muted text must pass at least AA large (>= 3.0:1) on bg and surface.
      expect(meetsWcagAA(palette.textMuted, palette.bg, true), `${key} textMuted on bg`).toBe(true);
      expect(meetsWcagAA(palette.textMuted, palette.surface, true), `${key} textMuted on surface`).toBe(true);

      // Primary accent must be clearly visible (>= 3.0:1) against bg.
      expect(meetsWcagAA(palette.accent, palette.bg, true), `${key} accent on bg`).toBe(true);
    }
  });
});

describe('MOTION_PRESETS and recommendedSizes', () => {
  it('defines positive spring parameters and frame timings', () => {
    for (const [name, preset] of Object.entries(MOTION_PRESETS)) {
      expect(preset.spring.stiffness, `${name}.stiffness`).toBeGreaterThan(0);
      expect(preset.spring.damping, `${name}.damping`).toBeGreaterThan(0);
      expect(preset.spring.mass, `${name}.mass`).toBeGreaterThan(0);
      expect(preset.settleFrames, `${name}.settleFrames`).toBeGreaterThan(0);
      expect(preset.staggerFrames, `${name}.staggerFrames`).toBeGreaterThan(0);
      expect(preset.transitionFrames, `${name}.transitionFrames`).toBeGreaterThan(0);
    }
  });

  it('returns appropriately scaled sizes for 16:9 and 9:16', () => {
    const wide = recommendedSizes('16:9');
    const tall = recommendedSizes('9:16');
    expect(wide.panelWidth).toBeGreaterThan(tall.panelWidth);
    expect(wide.headline).toBeGreaterThan(tall.headline);
    expect(wide.panelScale).toBeGreaterThan(tall.panelScale);
    expect(tall.panelWidth).toBeLessThan(PRESET_SIZE['9:16'].width);
    expect(wide.panelWidth).toBeLessThan(PRESET_SIZE['16:9'].width);
  });
});
