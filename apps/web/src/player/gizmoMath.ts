import { type Clip, type Command, channelValueAt, clipContains, type Project } from '@motion-studio/core';

export type StageSize = { width: number; height: number };
export type FittedRect = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };
export type SnapAxis = 'x' | 'y';
export type SnapGuide = { axis: SnapAxis; pos: number; label: string };
export type SnapResult = { x: number; y: number; guides: SnapGuide[] };
export type GizmoTransform = { x: number; y: number; scale: number; rotate: number };
export type GizmoMode = 'move' | 'scale' | 'rotate';

export const DEFAULT_SNAP_THRESHOLD = 16;
export const DEFAULT_ROTATE_STEP_DEG = 15;
export const DEFAULT_SCALE_STEP = 0.05;
export const MIN_SCALE = 0.05;
export const MAX_SCALE = 10;

const THIRD_RATIO = 0.1667;
const SAFE_RATIO = 0.45;
const EPS = 1e-4;

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return normalizeZero(Math.round(value * factor) / factor);
}

/**
 * Computes the centered, aspect-ratio-fitted rectangle (like object-fit: contain)
 * for a composition of size `compWidth × compHeight` inside a container box.
 */
export function fittedStageRect(
  containerWidth: number,
  containerHeight: number,
  compWidth: number,
  compHeight: number,
): FittedRect {
  if (containerWidth <= 0 || containerHeight <= 0 || compWidth <= 0 || compHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const compAspect = compWidth / compHeight;
  const containerAspect = containerWidth / containerHeight;
  if (containerAspect > compAspect) {
    const height = containerHeight;
    const width = height * compAspect;
    return { x: (containerWidth - width) / 2, y: 0, width, height };
  }
  const width = containerWidth;
  const height = width / compAspect;
  return { x: 0, y: (containerHeight - height) / 2, width, height };
}

/** Converts a client-pixel pointer delta into composition-pixel `(dx, dy)`. */
export function clientDeltaToCompDelta(
  dxClient: number,
  dyClient: number,
  stageRect: StageSize,
  compWidth: number,
  compHeight: number,
): Point {
  if (stageRect.width <= 0 || stageRect.height <= 0 || compWidth <= 0 || compHeight <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: normalizeZero(dxClient * (compWidth / stageRect.width)),
    y: normalizeZero(dyClient * (compHeight / stageRect.height)),
  };
}

/** Converts a client-pixel position into composition coordinates relative to `stageRect`. */
export function clientPointToCompPoint(
  clientX: number,
  clientY: number,
  stageRect: { left: number; top: number; width: number; height: number },
  compWidth: number,
  compHeight: number,
): Point {
  return clientDeltaToCompDelta(
    clientX - stageRect.left,
    clientY - stageRect.top,
    stageRect,
    compWidth,
    compHeight,
  );
}

/** Alignment snap targets along X and Y in centered composition coordinates (0,0 = center). */
export function getSnapTargets(
  width: number,
  height: number,
): {
  x: Array<{ pos: number; label: string }>;
  y: Array<{ pos: number; label: string }>;
} {
  return {
    x: [
      { pos: 0, label: 'Center' },
      { pos: roundTo(-width * THIRD_RATIO, 2), label: 'Left third' },
      { pos: roundTo(width * THIRD_RATIO, 2), label: 'Right third' },
      { pos: roundTo(-width * SAFE_RATIO, 2), label: 'Left safe' },
      { pos: roundTo(width * SAFE_RATIO, 2), label: 'Right safe' },
    ],
    y: [
      { pos: 0, label: 'Middle' },
      { pos: roundTo(-height * THIRD_RATIO, 2), label: 'Upper third' },
      { pos: roundTo(height * THIRD_RATIO, 2), label: 'Lower third' },
      { pos: roundTo(-height * SAFE_RATIO, 2), label: 'Top safe' },
      { pos: roundTo(height * SAFE_RATIO, 2), label: 'Bottom safe' },
    ],
  };
}

function closestTarget(
  value: number,
  targets: Array<{ pos: number; label: string }>,
  threshold: number,
): { pos: number; label: string } | undefined {
  let best: { pos: number; label: string } | undefined;
  let bestDist = threshold + EPS;
  for (const target of targets) {
    const dist = Math.abs(value - target.pos);
    if (dist <= threshold && dist < bestDist) {
      best = target;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Snaps `(x, y)` (offset from composition center) to center, rule-of-thirds,
 * and action-safe lines within `threshold` composition pixels.
 * Bypassed when `options.disabled` is true (e.g. while holding Alt).
 */
export function snapPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  options: { threshold?: number; disabled?: boolean } = {},
): SnapResult {
  const { threshold = DEFAULT_SNAP_THRESHOLD, disabled = false } = options;
  if (disabled || threshold <= 0) {
    return { x: normalizeZero(x), y: normalizeZero(y), guides: [] };
  }
  const targets = getSnapTargets(width, height);
  const guides: SnapGuide[] = [];
  let snappedX = normalizeZero(x);
  let snappedY = normalizeZero(y);

  const hitX = closestTarget(x, targets.x, threshold);
  if (hitX) {
    snappedX = normalizeZero(hitX.pos);
    guides.push({ axis: 'x', pos: snappedX, label: hitX.label });
  }
  const hitY = closestTarget(y, targets.y, threshold);
  if (hitY) {
    snappedY = normalizeZero(hitY.pos);
    guides.push({ axis: 'y', pos: snappedY, label: hitY.label });
  }
  return { x: snappedX, y: snappedY, guides };
}

/**
 * Computes new uniform scale from radial pointer distance ratio relative to the clip center.
 * Holding Shift snaps scale to `step` increments (default 0.05).
 */
export function computeScaleFromCorner(
  center: Point,
  startPointer: Point,
  currentPointer: Point,
  startScale: number,
  options: { shift?: boolean; step?: number; min?: number; max?: number } = {},
): number {
  const { shift = false, step = DEFAULT_SCALE_STEP, min = MIN_SCALE, max = MAX_SCALE } = options;
  const startDist = Math.hypot(startPointer.x - center.x, startPointer.y - center.y);
  if (startDist < EPS) return Math.min(max, Math.max(min, startScale));
  const currentDist = Math.hypot(currentPointer.x - center.x, currentPointer.y - center.y);
  let next = startScale * (currentDist / startDist);
  if (shift && step > 0) {
    next = Math.round(next / step) * step;
  }
  return roundTo(Math.min(max, Math.max(min, next)), 4);
}

function wrapDeltaDegrees(delta: number): number {
  let d = delta % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Computes new rotation angle in degrees from pointer angle change around the clip center.
 * Holding Shift snaps the resulting angle to `stepDeg` increments (default 15°).
 */
export function computeRotationFromPointer(
  center: Point,
  startPointer: Point,
  currentPointer: Point,
  startRotate: number,
  options: { shift?: boolean; stepDeg?: number } = {},
): number {
  const { shift = false, stepDeg = DEFAULT_ROTATE_STEP_DEG } = options;
  const startAngle = (Math.atan2(startPointer.y - center.y, startPointer.x - center.x) * 180) / Math.PI;
  const currentAngle = (Math.atan2(currentPointer.y - center.y, currentPointer.x - center.x) * 180) / Math.PI;
  let next = startRotate + wrapDeltaDegrees(currentAngle - startAngle);
  if (shift && stepDeg > 0) {
    next = Math.round(next / stepDeg) * stepDeg;
  }
  return roundTo(next, 2);
}

/** Whether a clip is a camera template clip (excluded from direct canvas gizmo editing). */
export function isCameraClip(clip: Clip): boolean {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

/**
 * Returns the single visual clip eligible for gizmo manipulation at `frame`,
 * or `null` if selection is not a single unlocked, visible, non-audio, non-camera clip under the playhead.
 */
export function getGizmoTargetClip(
  project: Project,
  selection: readonly string[],
  frame: number,
): Clip | null {
  if (selection.length !== 1) return null;
  const id = selection[0];
  if (!id || !Object.hasOwn(project.clips, id)) return null;
  const clip = project.clips[id];
  if (!clip) return null;
  if (clip.kind === 'audio' || isCameraClip(clip)) return null;
  const track = project.tracks.find((t) => t.id === clip.trackId);
  if (!track || track.locked || track.hidden) return null;
  if (!clipContains(clip, frame)) return null;
  return clip;
}

/** Reads the clip's evaluated `(x, y, scale, rotate)` transform at `sourceFrame`. */
export function readClipTransform(clip: Clip, sourceFrame: number): GizmoTransform {
  return {
    x: channelValueAt(clip, 'x', sourceFrame),
    y: channelValueAt(clip, 'y', sourceFrame),
    scale: channelValueAt(clip, 'scale', sourceFrame),
    rotate: channelValueAt(clip, 'rotate', sourceFrame),
  };
}

/**
 * Computes the base unscaled bounding box size for a clip's gizmo frame.
 * Media clips with known dimensions use contain-fit; motion/caption clips use a comfortable inset frame.
 */
export function clipBaseBox(project: Project, clip: Clip): StageSize {
  if ((clip.kind === 'image' || clip.kind === 'video') && Object.hasOwn(project.assets, clip.assetId)) {
    const asset = project.assets[clip.assetId];
    if (asset?.width && asset?.height) {
      const fitted = fittedStageRect(project.width, project.height, asset.width, asset.height);
      return { width: fitted.width, height: fitted.height };
    }
  }
  return {
    width: Math.round(project.width * 0.72),
    height: Math.round(project.height * 0.72),
  };
}

/**
 * Builds a single R1 command batch committing changed transform channels.
 * Unkeyed channels emit `clip.value`; already-keyed channels emit `key.set` at `sourceFrame`.
 */
export function buildTransformCommands(
  clip: Clip,
  sourceFrame: number,
  before: GizmoTransform,
  after: GizmoTransform,
): Command[] {
  const channels = ['x', 'y', 'scale', 'rotate'] as const;
  const commands: Command[] = [];
  for (const channel of channels) {
    const next = normalizeZero(after[channel]);
    const prev = before[channel];
    if (Math.abs(next - prev) < EPS) continue;
    const keys = clip.keys[channel] ?? [];
    if (keys.length > 0) {
      const existing = keys.find((k) => k.at === sourceFrame);
      commands.push({
        op: 'key.set',
        id: clip.id,
        channel,
        key: { at: sourceFrame, value: next, ease: existing?.ease ?? 'linear' },
      });
    } else {
      commands.push({ op: 'clip.value', id: clip.id, channel, value: next });
    }
  }
  return commands;
}

/** Formats the compact HUD coordinate/scale/angle readout for the active drag mode. */
export function formatHudLabel(mode: GizmoMode, transform: GizmoTransform): string {
  if (mode === 'scale') {
    return `${roundTo(transform.scale, 2).toFixed(2)}×`;
  }
  if (mode === 'rotate') {
    return `${roundTo(transform.rotate, 1)}°`;
  }
  return `x: ${Math.round(normalizeZero(transform.x))}, y: ${Math.round(normalizeZero(transform.y))}`;
}
