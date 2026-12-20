import { PALETTES, RADIUS, SAFE_AREAS, SHADOWS, TYPE_SCALE } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { accentGradient, safeAreaRect, surfaceStyle, typeStyle } from './designTokens';

describe('designTokens CSS helpers', () => {
  it('converts a TypeToken to CSSProperties and applies overrides', () => {
    const token = TYPE_SCALE['16:9'].headline;
    expect(typeStyle(token)).toEqual({
      fontSize: 96,
      lineHeight: 1.05,
      letterSpacing: '-0.035em',
      fontWeight: 700,
      maxWidth: '24ch',
    });

    const overridden = typeStyle(token, { color: '#F5F7FC', fontSize: 104 });
    expect(overridden.fontSize).toBe(104);
    expect(overridden.color).toBe('#F5F7FC');
    expect(overridden.fontWeight).toBe(700);
  });

  it('builds surfaceStyle from palette and elevation level', () => {
    const palette = PALETTES.studioDark;
    const card = surfaceStyle(palette);
    expect(card).toEqual({
      backgroundColor: palette.surface,
      color: palette.text,
      border: `1px solid ${palette.border}`,
      borderRadius: RADIUS.card,
      boxShadow: SHADOWS.card,
    });

    const modal = surfaceStyle(palette, 'modal');
    expect(modal.backgroundColor).toBe(palette.surfaceElevated);
    expect(modal.boxShadow).toBe(SHADOWS.modal);
    expect(modal.borderRadius).toBe(RADIUS.xl);

    const flat = surfaceStyle(palette, 'none');
    expect(flat.boxShadow).toBe('none');
    expect(flat.borderRadius).toBe(RADIUS.none);
  });

  it('creates an accent linear gradient CSSProperties object', () => {
    const palette = PALETTES.midnightIndigo;
    expect(accentGradient(palette)).toEqual({
      backgroundImage: `linear-gradient(135deg, ${palette.accent}, ${palette.accent2})`,
    });
    expect(accentGradient(palette, 90)).toEqual({
      backgroundImage: `linear-gradient(90deg, ${palette.accent}, ${palette.accent2})`,
    });
  });

  it('maps preset safe zones to absolute-positioned CSSProperties', () => {
    const expected = SAFE_AREAS['9:16'].socialUiSafe;
    expect(safeAreaRect('9:16', 'socialUiSafe')).toEqual({
      position: 'absolute',
      left: expected.x,
      top: expected.y,
      width: expected.width,
      height: expected.height,
    });
  });
});
