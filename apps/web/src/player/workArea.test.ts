import { describe, expect, it } from 'vitest';
import {
  clampWorkArea,
  clearWorkArea,
  DEFAULT_WORK_AREA,
  formatWorkAreaDuration,
  formatWorkAreaTimecode,
  nextLoopFrame,
  nextShuttleRate,
  SHUTTLE_RATES,
  setMarkIn,
  setMarkOut,
  workAreaDuration,
} from './workArea';

describe('setMarkIn and setMarkOut', () => {
  it('sets inFrame and preserves outFrame when inFrame <= outFrame', () => {
    const withOut = setMarkOut(DEFAULT_WORK_AREA, 285, 600);
    const range = setMarkIn({ ...withOut, loopEnabled: true }, 150, 600);
    expect(range).toEqual({ inFrame: 150, outFrame: 285, loopEnabled: true });
  });

  it('auto-adjusts outFrame when setting Mark In past outFrame', () => {
    const withOut = setMarkOut(DEFAULT_WORK_AREA, 120, 600);
    const range = setMarkIn(withOut, 200, 600);
    expect(range).toEqual({ inFrame: 200, outFrame: 200, loopEnabled: false });
  });

  it('auto-adjusts inFrame when setting Mark Out before inFrame', () => {
    const withIn = setMarkIn(DEFAULT_WORK_AREA, 200, 600);
    const range = setMarkOut(withIn, 90, 600);
    expect(range).toEqual({ inFrame: 90, outFrame: 90, loopEnabled: false });
  });

  it('clamps frames to timeline bounds and rounds fractional frames', () => {
    expect(setMarkIn(DEFAULT_WORK_AREA, -25, 100).inFrame).toBe(0);
    expect(setMarkOut(DEFAULT_WORK_AREA, 150, 100).outFrame).toBe(99);
    expect(setMarkIn(DEFAULT_WORK_AREA, 12.6, 100).inFrame).toBe(13);
  });

  it('clears markers when duration is zero or negative', () => {
    expect(setMarkIn({ inFrame: 10, outFrame: 20, loopEnabled: true }, 5, 0)).toEqual({
      inFrame: null,
      outFrame: null,
      loopEnabled: true,
    });
    expect(setMarkOut({ inFrame: 10, outFrame: 20, loopEnabled: false }, 5, -10)).toEqual({
      inFrame: null,
      outFrame: null,
      loopEnabled: false,
    });
  });

  it('clears work area back to defaults', () => {
    expect(clearWorkArea()).toEqual({ inFrame: null, outFrame: null, loopEnabled: false });
  });
});

describe('clampWorkArea and workAreaDuration', () => {
  it('clamps out-of-range markers and repairs inverted ranges', () => {
    expect(clampWorkArea({ inFrame: 120, outFrame: 200, loopEnabled: true }, 100)).toEqual({
      inFrame: 99,
      outFrame: 99,
      loopEnabled: true,
    });
    expect(clampWorkArea({ inFrame: 60, outFrame: 20, loopEnabled: false }, 100)).toEqual({
      inFrame: 60,
      outFrame: 60,
      loopEnabled: false,
    });
    expect(clampWorkArea({ inFrame: 10, outFrame: 20, loopEnabled: true }, 0)).toEqual({
      inFrame: null,
      outFrame: null,
      loopEnabled: true,
    });
  });

  it('computes range duration across full and partial selections', () => {
    expect(workAreaDuration(DEFAULT_WORK_AREA, 300)).toBe(300);
    expect(workAreaDuration({ inFrame: 150, outFrame: 285, loopEnabled: true }, 600)).toBe(135);
    expect(workAreaDuration({ inFrame: 150, outFrame: null, loopEnabled: false }, 300)).toBe(150);
    expect(workAreaDuration({ inFrame: null, outFrame: 90, loopEnabled: false }, 300)).toBe(90);
    expect(workAreaDuration({ inFrame: 10, outFrame: 20, loopEnabled: true }, 0)).toBe(0);
  });
});

describe('nextLoopFrame', () => {
  it('returns inFrame (or 0) when looping and playhead reaches or passes outFrame', () => {
    const range = { inFrame: 150, outFrame: 285, loopEnabled: true };
    expect(nextLoopFrame(149, range, 600)).toBeNull();
    expect(nextLoopFrame(284, range, 600)).toBeNull();
    expect(nextLoopFrame(285, range, 600)).toBe(150);
    expect(nextLoopFrame(310, range, 600)).toBe(150);
    expect(nextLoopFrame(100, { inFrame: null, outFrame: 90, loopEnabled: true }, 300)).toBe(0);
  });

  it('returns null when looping is disabled, outFrame is unset, or duration is invalid', () => {
    expect(nextLoopFrame(285, { inFrame: 150, outFrame: 285, loopEnabled: false }, 600)).toBeNull();
    expect(nextLoopFrame(285, { inFrame: 150, outFrame: null, loopEnabled: true }, 600)).toBeNull();
    expect(nextLoopFrame(10, { inFrame: 0, outFrame: 10, loopEnabled: true }, 0)).toBeNull();
  });

  it('clamps outFrame when timeline shortens', () => {
    expect(nextLoopFrame(99, { inFrame: 50, outFrame: 200, loopEnabled: true }, 100)).toBe(50);
  });
});

describe('nextShuttleRate', () => {
  it('cycles cleanly forward with l and reverse with j, clamping at -4 and 4', () => {
    let rate = 0;
    const forward: number[] = [];
    for (let i = 0; i < 5; i++) {
      rate = nextShuttleRate(rate, 'l');
      forward.push(rate);
    }
    expect(forward).toEqual([1, 2, 4, 4, 4]);

    let back = 4;
    const reversed: number[] = [];
    for (let i = 0; i < 7; i++) {
      back = nextShuttleRate(back, 'j');
      reversed.push(back);
    }
    expect(reversed).toEqual([2, 1, 0, -1, -2, -4, -4]);

    let up = -4;
    const climbed: number[] = [up];
    for (let i = 0; i < 6; i++) {
      up = nextShuttleRate(up, 'l');
      climbed.push(up);
    }
    expect(climbed).toEqual([...SHUTTLE_RATES]);
  });

  it('always pauses to 0 on k and steps non-standard rates cleanly', () => {
    for (const rate of SHUTTLE_RATES) {
      expect(nextShuttleRate(rate, 'k')).toBe(0);
    }
    expect(nextShuttleRate(1.5, 'l')).toBe(2);
    expect(nextShuttleRate(1.5, 'j')).toBe(1);
    expect(nextShuttleRate(-10, 'l')).toBe(-4);
    expect(nextShuttleRate(10, 'j')).toBe(4);
  });
});

describe('timecode and duration formatting', () => {
  it('formats work-area timecodes and duration badges', () => {
    expect(formatWorkAreaTimecode(150, 30)).toBe('00:05:00');
    expect(formatWorkAreaTimecode(285, 30)).toBe('00:09:15');
    expect(formatWorkAreaDuration(135, 30)).toBe('4.5s');
    expect(formatWorkAreaTimecode(3661 * 30 + 7, 30)).toBe('01:01:01:07');
  });
});
