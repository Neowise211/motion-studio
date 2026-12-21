// Pure crop guide and still filename math for thumbnail preview and export.

export type CropAspect = '16:9' | '4:3' | '1:1' | '4:5' | '9:16';

export const CROP_ASPECT_RATIOS: Record<CropAspect, number> = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
  '4:5': 4 / 5,
  '9:16': 9 / 16,
};

export type AspectCropBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Normalized percentages in [0, 100] relative to the source dimensions. */
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  targetAspect: CropAspect;
};

const MAX_SLUG_LENGTH = 64;

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5);
const roundPct = (value: number, total: number): number => Math.round((value / total) * 100000) / 1000;

/**
 * Compute a deterministic pixel-exact crop box for `targetAspect` inside a
 * `sourceW x sourceH` frame, centered on normalized focal point `(focalX, focalY)`.
 */
export function computeAspectCropBox(
  sourceW: number,
  sourceH: number,
  targetAspect: CropAspect,
  focalX = 0.5,
  focalY = 0.5,
): AspectCropBox {
  if (!Number.isFinite(sourceW) || sourceW <= 0 || !Number.isFinite(sourceH) || sourceH <= 0) {
    throw new RangeError('Source dimensions must be finite positive numbers.');
  }

  const ratio = CROP_ASPECT_RATIOS[targetAspect];
  const sourceRatio = sourceW / sourceH;
  const fx = clamp01(focalX);
  const fy = clamp01(focalY);

  let width: number;
  let height: number;
  let x: number;
  let y: number;

  if (Math.abs(sourceRatio - ratio) < 1e-6) {
    width = Math.round(sourceW);
    height = Math.round(sourceH);
    x = 0;
    y = 0;
  } else if (sourceRatio > ratio) {
    height = Math.round(sourceH);
    width = Math.min(Math.round(sourceW), Math.max(1, Math.round(sourceH * ratio)));
    const maxX = Math.max(0, sourceW - width);
    x = Math.round(Math.min(maxX, Math.max(0, fx * sourceW - width / 2)));
    y = 0;
  } else {
    width = Math.round(sourceW);
    height = Math.min(Math.round(sourceH), Math.max(1, Math.round(sourceW / ratio)));
    const maxY = Math.max(0, sourceH - height);
    x = 0;
    y = Math.round(Math.min(maxY, Math.max(0, fy * sourceH - height / 2)));
  }

  return {
    x,
    y,
    width,
    height,
    xPct: roundPct(x, sourceW),
    yPct: roundPct(y, sourceH),
    widthPct: roundPct(width, sourceW),
    heightPct: roundPct(height, sourceH),
    targetAspect,
  };
}

/**
 * Sanitize a project name into a path-safe lowercase slug and format a still filename:
 * `<slug>-f<frame>-<mm>m<ss>s.png`.
 */
export function buildStillFilename(projectName: string, frame: number, fps: number): string {
  const normalized = projectName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  const slug = normalized || 'still';
  const safeFrame = Number.isFinite(frame) ? Math.max(0, Math.floor(frame)) : 0;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const totalSeconds = Math.floor(safeFrame / safeFps);
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const ss = String(totalSeconds % 60).padStart(2, '0');

  return `${slug}-f${safeFrame}-${mm}m${ss}s.png`;
}
