import { type Easing, EasingSchema, type Key, keysValueAt } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  BEZIER_X_MAX,
  BEZIER_X_MIN,
  BEZIER_Y_MAX,
  BEZIER_Y_MIN,
  clampBezier,
  EASING_PRESETS,
  easingLabel,
  easingsEqual,
  easingToBezier,
  evalEasing,
  findPresetForEasing,
  isOvershootEasing,
  sampleEasingBounds,
  sampleEasingPath,
  sampleKeySegmentBounds,
  sampleKeySegmentPath,
} from './easingPresets';

describe('easingPresets', () => {
  it('contains all 9 curated presets with valid @motion-studio/core Easing values', () => {
    expect(EASING_PRESETS.map((p) => p.label)).toEqual([
      'Linear',
      'Hold',
      'Smooth Out',
      'Smooth In-Out',
      'Snappy Expo',
      'Anticipate',
      'Overshoot Back',
      'Elastic Ring',
      'Bounce Land',
    ]);
    for (const preset of EASING_PRESETS) {
      expect(EasingSchema.safeParse(preset.easing).success).toBe(true);
      const [x1, y1, x2, y2] = preset.bezier;
      expect(x1).toBeGreaterThanOrEqual(BEZIER_X_MIN);
      expect(x1).toBeLessThanOrEqual(BEZIER_X_MAX);
      expect(x2).toBeGreaterThanOrEqual(BEZIER_X_MIN);
      expect(x2).toBeLessThanOrEqual(BEZIER_X_MAX);
      expect(y1).toBeGreaterThanOrEqual(BEZIER_Y_MIN);
      expect(y1).toBeLessThanOrEqual(BEZIER_Y_MAX);
      expect(y2).toBeGreaterThanOrEqual(BEZIER_Y_MIN);
      expect(y2).toBeLessThanOrEqual(BEZIER_Y_MAX);
    }
  });

  it('matches @motion-studio/core keysValueAt exactly for named and bezier easings', () => {
    const cases: readonly Easing[] = [
      'linear',
      'easeIn',
      'easeOut',
      'easeInOut',
      'backOut',
      'backIn',
      'elasticOut',
      'bounceOut',
      { bezier: [0.16, 1, 0.3, 1] },
    ];
    for (const ease of cases) {
      const keys: Key[] = [
        { at: 0, value: 0, ease },
        { at: 100, value: 1, ease: 'linear' },
      ];
      for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        expect(evalEasing(ease, t)).toBeCloseTo(keysValueAt(keys, 0, t * 100), 6);
      }
    }
  });

  it('evaluates hold as a flat 0 step across [0, 1]', () => {
    expect(evalEasing('hold', 0)).toBe(0);
    expect(evalEasing('hold', 0.5)).toBe(0);
    expect(evalEasing('hold', 0.99)).toBe(0);
    expect(evalEasing('hold', 1)).toBe(0);
  });

  it('clamps bezier control points to x in [0,1] and y in [-0.6, 1.6]', () => {
    expect(clampBezier([-0.5, -2.5, 1.8, 3.2], 2)).toEqual([0, -0.6, 1, 1.6]);
    expect(clampBezier([0.2345, 1.2345, 0.7777, -0.1111], 2)).toEqual([0.23, 1.23, 0.78, -0.11]);
  });

  it('detects overshoot easings and samples accurate bounds', () => {
    expect(isOvershootEasing('linear')).toBe(false);
    expect(isOvershootEasing('easeOut')).toBe(false);
    expect(isOvershootEasing('bounceOut')).toBe(false);
    expect(isOvershootEasing('backOut')).toBe(true);
    expect(isOvershootEasing('backIn')).toBe(true);
    expect(isOvershootEasing('elasticOut')).toBe(true);
    expect(isOvershootEasing({ bezier: [0.34, 1.56, 0.64, 1] })).toBe(true);

    expect(sampleEasingBounds('backOut').max).toBeGreaterThan(1.05);
    expect(sampleEasingBounds('backIn').min).toBeLessThan(-0.05);
  });

  it('matches presets, compares easings, and formats labels', () => {
    expect(easingsEqual('easeOut', 'easeOut')).toBe(true);
    expect(easingsEqual('easeOut', 'easeIn')).toBe(false);
    expect(easingsEqual({ bezier: [0.16, 1, 0.3, 1] }, { bezier: [0.1604, 1, 0.3, 1] })).toBe(true);
    expect(findPresetForEasing({ bezier: [0.16, 1, 0.3, 1] })?.id).toBe('snappyExpo');
    expect(easingLabel('backOut')).toBe('Overshoot Back');
    expect(easingLabel('easeIn')).toBe('Ease In');
    expect(easingLabel({ bezier: [0.2, 0.8, 0.4, 1.2] })).toBe('Bezier (0.2, 0.8, 0.4, 1.2)');
    expect(easingToBezier({ bezier: [0.2, 0.8, 0.4, 1.2] })).toEqual([0.2, 0.8, 0.4, 1.2]);
  });

  it('generates clean SVG paths for linear, hold, and sampled overshoot curves', () => {
    const linearPath = sampleEasingPath('linear', { width: 100, height: 50 });
    expect(linearPath).toBe('M 0 50 L 100 0');

    const holdPath = sampleEasingPath('hold', { width: 100, height: 50 });
    expect(holdPath).toBe('M 0 50 L 100 50 L 100 0');

    const backPath = sampleEasingPath('backOut', { width: 100, height: 100, minY: 0, maxY: 1, samples: 20 });
    expect(backPath.startsWith('M 0 100')).toBe(true);
    expect(backPath.endsWith('100 0')).toBe(true);
    expect(backPath.split('L').length).toBe(21);
  });

  it('samples keyframe segments and bounds including overshoot', () => {
    const a: Key = { at: 0, value: 0, ease: 'backOut' };
    const b: Key = { at: 30, value: 100, ease: 'linear' };
    const segBounds = sampleKeySegmentBounds(a, b, 60);
    expect(segBounds.min).toBe(0);
    expect(segBounds.max).toBeGreaterThan(105);

    const segPath = sampleKeySegmentPath(
      a,
      b,
      (f) => f * 2,
      (v) => 150 - v,
      24,
    );
    expect(segPath.startsWith('M 0 150')).toBe(true);
    expect(segPath.endsWith('60 50')).toBe(true);

    const holdSegPath = sampleKeySegmentPath(
      { at: 10, value: 20, ease: 'hold' },
      { at: 40, value: 80, ease: 'linear' },
      (f) => f,
      (v) => v,
    );
    expect(holdSegPath).toBe('M 10 20 L 40 20 L 40 80');
  });
});
