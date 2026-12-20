import { describe, expect, it } from 'vitest';
import {
  frameForPointerX,
  heroFrameFor,
  pointerRatioForX,
  progressRatioForFrame,
  stepSkimFrame,
} from './skimmerMath';

describe('pointerRatioForX', () => {
  it('maps left edge to 0, right edge to 1, and interior linearly', () => {
    expect(pointerRatioForX(100, 100, 200)).toBe(0);
    expect(pointerRatioForX(150, 100, 200)).toBe(0.25);
    expect(pointerRatioForX(200, 100, 200)).toBe(0.5);
    expect(pointerRatioForX(300, 100, 200)).toBe(1);
  });

  it('clamps outside the bounds', () => {
    expect(pointerRatioForX(50, 100, 200)).toBe(0);
    expect(pointerRatioForX(450, 100, 200)).toBe(1);
  });

  it('is safe for zero width, negative width, and non-finite inputs', () => {
    expect(pointerRatioForX(100, 100, 0)).toBe(0);
    expect(pointerRatioForX(100, 100, -50)).toBe(0);
    expect(pointerRatioForX(Number.NaN, 100, 200)).toBe(0);
    expect(pointerRatioForX(100, Number.NaN, 200)).toBe(0);
    expect(pointerRatioForX(100, 100, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('frameForPointerX', () => {
  it('maps pointer positions cleanly to integer frames in [0, totalFrames - 1]', () => {
    expect(frameForPointerX(0, 0, 160, 60)).toBe(0);
    expect(frameForPointerX(160, 0, 160, 60)).toBe(59);
    expect(frameForPointerX(80, 0, 160, 61)).toBe(30);
    expect(frameForPointerX(48, 0, 160, 60)).toBe(18);
  });

  it('clamps pointer positions outside the target rectangle', () => {
    expect(frameForPointerX(-20, 10, 100, 90)).toBe(0);
    expect(frameForPointerX(250, 10, 100, 90)).toBe(89);
  });

  it('handles zero width, negative width, NaN, and degenerate durations safely', () => {
    expect(frameForPointerX(50, 10, 0, 60)).toBe(0);
    expect(frameForPointerX(50, 10, -100, 60)).toBe(0);
    expect(frameForPointerX(Number.NaN, 10, 100, 60)).toBe(0);
    expect(frameForPointerX(50, Number.POSITIVE_INFINITY, 100, 60)).toBe(0);
    expect(frameForPointerX(50, 10, 100, 1)).toBe(0);
    expect(frameForPointerX(50, 10, 100, 0)).toBe(0);
    expect(frameForPointerX(50, 10, 100, -10)).toBe(0);
    expect(frameForPointerX(50, 10, 100, Number.NaN)).toBe(0);
  });

  it('floors fractional frame counts and never returns -0', () => {
    expect(frameForPointerX(100, 0, 100, 60.9)).toBe(59);
    expect(Object.is(frameForPointerX(0, 0, 100, 60), 0)).toBe(true);
  });
});

describe('heroFrameFor', () => {
  it('picks ~45% into the animation so entrances have revealed', () => {
    expect(heroFrameFor(60)).toBe(27);
    expect(heroFrameFor(90)).toBe(40);
    expect(heroFrameFor(100)).toBe(45);
    expect(heroFrameFor(120)).toBe(54);
  });

  it('handles single-frame, zero, negative, and non-finite durations', () => {
    expect(heroFrameFor(1)).toBe(0);
    expect(heroFrameFor(0)).toBe(0);
    expect(heroFrameFor(-30)).toBe(0);
    expect(heroFrameFor(Number.NaN)).toBe(0);
    expect(heroFrameFor(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('progressRatioForFrame', () => {
  it('converts frame indices to clamped ratios', () => {
    expect(progressRatioForFrame(0, 60)).toBe(0);
    expect(progressRatioForFrame(59, 60)).toBe(1);
    expect(progressRatioForFrame(30, 61)).toBe(0.5);
    expect(progressRatioForFrame(-5, 60)).toBe(0);
    expect(progressRatioForFrame(200, 60)).toBe(1);
    expect(progressRatioForFrame(0, 1)).toBe(0);
    expect(progressRatioForFrame(Number.NaN, 60)).toBe(0);
  });
});

describe('stepSkimFrame', () => {
  it('steps and clamps within [0, totalFrames - 1]', () => {
    expect(stepSkimFrame(10, 1, 60)).toBe(11);
    expect(stepSkimFrame(10, -1, 60)).toBe(9);
    expect(stepSkimFrame(55, 10, 60)).toBe(59);
    expect(stepSkimFrame(3, -10, 60)).toBe(0);
    expect(stepSkimFrame(0, 5, 1)).toBe(0);
    expect(stepSkimFrame(Number.NaN, 5, 60)).toBe(5);
  });
});
