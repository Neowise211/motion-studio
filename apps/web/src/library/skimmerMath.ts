/**
 * Pure math helpers for interactive hover-scrubbing template previews.
 * All functions are side-effect free and safe for NaN, Infinity, zero, or negative inputs.
 */

function normalizeTotalFrames(totalFrames: number): number {
  if (!Number.isFinite(totalFrames) || totalFrames <= 1) return 0;
  return Math.floor(totalFrames);
}

/**
 * Maps a horizontal pointer coordinate to a clamped normalized ratio in [0, 1].
 */
export function pointerRatioForX(clientX: number, rectLeft: number, rectWidth: number): number {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(rectLeft) ||
    !Number.isFinite(rectWidth) ||
    rectWidth <= 0
  ) {
    return 0;
  }
  const ratio = (clientX - rectLeft) / rectWidth;
  return Math.min(1, Math.max(0, ratio));
}

/**
 * Maps a horizontal pointer coordinate to an integer frame index in [0, totalFrames - 1].
 */
export function frameForPointerX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  totalFrames: number,
): number {
  const safeTotal = normalizeTotalFrames(totalFrames);
  if (safeTotal === 0) return 0;
  const ratio = pointerRatioForX(clientX, rectLeft, rectWidth);
  return Math.min(safeTotal - 1, Math.max(0, Math.round(ratio * (safeTotal - 1))));
}

/**
 * Picks the default hero poster frame (~45% into the animation so entrances have revealed).
 */
export function heroFrameFor(durationInFrames: number): number {
  const safeTotal = normalizeTotalFrames(durationInFrames);
  if (safeTotal === 0) return 0;
  return Math.min(safeTotal - 1, Math.max(0, Math.round((safeTotal - 1) * 0.45)));
}

/**
 * Converts a frame index to a normalized ratio in [0, 1] for hairline positioning.
 */
export function progressRatioForFrame(frame: number, totalFrames: number): number {
  const safeTotal = normalizeTotalFrames(totalFrames);
  if (safeTotal === 0 || !Number.isFinite(frame)) return 0;
  return Math.min(1, Math.max(0, Math.round(frame) / (safeTotal - 1)));
}

/**
 * Steps a frame index by delta and clamps it cleanly to [0, totalFrames - 1].
 */
export function stepSkimFrame(currentFrame: number, delta: number, totalFrames: number): number {
  const safeTotal = normalizeTotalFrames(totalFrames);
  if (safeTotal === 0) return 0;
  const base = Number.isFinite(currentFrame) ? currentFrame : 0;
  const offset = Number.isFinite(delta) ? delta : 0;
  return Math.min(safeTotal - 1, Math.max(0, Math.round(base + offset)));
}
