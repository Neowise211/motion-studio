import { describe, expect, it } from 'vitest';
import { buildStillFilename, computeAspectCropBox } from './thumbnailCrop';

describe('computeAspectCropBox', () => {
  it('returns the full frame when source matches target aspect', () => {
    expect(computeAspectCropBox(1920, 1080, '16:9')).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      xPct: 0,
      yPct: 0,
      widthPct: 100,
      heightPct: 100,
      targetAspect: '16:9',
    });
  });

  it('centers narrower crops inside a 16:9 landscape frame', () => {
    expect(computeAspectCropBox(1920, 1080, '1:1')).toEqual({
      x: 420,
      y: 0,
      width: 1080,
      height: 1080,
      xPct: 21.875,
      yPct: 0,
      widthPct: 56.25,
      heightPct: 100,
      targetAspect: '1:1',
    });

    expect(computeAspectCropBox(1920, 1080, '4:5')).toEqual({
      x: 528,
      y: 0,
      width: 864,
      height: 1080,
      xPct: 27.5,
      yPct: 0,
      widthPct: 45,
      heightPct: 100,
      targetAspect: '4:5',
    });

    expect(computeAspectCropBox(1920, 1080, '9:16')).toEqual({
      x: 656,
      y: 0,
      width: 608,
      height: 1080,
      xPct: 34.167,
      yPct: 0,
      widthPct: 31.667,
      heightPct: 100,
      targetAspect: '9:16',
    });

    expect(computeAspectCropBox(1920, 1080, '4:3')).toEqual({
      x: 240,
      y: 0,
      width: 1440,
      height: 1080,
      xPct: 12.5,
      yPct: 0,
      widthPct: 75,
      heightPct: 100,
      targetAspect: '4:3',
    });
  });

  it('centers wider crops inside a 9:16 portrait frame', () => {
    expect(computeAspectCropBox(1080, 1920, '1:1')).toEqual({
      x: 0,
      y: 420,
      width: 1080,
      height: 1080,
      xPct: 0,
      yPct: 21.875,
      widthPct: 100,
      heightPct: 56.25,
      targetAspect: '1:1',
    });

    expect(computeAspectCropBox(1080, 1920, '16:9')).toEqual({
      x: 0,
      y: 656,
      width: 1080,
      height: 608,
      xPct: 0,
      yPct: 34.167,
      widthPct: 100,
      heightPct: 31.667,
      targetAspect: '16:9',
    });
  });

  it('shifts deterministically with focal points and clamps to frame bounds', () => {
    const left = computeAspectCropBox(1920, 1080, '1:1', 0, 0.5);
    expect(left.x).toBe(0);
    expect(left.width).toBe(1080);

    const right = computeAspectCropBox(1920, 1080, '1:1', 1, 0.5);
    expect(right.x).toBe(840);
    expect(right.x + right.width).toBe(1920);

    const clampedOut = computeAspectCropBox(1920, 1080, '1:1', 5, -2);
    expect(clampedOut.x).toBe(840);
    expect(clampedOut.y).toBe(0);

    const top = computeAspectCropBox(1080, 1920, '1:1', 0.5, 0);
    expect(top.y).toBe(0);

    const bottom = computeAspectCropBox(1080, 1920, '1:1', 0.5, 1);
    expect(bottom.y).toBe(840);
    expect(bottom.y + bottom.height).toBe(1920);

    const nonFinite = computeAspectCropBox(1920, 1080, '1:1', Number.NaN, Number.POSITIVE_INFINITY);
    expect(nonFinite).toEqual(computeAspectCropBox(1920, 1080, '1:1', 0.5, 0.5));
  });

  it('throws on invalid non-positive or non-finite source dimensions', () => {
    expect(() => computeAspectCropBox(0, 1080, '1:1')).toThrow(RangeError);
    expect(() => computeAspectCropBox(1920, -10, '1:1')).toThrow(RangeError);
    expect(() => computeAspectCropBox(Number.NaN, 1080, '1:1')).toThrow(RangeError);
  });
});

describe('buildStillFilename', () => {
  it('formats a clean lowercase slug with frame and mm/ss timestamp', () => {
    expect(buildStillFilename('Sample Launch Video', 150, 30)).toBe('sample-launch-video-f150-00m05s.png');
    expect(buildStillFilename('Café Demo: 2026!', 3750, 30)).toBe('cafe-demo-2026-f3750-02m05s.png');
  });

  it('strips path traversal and unsafe filename characters', () => {
    const names = [
      '../../etc/passwd',
      '..\\windows\\system32\\cmd',
      'alpha/beta\0gamma',
      'a..b..c',
      '   ../secret/../clip.mp4  ',
    ];
    for (const raw of names) {
      const file = buildStillFilename(raw, 45, 30);
      expect(file).toMatch(/^[a-z0-9-]+-f45-00m01s\.png$/);
      expect(file).not.toContain('..');
      expect(file).not.toContain('/');
      expect(file).not.toContain('\\');
      expect(file).not.toContain('\0');
    }
    expect(buildStillFilename('../../etc/passwd', 0, 30)).toBe('etc-passwd-f0-00m00s.png');
  });

  it('falls back to "still" when sanitization leaves nothing', () => {
    expect(buildStillFilename('...///\\\\..', 1800, 30)).toBe('still-f1800-01m00s.png');
    expect(buildStillFilename('   ', 0, 30)).toBe('still-f0-00m00s.png');
  });

  it('truncates long names cleanly without trailing hyphens', () => {
    const file = buildStillFilename(`${'a'.repeat(50)} ${'b'.repeat(50)}`, 60, 30);
    const slug = file.replace(/-f60-00m02s\.png$/, '');
    expect(slug.length).toBeLessThanOrEqual(64);
    expect(slug.endsWith('-')).toBe(false);
  });

  it('guards against negative or non-finite frame and fps values', () => {
    expect(buildStillFilename('Demo', -12, 30)).toBe('demo-f0-00m00s.png');
    expect(buildStillFilename('Demo', 60.9, 30)).toBe('demo-f60-00m02s.png');
    expect(buildStillFilename('Demo', 90, 0)).toBe('demo-f90-00m03s.png');
    expect(buildStillFilename('Demo', Number.NaN, -24)).toBe('demo-f0-00m00s.png');
  });
});
