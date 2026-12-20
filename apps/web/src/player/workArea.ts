export type WorkAreaRange = {
  inFrame: number | null;
  outFrame: number | null;
  loopEnabled: boolean;
};

export type ShuttleRate = (typeof SHUTTLE_RATES)[number];
export type ShuttleKey = 'j' | 'k' | 'l';

export const SHUTTLE_RATES = [-4, -2, -1, 0, 1, 2, 4] as const;

export const DEFAULT_WORK_AREA: WorkAreaRange = {
  inFrame: null,
  outFrame: null,
  loopEnabled: false,
};

function maxFrameFor(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return -1;
  return Math.max(0, Math.floor(duration) - 1);
}

function clampFrame(frame: number, duration: number): number | null {
  const maxFrame = maxFrameFor(duration);
  if (maxFrame < 0 || !Number.isFinite(frame)) return null;
  return Math.min(maxFrame, Math.max(0, Math.round(frame)));
}

export function clampWorkArea(range: WorkAreaRange, duration: number): WorkAreaRange {
  const maxFrame = maxFrameFor(duration);
  if (maxFrame < 0) {
    return { inFrame: null, outFrame: null, loopEnabled: range.loopEnabled };
  }
  const inFrame = range.inFrame === null ? null : clampFrame(range.inFrame, duration);
  let outFrame = range.outFrame === null ? null : clampFrame(range.outFrame, duration);
  if (inFrame !== null && outFrame !== null && outFrame < inFrame) {
    outFrame = inFrame;
  }
  return { inFrame, outFrame, loopEnabled: range.loopEnabled };
}

export function setMarkIn(range: WorkAreaRange, frame: number, duration: number): WorkAreaRange {
  const inFrame = clampFrame(frame, duration);
  if (inFrame === null) {
    return { ...range, inFrame: null, outFrame: null };
  }
  const currentOut = range.outFrame === null ? null : clampFrame(range.outFrame, duration);
  const outFrame = currentOut !== null && currentOut < inFrame ? inFrame : currentOut;
  return { ...range, inFrame, outFrame };
}

export function setMarkOut(range: WorkAreaRange, frame: number, duration: number): WorkAreaRange {
  const outFrame = clampFrame(frame, duration);
  if (outFrame === null) {
    return { ...range, inFrame: null, outFrame: null };
  }
  const currentIn = range.inFrame === null ? null : clampFrame(range.inFrame, duration);
  const inFrame = currentIn !== null && currentIn > outFrame ? outFrame : currentIn;
  return { ...range, inFrame, outFrame };
}

export function clearWorkArea(): WorkAreaRange {
  return { ...DEFAULT_WORK_AREA };
}

export function workAreaDuration(range: WorkAreaRange, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const clamped = clampWorkArea(range, duration);
  const start = clamped.inFrame ?? 0;
  const end = clamped.outFrame ?? Math.floor(duration);
  return Math.max(0, end - start);
}

export function nextLoopFrame(currentFrame: number, range: WorkAreaRange, duration: number): number | null {
  if (!range.loopEnabled || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentFrame)) {
    return null;
  }
  const clamped = clampWorkArea(range, duration);
  if (clamped.outFrame === null) return null;
  if (currentFrame >= clamped.outFrame) {
    return clamped.inFrame ?? 0;
  }
  return null;
}

export function nextShuttleRate(currentRate: number, key: ShuttleKey): ShuttleRate {
  if (key === 'k') return 0;
  if (key === 'l') {
    for (const rate of SHUTTLE_RATES) {
      if (rate > currentRate) return rate;
    }
    return 4;
  }
  for (let i = SHUTTLE_RATES.length - 1; i >= 0; i--) {
    const rate = SHUTTLE_RATES[i];
    if (rate !== undefined && rate < currentRate) return rate;
  }
  return SHUTTLE_RATES[0];
}

export function formatWorkAreaTimecode(frame: number, fps: number): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : 30;
  const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.round(frame)) : 0;
  const totalSeconds = Math.floor(safeFrame / safeFps);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  const frames = safeFrame % safeFps;
  const parts = hours > 0 ? [hours, minutes, seconds, frames] : [minutes, seconds, frames];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

export function formatWorkAreaDuration(frames: number, fps: number): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const safeFrames = Number.isFinite(frames) ? Math.max(0, frames) : 0;
  return `${(safeFrames / safeFps).toFixed(1)}s`;
}
