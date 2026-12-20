import { describe, expect, it } from 'vitest';
import {
  activeBoundingBox,
  analyzeSequence,
  contrastStd,
  dominantColors,
  edgeClipRatio,
  edgeDensity,
  meanLuminance,
  motionDelta,
  paletteSimilarity,
  type RgbImage,
  visualSimilarity,
} from './metrics';

type Rgb = readonly [number, number, number];

function solid(width: number, height: number, color: Rgb): RgbImage {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const o = i * 3;
    data[o] = color[0];
    data[o + 1] = color[1];
    data[o + 2] = color[2];
  }
  return { width, height, data };
}

function drawRect(img: RgbImage, x0: number, y0: number, w: number, h: number, color: Rgb): RgbImage {
  const data = new Uint8Array(img.data);
  const xEnd = Math.min(img.width, x0 + w);
  const yEnd = Math.min(img.height, y0 + h);
  for (let y = Math.max(0, y0); y < yEnd; y++) {
    for (let x = Math.max(0, x0); x < xEnd; x++) {
      const o = (y * img.width + x) * 3;
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
    }
  }
  return { width: img.width, height: img.height, data };
}

describe('critique metrics', () => {
  it('detects blank flat frames with zero contrast, edges, and active area', () => {
    const black = solid(160, 90, [0, 0, 0]);
    expect(meanLuminance(black)).toBe(0);
    expect(contrastStd(black)).toBe(0);
    expect(edgeDensity(black)).toBe(0);
    expect(activeBoundingBox(black).areaFraction).toBe(0);
    expect(edgeClipRatio(black)).toBe(0);

    const white = solid(160, 90, [255, 255, 255]);
    expect(meanLuminance(white)).toBeCloseTo(1, 3);
    expect(contrastStd(white)).toBe(0);
    expect(edgeClipRatio(white)).toBe(0);

    const [analyzed] = analyzeSequence([{ frame: 0, ...black }]);
    expect(analyzed?.blank).toBe(true);
  });

  it('measures a tiny centered box with small active bounding box and zero edge clipping', () => {
    const bg = solid(200, 100, [16, 20, 32]);
    const tiny = drawRect(bg, 90, 40, 20, 20, [248, 250, 252]);
    const box = activeBoundingBox(tiny);
    expect(box.widthFraction).toBeCloseTo(0.1, 2);
    expect(box.heightFraction).toBeCloseTo(0.2, 2);
    expect(box.areaFraction).toBeCloseTo(0.02, 2);
    expect(box.centerX).toBeCloseTo(0.5, 2);
    expect(box.centerY).toBeCloseTo(0.5, 2);
    expect(edgeClipRatio(tiny)).toBe(0);
    expect(edgeDensity(tiny)).toBeGreaterThan(0.005);
    expect(contrastStd(tiny)).toBeGreaterThan(0.05);
  });

  it('detects clipped elements touching the outer 1% border', () => {
    const bg = solid(200, 100, [15, 23, 42]);
    const clipped = drawRect(bg, 0, 10, 40, 80, [255, 255, 255]);
    expect(edgeClipRatio(clipped)).toBeGreaterThan(0.08);

    const padded = drawRect(bg, 20, 15, 160, 70, [255, 255, 255]);
    expect(edgeClipRatio(padded)).toBe(0);
  });

  it('extracts dominant colors and scores palette similarity accurately', () => {
    const darkOrange = drawRect(solid(100, 100, [16, 32, 64]), 20, 20, 60, 40, [240, 120, 20]);
    const paletteA = dominantColors(darkOrange, 5);
    expect(paletteA.length).toBeGreaterThanOrEqual(2);
    expect(paletteA[0]?.ratio).toBeGreaterThan(0.5);

    const identical = paletteSimilarity(paletteA, paletteA);
    expect(identical).toBe(1);

    const lightGreen = drawRect(solid(100, 100, [245, 248, 250]), 20, 20, 60, 40, [20, 200, 80]);
    const paletteB = dominantColors(lightGreen, 5);
    expect(paletteSimilarity(paletteA, paletteB)).toBeLessThan(0.5);
  });

  it('distinguishes static frames from animated sequences via motionDelta', () => {
    const frame0 = drawRect(solid(160, 90, [16, 24, 40]), 20, 20, 40, 40, [56, 189, 248]);
    const frame1 = drawRect(solid(160, 90, [16, 24, 40]), 20, 20, 40, 40, [56, 189, 248]);
    const frame2 = drawRect(solid(160, 90, [16, 24, 40]), 90, 20, 40, 40, [56, 189, 248]);

    expect(motionDelta(frame0, frame1)).toBe(0);
    expect(motionDelta(frame1, frame2)).toBeGreaterThan(0.05);

    const results = analyzeSequence([
      { frame: 0, ...frame0 },
      { frame: 15, ...frame1 },
      { frame: 30, ...frame2 },
    ]);
    expect(results[0]?.motionDeltaFromPrev).toBeUndefined();
    expect(results[1]?.motionDeltaFromPrev).toBe(0);
    expect(results[2]?.motionDeltaFromPrev).toBeGreaterThan(0.05);
  });

  it('computes high visualSimilarity for identical frames and low score for inverted frames', () => {
    const base = drawRect(solid(160, 90, [20, 30, 50]), 30, 15, 100, 60, [250, 204, 21]);
    const same = visualSimilarity(base, base);
    expect(same.score).toBe(1);
    expect(same.luminanceMae).toBe(0);
    expect(same.correlation).toBe(1);
    expect(same.paletteSimilarity).toBe(1);

    const inverted = drawRect(solid(160, 90, [235, 225, 205]), 30, 15, 100, 60, [5, 51, 234]);
    const diff = visualSimilarity(base, inverted);
    expect(diff.score).toBeLessThan(0.35);
    expect(diff.correlation).toBeLessThan(0.1);
  });

  it('attaches referenceMetrics when analyzing a sequence with reference frames', () => {
    const remake = drawRect(solid(200, 100, [16, 24, 40]), 80, 35, 40, 30, [248, 250, 252]);
    const refFullBleed = drawRect(solid(200, 100, [16, 24, 40]), 0, 10, 40, 80, [248, 250, 252]);

    const [withoutRef] = analyzeSequence([{ frame: 0, ...remake }]);
    expect(withoutRef?.reference).toBeUndefined();

    const [withRef] = analyzeSequence([{ frame: 0, ...remake }], [refFullBleed]);
    expect(withRef?.reference?.referenceMetrics).toEqual({
      areaRatio: activeBoundingBox(refFullBleed).areaFraction,
      edgeClipRatio: edgeClipRatio(refFullBleed),
      meanLuminance: meanLuminance(refFullBleed),
    });
    expect(withRef?.reference?.referenceMetrics?.edgeClipRatio).toBeGreaterThan(0.08);
    expect(withRef?.reference?.referenceMetrics?.areaRatio).toBeCloseTo(0.16, 2);
  });
});
