import { describe, expect, it } from 'vitest';
import {
  interpolateRange,
  SPRING_PRESETS,
  seededNoise,
  springProgress,
  springSettleFrames,
  staggerProgress,
  waveOsc,
} from './spring';

describe('springProgress', () => {
  it('is strictly deterministic across arbitrary forward and backward seeks', () => {
    const cfg = { ...SPRING_PRESETS.bouncy, fps: 30, delay: 5, from: 20, to: 180 };
    const frames = [0, 3, 5, 12, 24, 48, 90, 12, 5, 24, 0, 48];
    const first = frames.map((f) => springProgress(f, cfg));
    const reversed = [...frames].reverse().map((f) => springProgress(f, cfg));
    reversed.reverse();
    expect(reversed).toEqual(first);
  });

  it('respects boundary conditions (frame <= delay returns from, large frame approaches to)', () => {
    const cfg = { stiffness: 200, damping: 20, mass: 1, delay: 10, from: 15, to: 115 };
    expect(springProgress(-5, cfg)).toBe(15);
    expect(springProgress(0, cfg)).toBe(15);
    expect(springProgress(10, cfg)).toBe(15);
    expect(springProgress(300, cfg)).toBeCloseTo(115, 5);
  });

  it('overshoots past 1 in the underdamped regime and clamps when requested', () => {
    const underdamped = { stiffness: 300, damping: 12, mass: 1, fps: 30 };
    const samples = Array.from({ length: 90 }, (_, f) => springProgress(f, underdamped));
    expect(Math.max(...samples)).toBeGreaterThan(1.1);

    const clamped = Array.from({ length: 90 }, (_, f) => springProgress(f, { ...underdamped, clamp: true }));
    expect(Math.max(...clamped)).toBeLessThanOrEqual(1);
    expect(Math.min(...clamped)).toBeGreaterThanOrEqual(0);
  });

  it('is strictly monotonic without overshoot in the critically damped regime', () => {
    // zeta = damping / (2 * sqrt(stiffness * mass)) = 20 / (2 * 10) = 1.0
    const critical = { stiffness: 100, damping: 20, mass: 1, fps: 30 };
    let prev = springProgress(0, critical);
    for (let f = 1; f <= 120; f++) {
      const curr = springProgress(f, critical);
      expect(curr).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(curr).toBeLessThanOrEqual(1 + 1e-12);
      prev = curr;
    }
    expect(prev).toBeCloseTo(1, 4);
  });

  it('is strictly monotonic without overshoot in the overdamped regime', () => {
    // zeta = 40 / (2 * 10) = 2.0
    const overdamped = { stiffness: 100, damping: 40, mass: 1, fps: 30 };
    let prev = springProgress(0, overdamped);
    for (let f = 1; f <= 200; f++) {
      const curr = springProgress(f, overdamped);
      expect(curr).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(curr).toBeLessThanOrEqual(1 + 1e-12);
      prev = curr;
    }
    expect(prev).toBeCloseTo(1, 3);
  });

  it('supports initial velocity', () => {
    const still = springProgress(2, { stiffness: 180, damping: 20, mass: 1, velocity: 0 });
    const pushed = springProgress(2, { stiffness: 180, damping: 20, mass: 1, velocity: 8 });
    expect(pushed).toBeGreaterThan(still);
  });

  it('exposes valid SPRING_PRESETS that all converge to 1', () => {
    for (const [name, preset] of Object.entries(SPRING_PRESETS)) {
      const end = springProgress(300, preset);
      expect(end, name).toBeCloseTo(1, 3);
      const settle = springSettleFrames(preset);
      expect(settle, `${name} settle`).toBeGreaterThan(0);
      expect(Math.abs(springProgress(settle, preset) - 1), `${name} settled`).toBeLessThanOrEqual(0.002);
    }
  });
});

describe('springSettleFrames', () => {
  it('accounts for delay and reports longer settle time for bouncy springs than snappy springs', () => {
    const snappy = springSettleFrames(SPRING_PRESETS.snappy);
    const bouncy = springSettleFrames(SPRING_PRESETS.bouncy);
    expect(bouncy).toBeGreaterThan(snappy);
    expect(springSettleFrames({ ...SPRING_PRESETS.snappy, delay: 10 })).toBe(snappy + 10);
  });
});

describe('staggerProgress', () => {
  it('orders forward, reverse, center, and edges properly', () => {
    const base = { count: 5, stagger: 4, fps: 30, ...SPRING_PRESETS.smooth };
    const f = 12;

    // Forward: item 0 leads item 4.
    expect(staggerProgress(f, 0, { ...base, direction: 'forward' })).toBeGreaterThan(
      staggerProgress(f, 4, { ...base, direction: 'forward' }),
    );

    // Reverse: item 4 leads item 0.
    expect(staggerProgress(f, 4, { ...base, direction: 'reverse' })).toBeGreaterThan(
      staggerProgress(f, 0, { ...base, direction: 'reverse' }),
    );

    // Center: middle item (2) leads outer items (0, 4), which are symmetric.
    const centerMid = staggerProgress(f, 2, { ...base, direction: 'center' });
    const centerLeft = staggerProgress(f, 0, { ...base, direction: 'center' });
    const centerRight = staggerProgress(f, 4, { ...base, direction: 'center' });
    expect(centerMid).toBeGreaterThan(centerLeft);
    expect(centerLeft).toBeCloseTo(centerRight, 10);

    // Edges: outer items (0, 4) lead middle item (2), symmetrically.
    const edgeMid = staggerProgress(f, 2, { ...base, direction: 'edges' });
    const edgeLeft = staggerProgress(f, 0, { ...base, direction: 'edges' });
    const edgeRight = staggerProgress(f, 4, { ...base, direction: 'edges' });
    expect(edgeLeft).toBeGreaterThan(edgeMid);
    expect(edgeLeft).toBeCloseTo(edgeRight, 10);
  });

  it('supports duration-based easing mode', () => {
    const opts = { count: 3, stagger: 5, duration: 10, ease: 'easeOut' as const };
    expect(staggerProgress(0, 0, opts)).toBe(0);
    expect(staggerProgress(5, 1, opts)).toBe(0);
    expect(staggerProgress(10, 0, opts)).toBeCloseTo(1, 6);
    expect(staggerProgress(15, 1, opts)).toBeCloseTo(1, 6);
  });
});

describe('interpolateRange', () => {
  it('handles multi-stop interpolation and default clamping', () => {
    expect(interpolateRange(-10, [0, 10, 20], [0, 100, 50])).toBe(0);
    expect(interpolateRange(5, [0, 10, 20], [0, 100, 50])).toBeCloseTo(50, 6);
    expect(interpolateRange(15, [0, 10, 20], [0, 100, 50])).toBeCloseTo(75, 6);
    expect(interpolateRange(30, [0, 10, 20], [0, 100, 50])).toBe(50);
  });

  it('supports extend/identity extrapolation, cubic-bezier, and overshoot easing', () => {
    expect(interpolateRange(15, [0, 10], [0, 100], { extrapolateRight: 'extend' })).toBeCloseTo(150, 6);
    expect(interpolateRange(-5, [0, 10], [0, 100], { extrapolateLeft: 'identity' })).toBe(-5);

    const bezierMid = interpolateRange(5, [0, 10], [0, 100], { ease: { bezier: [0.22, 1, 0.36, 1] } });
    expect(bezierMid).toBeGreaterThan(70);

    const backSamples = Array.from({ length: 41 }, (_, i) =>
      interpolateRange(i, [0, 40], [0, 100], { ease: 'backOut' }),
    );
    expect(Math.max(...backSamples)).toBeGreaterThan(105);
  });

  it('rejects mismatched or short ranges', () => {
    expect(() => interpolateRange(0, [0], [0])).toThrow();
    expect(() => interpolateRange(0, [0, 10], [0])).toThrow();
  });
});

describe('seededNoise', () => {
  it('is deterministic and stays in [0, 1)', () => {
    for (let i = 0; i < 50; i++) {
      const a = seededNoise(42, i);
      const b = seededNoise(42, i);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
    expect(seededNoise(1, 0)).not.toBe(seededNoise(2, 0));
    expect(seededNoise(1, 0)).not.toBe(seededNoise(1, 1));
  });
});

describe('waveOsc', () => {
  it('computes pure sine, triangle, and bounce oscillations', () => {
    // At 30fps, 1Hz: frame 0 -> 0, frame 7.5 -> peak, frame 15 -> 0, frame 22.5 -> trough.
    expect(waveOsc(0, 30, 1)).toBeCloseTo(0, 6);
    expect(waveOsc(7.5, 30, 1)).toBeCloseTo(1, 6);
    expect(waveOsc(15, 30, 1)).toBeCloseTo(0, 6);
    expect(waveOsc(22.5, 30, 1)).toBeCloseTo(-1, 6);

    expect(waveOsc(0, 30, 1, 0, 'triangle')).toBeCloseTo(0, 6);
    expect(waveOsc(7.5, 30, 1, 0, 'triangle')).toBeCloseTo(1, 6);
    expect(waveOsc(15, 30, 1, 0, 'triangle')).toBeCloseTo(0, 6);
    expect(waveOsc(22.5, 30, 1, 0, 'triangle')).toBeCloseTo(-1, 6);

    expect(waveOsc(22.5, 30, 1, 0, 'bounce')).toBeCloseTo(1, 6);
    expect(waveOsc(15, 30, 1, 0, 'bounce')).toBeCloseTo(0, 6);
  });
});
