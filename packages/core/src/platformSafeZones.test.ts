import { describe, expect, it } from 'vitest';
import {
  checkPointInObstruction,
  PLATFORM_SAFE_ZONE_PROFILES,
  PLATFORM_SAFE_ZONES,
  platformActionSafeRect,
  platformObstructionRects,
  platformSafeContentRect,
} from './platformSafeZones';

describe('PLATFORM_SAFE_ZONES geometry', () => {
  it('keeps all normalized rects inside [0, 1] with positive area', () => {
    for (const profile of PLATFORM_SAFE_ZONE_PROFILES) {
      const spec = PLATFORM_SAFE_ZONES[profile];
      for (const rect of [
        spec.safeContent,
        ...(spec.actionSafe ? [spec.actionSafe] : []),
        ...spec.obstructions,
      ]) {
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.w).toBeGreaterThan(0);
        expect(rect.h).toBeGreaterThan(0);
        expect(rect.x + rect.w).toBeLessThanOrEqual(1.000001);
        expect(rect.y + rect.h).toBeLessThanOrEqual(1.000001);
      }
    }
  });

  it('never overlaps safeContent with any obstruction on any profile', () => {
    for (const profile of PLATFORM_SAFE_ZONE_PROFILES) {
      const spec = PLATFORM_SAFE_ZONES[profile];
      const sc = spec.safeContent;
      for (const obs of spec.obstructions) {
        const xOverlap = Math.min(sc.x + sc.w, obs.x + obs.w) - Math.max(sc.x, obs.x);
        const yOverlap = Math.min(sc.y + sc.h, obs.y + obs.h) - Math.max(sc.y, obs.y);
        expect(xOverlap <= 1e-9 || yOverlap <= 1e-9).toBe(true);
      }
    }
  });

  it('returns exact pixel rects for 9:16 verticalShort and verticalStory', () => {
    const shortSafe = platformSafeContentRect('verticalShort', 1080, 1920);
    expect(shortSafe.x).toBeCloseTo(0);
    expect(shortSafe.y).toBeCloseTo(1920 * 0.12);
    expect(shortSafe.width).toBeCloseTo(1080 * 0.84);
    expect(shortSafe.height).toBeCloseTo(1920 * 0.66);

    const shortObs = platformObstructionRects('verticalShort', 1080, 1920);
    expect(shortObs.map((r) => r.label)).toEqual(['Status / Nav', 'UI Rail', 'Captions / Audio']);
    expect(shortObs[1]).toMatchObject({
      id: 'right-rail',
      x: 1080 * 0.84,
      y: 1920 * 0.36,
      width: 1080 * 0.16,
      height: 1920 * 0.42,
    });

    const storySafe = platformSafeContentRect('verticalStory', 1080, 1920);
    expect(storySafe.x).toBeCloseTo(0);
    expect(storySafe.y).toBeCloseTo(1920 * 0.14);
    expect(storySafe.width).toBeCloseTo(1080);
    expect(storySafe.height).toBeCloseTo(1920 * 0.7);
  });

  it('returns exact pixel rects for 16:9 landscapePlayer and broadcastTitle', () => {
    const playerSafe = platformSafeContentRect('landscapePlayer', 1920, 1080);
    expect(playerSafe.x).toBeCloseTo(1920 * 0.04);
    expect(playerSafe.y).toBeCloseTo(1080 * 0.14);
    expect(playerSafe.width).toBeCloseTo(1920 * 0.82);
    expect(playerSafe.height).toBeCloseTo(1080 * 0.74);

    expect(platformSafeContentRect('broadcastTitle', 1920, 1080)).toEqual({
      x: 192,
      y: 108,
      width: 1536,
      height: 864,
    });
    expect(platformActionSafeRect('broadcastTitle', 1920, 1080)).toEqual({
      x: 96,
      y: 54,
      width: 1728,
      height: 972,
    });
    expect(platformSafeContentRect('broadcastTitle', 1080, 1920)).toEqual({
      x: 108,
      y: 192,
      width: 864,
      height: 1536,
    });
    expect(platformActionSafeRect('broadcastTitle', 1080, 1920)).toEqual({
      x: 54,
      y: 96,
      width: 972,
      height: 1728,
    });
    expect(platformActionSafeRect('verticalShort', 1080, 1920)).toBeUndefined();
  });

  it('sanitizes non-positive or non-finite frame dimensions', () => {
    expect(platformSafeContentRect('verticalShort', 0, 1920)).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
    expect(platformSafeContentRect('none', Number.NaN, -10)).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  });
});

describe('checkPointInObstruction', () => {
  it('detects obstructed regions on verticalShort', () => {
    expect(checkPointInObstruction('verticalShort', 540, 100, 1080, 1920)?.id).toBe('top-nav');
    expect(checkPointInObstruction('verticalShort', 980, 1000, 1080, 1920)?.id).toBe('right-rail');
    expect(checkPointInObstruction('verticalShort', 540, 1700, 1080, 1920)?.id).toBe('bottom-captions');
    expect(checkPointInObstruction('verticalShort', 400, 960, 1080, 1920)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', 400, 1920 * 0.12, 1080, 1920)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', 400, 1920 * 0.78, 1080, 1920)?.id).toBe(
      'bottom-captions',
    );
  });

  it('detects obstructed regions on verticalStory', () => {
    expect(checkPointInObstruction('verticalStory', 540, 120, 1080, 1920)?.id).toBe('top-progress');
    expect(checkPointInObstruction('verticalStory', 540, 1800, 1080, 1920)?.id).toBe('bottom-reply');
    expect(checkPointInObstruction('verticalStory', 540, 960, 1080, 1920)).toBeUndefined();
  });

  it('detects obstructed regions on landscapePlayer', () => {
    expect(checkPointInObstruction('landscapePlayer', 1650, 90, 1920, 1080)?.id).toBe('top-right-info');
    expect(checkPointInObstruction('landscapePlayer', 1750, 860, 1920, 1080)?.id).toBe(
      'bottom-right-watermark',
    );
    expect(checkPointInObstruction('landscapePlayer', 960, 1020, 1920, 1080)?.id).toBe('bottom-player-bar');
    expect(checkPointInObstruction('landscapePlayer', 960, 540, 1920, 1080)).toBeUndefined();
  });

  it('detects title-safe margins on broadcastTitle for both orientations', () => {
    expect(checkPointInObstruction('broadcastTitle', 960, 50, 1920, 1080)?.id).toBe('title-margin-top');
    expect(checkPointInObstruction('broadcastTitle', 960, 1040, 1920, 1080)?.id).toBe('title-margin-bottom');
    expect(checkPointInObstruction('broadcastTitle', 80, 540, 1920, 1080)?.id).toBe('title-margin-left');
    expect(checkPointInObstruction('broadcastTitle', 1840, 540, 1920, 1080)?.id).toBe('title-margin-right');
    expect(checkPointInObstruction('broadcastTitle', 960, 540, 1920, 1080)).toBeUndefined();
    expect(checkPointInObstruction('broadcastTitle', 540, 960, 1080, 1920)).toBeUndefined();
    expect(checkPointInObstruction('broadcastTitle', 540, 100, 1080, 1920)?.id).toBe('title-margin-top');
  });

  it('returns undefined for none, out-of-bounds, and invalid inputs', () => {
    expect(checkPointInObstruction('none', 0, 0, 1920, 1080)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', -5, 100, 1080, 1920)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', 1100, 100, 1080, 1920)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', 100, 100, 0, 1920)).toBeUndefined();
    expect(checkPointInObstruction('verticalShort', Number.NaN, 100, 1080, 1920)).toBeUndefined();
  });
});
