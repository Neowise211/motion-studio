import { describe, expect, it } from 'vitest';
import {
  clamp,
  evalDampedOscillation,
  lerpHexColor,
  progressInRange,
  remap,
  sampleArcPoints,
  sampleColorRamp,
  sampleCubicBezierPoint,
  seededNoise1D,
  seededPrng,
  staggerProgress,
} from './motionMath';

describe('clamp', () => {
  it('clamps values inside [min, max]', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('swaps inverted bounds and never returns NaN', () => {
    expect(clamp(5, 10, 0)).toBe(5);
    expect(clamp(-2, 10, 0)).toBe(0);
    expect(clamp(20, 10, 0)).toBe(10);
    expect(Number.isNaN(clamp(Number.NaN, 0, 10))).toBe(false);
    expect(clamp(Number.NaN, 2, 8)).toBe(2);
    expect(Number.isNaN(clamp(Number.NaN, Number.NaN, Number.NaN))).toBe(false);
    expect(clamp(Number.NaN, Number.NEGATIVE_INFINITY, 10)).toBe(0);
  });
});

describe('remap', () => {
  it('maps values linearly with optional clamping', () => {
    expect(remap(5, 0, 10, 0, 100)).toBe(50);
    expect(remap(15, 0, 10, 0, 100)).toBe(150);
    expect(remap(15, 0, 10, 0, 100, true)).toBe(100);
    expect(remap(-5, 0, 10, 0, 100, true)).toBe(0);
  });

  it('handles inverted input and output ranges', () => {
    expect(remap(2, 10, 0, 0, 100)).toBeCloseTo(80, 10);
    expect(remap(0.25, 0, 1, 100, 0)).toBe(75);
    expect(remap(2, 0, 1, 100, 0, true)).toBe(0);
    expect(remap(-1, 0, 1, 100, 0, true)).toBe(100);
  });

  it('handles zero-width input range and NaN safely without returning NaN', () => {
    expect(remap(4, 5, 5, 10, 20)).toBe(10);
    expect(remap(5, 5, 5, 10, 20)).toBe(20);
    expect(remap(6, 5, 5, 10, 20)).toBe(20);
    expect(Number.isNaN(remap(Number.NaN, 0, 10, 3, 9))).toBe(false);
    expect(remap(Number.NaN, 0, 10, 3, 9)).toBe(3);
    expect(Number.isNaN(remap(5, Number.NaN, 10, 3, 9))).toBe(false);
    expect(Number.isNaN(remap(5, 0, 10, Number.NaN, 9))).toBe(false);
    expect(Number.isNaN(remap(5, 0, 10, 3, Number.POSITIVE_INFINITY))).toBe(false);
  });
});

describe('progressInRange', () => {
  it('returns clamped progress in [0, 1]', () => {
    expect(progressInRange(5, 10, 20)).toBe(0);
    expect(progressInRange(10, 10, 20)).toBe(0);
    expect(progressInRange(20, 10, 20)).toBe(0.5);
    expect(progressInRange(30, 10, 20)).toBe(1);
    expect(progressInRange(99, 10, 20)).toBe(1);
  });

  it('handles zero, negative, infinite, and NaN durations safely', () => {
    expect(progressInRange(9, 10, 0)).toBe(0);
    expect(progressInRange(10, 10, 0)).toBe(1);
    expect(progressInRange(11, 10, 0)).toBe(1);
    expect(progressInRange(9, 10, -10)).toBe(0);
    expect(progressInRange(10, 10, -10)).toBe(1);
    expect(progressInRange(10, 10, Number.POSITIVE_INFINITY)).toBe(0);
    expect(progressInRange(Number.NaN, 10, 20)).toBe(0);
    expect(progressInRange(10, Number.NaN, 20)).toBe(0);
    expect(progressInRange(10, 10, Number.NaN)).toBe(0);
  });
});

describe('staggerProgress', () => {
  const base = { startFrame: 10, itemDuration: 10, staggerFrames: 5 };

  it('supports forward ordering (default)', () => {
    expect(staggerProgress(15, 0, 4, base)).toBe(0.5);
    expect(staggerProgress(15, 1, 4, base)).toBe(0);
    expect(staggerProgress(20, 1, 4, base)).toBe(0.5);
    expect(staggerProgress(25, 3, 4, base)).toBe(0);
    expect(staggerProgress(30, 3, 4, base)).toBe(0.5);
    expect(staggerProgress(35, 3, 4, base)).toBe(1);
  });

  it('supports reverse ordering', () => {
    const opts = { ...base, mode: 'reverse' as const };
    expect(staggerProgress(15, 3, 4, opts)).toBe(0.5);
    expect(staggerProgress(15, 0, 4, opts)).toBe(0);
    expect(staggerProgress(25, 0, 4, opts)).toBe(0);
    expect(staggerProgress(30, 0, 4, opts)).toBe(0.5);
  });

  it('supports centerOut ordering for odd and even counts', () => {
    const opts = { ...base, mode: 'centerOut' as const };
    // Odd count = 5 -> steps: [2, 1, 0, 1, 2]
    expect(staggerProgress(15, 2, 5, opts)).toBe(0.5);
    expect(staggerProgress(15, 1, 5, opts)).toBe(0);
    expect(staggerProgress(15, 3, 5, opts)).toBe(0);
    expect(staggerProgress(20, 1, 5, opts)).toBe(0.5);
    expect(staggerProgress(20, 3, 5, opts)).toBe(0.5);
    expect(staggerProgress(25, 0, 5, opts)).toBe(0.5);
    expect(staggerProgress(25, 4, 5, opts)).toBe(0.5);

    // Even count = 4 -> steps: [1, 0, 0, 1]
    expect(staggerProgress(15, 1, 4, opts)).toBe(0.5);
    expect(staggerProgress(15, 2, 4, opts)).toBe(0.5);
    expect(staggerProgress(15, 0, 4, opts)).toBe(0);
    expect(staggerProgress(15, 3, 4, opts)).toBe(0);
    expect(staggerProgress(20, 0, 4, opts)).toBe(0.5);
    expect(staggerProgress(20, 3, 4, opts)).toBe(0.5);
  });

  it('handles edge counts, out-of-range indices, and zero duration', () => {
    expect(staggerProgress(15, 0, 1, base)).toBe(0.5);
    expect(staggerProgress(15, 0, 0, base)).toBe(0.5);
    expect(staggerProgress(15, -5, 4, base)).toBe(0.5);
    expect(staggerProgress(30, 99, 4, base)).toBe(0.5);
    expect(staggerProgress(10, 0, 3, { startFrame: 10, itemDuration: 0, staggerFrames: 5 })).toBe(1);
    expect(staggerProgress(14, 1, 3, { startFrame: 10, itemDuration: 0, staggerFrames: 5 })).toBe(0);
    expect(staggerProgress(15, 1, 3, { startFrame: 10, itemDuration: 0, staggerFrames: 5 })).toBe(1);
  });
});

describe('seededPrng', () => {
  it('is deterministic for identical seeds and distinct across seeds', () => {
    const a = seededPrng(42);
    const b = seededPrng(42);
    const c = seededPrng(43);
    const seqA = Array.from({ length: 16 }, () => a());
    const seqB = Array.from({ length: 16 }, () => b());
    const seqC = Array.from({ length: 16 }, () => c());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('handles negative, float, and non-finite seeds deterministically', () => {
    const a = seededPrng(-123.7);
    const b = seededPrng(-123);
    expect(a()).toBe(b());

    const nanA = seededPrng(Number.NaN);
    const zero = seededPrng(0);
    expect(nanA()).toBe(zero());
  });
});

describe('seededNoise1D', () => {
  it('is deterministic, bounded in [-1, 1], and varies with seed', () => {
    const samples = Array.from({ length: 200 }, (_, i) => seededNoise1D(i * 0.17 - 10, 7));
    for (const v of samples) {
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(seededNoise1D(3.25, 7)).toBe(seededNoise1D(3.25, 7));
    expect(seededNoise1D(3.25, 7)).not.toBe(seededNoise1D(3.25, 99));
  });

  it('is smooth across grid boundaries and safe for non-finite inputs', () => {
    let maxStep = 0;
    let prev = seededNoise1D(-2, 11);
    for (let i = 1; i <= 400; i++) {
      const curr = seededNoise1D(-2 + i * 0.01, 11);
      maxStep = Math.max(maxStep, Math.abs(curr - prev));
      prev = curr;
    }
    expect(maxStep).toBeLessThan(0.05);
    expect(seededNoise1D(Number.NaN, 1)).toBe(0);
    expect(seededNoise1D(Number.POSITIVE_INFINITY, 1)).toBe(0);
  });
});

describe('lerpHexColor', () => {
  it('supports 3-digit and 6-digit hex strings with or without #', () => {
    expect(lerpHexColor('#f00', '#00f', 0)).toBe('#ff0000');
    expect(lerpHexColor('#f00', '#00f', 1)).toBe('#0000ff');
    expect(lerpHexColor('000', 'FFF', 0)).toBe('#000000');
    expect(lerpHexColor('000', 'FFF', 1)).toBe('#ffffff');
    expect(lerpHexColor('#123456', '#abcdef', -2)).toBe('#123456');
    expect(lerpHexColor('#123456', '#abcdef', 3)).toBe('#abcdef');
  });

  it('performs gamma-aware linear RGB interpolation', () => {
    // Midpoint between black and white in linear light is ~0.5^(1/2.4) => sRGB ~0.7354 => 188 (#bcbcbc)
    expect(lerpHexColor('#000000', '#ffffff', 0.5)).toBe('#bcbcbc');
    // Red -> Blue midpoint should have equal R and B brighter than naive sRGB #800080
    expect(lerpHexColor('#ff0000', '#0000ff', 0.5)).toBe('#bc00bc');
  });

  it('falls back safely on invalid hex or NaN t', () => {
    expect(lerpHexColor('invalid', '#ffffff', 0)).toBe('#000000');
    expect(lerpHexColor('#112233', '#ffffff', Number.NaN)).toBe('#112233');
  });
});

describe('sampleColorRamp', () => {
  it('samples multi-stop gradients accurately across [0, 1]', () => {
    const ramp = ['#000', '#ff0000', '#fff'];
    expect(sampleColorRamp(ramp, -1)).toBe('#000000');
    expect(sampleColorRamp(ramp, 0)).toBe('#000000');
    expect(sampleColorRamp(ramp, 0.5)).toBe('#ff0000');
    expect(sampleColorRamp(ramp, 1)).toBe('#ffffff');
    expect(sampleColorRamp(ramp, 2)).toBe('#ffffff');
    expect(sampleColorRamp(ramp, 0.25)).toBe(lerpHexColor('#000', '#ff0000', 0.5));
    expect(sampleColorRamp(ramp, 0.75)).toBe(lerpHexColor('#ff0000', '#fff', 0.5));
  });

  it('handles empty, single-stop, and NaN inputs safely', () => {
    expect(sampleColorRamp([], 0.5)).toBe('#000000');
    expect(sampleColorRamp(['#f0a'], 0.5)).toBe('#ff00aa');
    expect(sampleColorRamp(['#112233', '#445566'], Number.NaN)).toBe('#112233');
  });
});

describe('evalDampedOscillation', () => {
  it('starts at 0 for t <= 0 and settles to 1 across damping regimes', () => {
    const underdamped = { damping: 6, stiffness: 180, mass: 1 };
    const critical = { damping: 2 * Math.sqrt(180), stiffness: 180, mass: 1 };
    const overdamped = { damping: 50, stiffness: 180, mass: 1 };

    for (const params of [underdamped, critical, overdamped]) {
      expect(evalDampedOscillation(-0.5, params)).toBe(0);
      expect(evalDampedOscillation(0, params)).toBe(0);
      expect(evalDampedOscillation(5, params)).toBeCloseTo(1, 3);
      expect(evalDampedOscillation(Number.POSITIVE_INFINITY, params)).toBe(1);
    }
  });

  it('overshoots for underdamped and does not overshoot for critical/overdamped with zero initial velocity', () => {
    const underdamped = { damping: 6, stiffness: 180, mass: 1 };
    const critical = { damping: 2 * Math.sqrt(180), stiffness: 180, mass: 1 };
    const overdamped = { damping: 50, stiffness: 180, mass: 1 };

    const underPeak = Math.max(
      ...Array.from({ length: 200 }, (_, i) => evalDampedOscillation(i * 0.01, underdamped)),
    );
    const critPeak = Math.max(
      ...Array.from({ length: 200 }, (_, i) => evalDampedOscillation(i * 0.01, critical)),
    );
    const overPeak = Math.max(
      ...Array.from({ length: 200 }, (_, i) => evalDampedOscillation(i * 0.01, overdamped)),
    );

    expect(underPeak).toBeGreaterThan(1.1);
    expect(critPeak).toBeLessThanOrEqual(1 + 1e-6);
    expect(overPeak).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('honors initialVelocity and handles degenerate parameters without NaN', () => {
    const withVel = evalDampedOscillation(0.01, {
      damping: 10,
      stiffness: 100,
      mass: 1,
      initialVelocity: 20,
    });
    const noVel = evalDampedOscillation(0.01, { damping: 10, stiffness: 100, mass: 1 });
    expect(withVel).toBeGreaterThan(noVel);

    // Zero stiffness & zero damping: pure drift
    expect(evalDampedOscillation(2, { damping: 0, stiffness: 0, mass: 1, initialVelocity: 3 })).toBe(6);
    // Zero stiffness with viscous damping
    expect(evalDampedOscillation(1, { damping: 2, stiffness: 0, mass: 1, initialVelocity: 4 })).toBeCloseTo(
      2 * (1 - Math.exp(-2)),
      10,
    );
    // Invalid / NaN inputs
    expect(evalDampedOscillation(Number.NaN, { damping: 10, stiffness: 100, mass: 1 })).toBe(0);
    expect(Number.isFinite(evalDampedOscillation(0.5, { damping: 0, stiffness: 100, mass: 0 }))).toBe(true);
    // High overdamping numerical stability
    const stiffOver = evalDampedOscillation(100, { damping: 10000, stiffness: 100, mass: 1 });
    expect(stiffOver).toBeGreaterThan(0);
    expect(stiffOver).toBeLessThanOrEqual(1);
    expect(Number.isFinite(stiffOver)).toBe(true);
  });
});

describe('sampleCubicBezierPoint', () => {
  it('matches endpoints and midpoint of a symmetric cubic Bezier', () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 0, y: 100 };
    const p2 = { x: 100, y: 100 };
    const p3 = { x: 100, y: 0 };

    expect(sampleCubicBezierPoint(p0, p1, p2, p3, 0)).toEqual(p0);
    expect(sampleCubicBezierPoint(p0, p1, p2, p3, 1)).toEqual(p3);
    expect(sampleCubicBezierPoint(p0, p1, p2, p3, 0.5)).toEqual({ x: 50, y: 75 });
    expect(sampleCubicBezierPoint(p0, p1, p2, p3, -1)).toEqual(p0);
    expect(sampleCubicBezierPoint(p0, p1, p2, p3, 2)).toEqual(p3);
    expect(sampleCubicBezierPoint(p0, p1, p2, p3, Number.NaN)).toEqual(p0);
  });
});

describe('sampleArcPoints', () => {
  it('samples evenly spaced points along a circular arc', () => {
    const pts = sampleArcPoints(10, 20, 100, 0, 180, 5);
    expect(pts).toHaveLength(5);
    expect(pts[0]?.x).toBeCloseTo(110, 8);
    expect(pts[0]?.y).toBeCloseTo(20, 8);
    expect(pts[2]?.x).toBeCloseTo(10, 8);
    expect(pts[2]?.y).toBeCloseTo(120, 8);
    expect(pts[4]?.x).toBeCloseTo(-90, 8);
    expect(pts[4]?.y).toBeCloseTo(20, 8);
    for (const pt of pts) {
      const dist = Math.hypot(pt.x - 10, pt.y - 20);
      expect(dist).toBeCloseTo(100, 8);
    }
  });

  it('handles 0, 1, negative steps, and negative radius safely', () => {
    expect(sampleArcPoints(0, 0, 50, 0, 90, 0)).toEqual([]);
    expect(sampleArcPoints(0, 0, 50, 0, 90, -3)).toEqual([]);
    expect(sampleArcPoints(0, 0, 50, 0, 90, Number.NaN)).toEqual([]);
    const single = sampleArcPoints(0, 0, 50, 90, 180, 1);
    expect(single).toHaveLength(1);
    expect(single[0]?.x).toBeCloseTo(0, 8);
    expect(single[0]?.y).toBeCloseTo(50, 8);
    const zeroR = sampleArcPoints(5, 6, -10, 0, 180, 3);
    for (const pt of zeroR) {
      expect(pt).toEqual({ x: 5, y: 6 });
    }
  });
});
