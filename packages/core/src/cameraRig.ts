import { z } from 'zod';
import type { Command } from './commands';
import {
  type Clip,
  FrameSchema,
  type Key,
  type KeyChannel,
  LengthSchema,
  MAX_FRAMES,
  type MotionClip,
  type Project,
  type Track,
} from './model';
import { newId } from './writer';

export const CAMERA_RIG_PRESETS = ['focusZoom', 'kenBurns', 'punchZoom', 'subtleDrift', 'panReveal'] as const;
export const CameraRigPresetSchema = z.enum(CAMERA_RIG_PRESETS);
export type CameraRigPreset = z.infer<typeof CameraRigPresetSchema>;

export const PAN_DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
export const PanDirectionSchema = z.enum(PAN_DIRECTIONS);
export type PanDirection = z.infer<typeof PanDirectionSchema>;

export interface CameraRigOptions {
  preset: CameraRigPreset;
  start: number;
  length: number;
  targetX?: number;
  targetY?: number;
  zoomScale?: number;
  holdFrames?: number;
  direction?: PanDirection;
  motionBlur?: boolean;
  fromScale?: number;
  toScale?: number;
  fromX?: number;
  fromY?: number;
  toX?: number;
  toY?: number;
  trackId?: string;
  clipId?: string;
}

export interface CameraRigPlan {
  commands: Command[];
  cameraTrackId: string;
  clipId: string;
  summary: string;
  createdTrack: boolean;
}

export type EnsureTopCameraTrackResult =
  | { trackId: string; command?: undefined }
  | { trackId: string; command: Extract<Command, { op: 'track.add' }> };

function isCameraClip(clip: Clip): boolean {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

function isCameraTrack(project: Pick<Project, 'tracks' | 'clips'>, track: Track): boolean {
  if (track.kind !== 'overlay') return false;
  const clips = Object.values(project.clips).filter((c) => c.trackId === track.id);
  if (clips.length > 0) return clips.every(isCameraClip);
  return /^camera\b/i.test(track.name.trim());
}

/**
 * Reuse the top-most track when it is already an unlocked overlay camera track;
 * otherwise emit a `track.add` command placing a new overlay track at the very top
 * of `project.tracks` so the camera moves every layer below it.
 */
export function ensureTopCameraTrack(
  project: Pick<Project, 'tracks' | 'clips'>,
  newTrackId: string = newId('trk'),
): EnsureTopCameraTrackResult {
  const top = project.tracks.at(-1);
  if (top && !top.locked && isCameraTrack(project, top)) {
    return { trackId: top.id };
  }
  return {
    trackId: newTrackId,
    command: {
      op: 'track.add',
      id: newTrackId,
      kind: 'overlay',
      name: 'Camera',
      index: project.tracks.length,
    },
  };
}

function clean(n: number): number {
  return n === 0 ? 0 : n;
}

function round2(n: number): number {
  return clean(Math.round(n * 100) / 100);
}

function round4(n: number): number {
  return clean(Math.round(n * 10000) / 10000);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function safeOffset(offset: number, scale: number, extent: number): number {
  const limit = Math.max(0, ((scale - 1) * extent) / 2);
  return round2(clamp(offset, -limit, limit));
}

function hasOverlap(
  project: Pick<Project, 'clips'>,
  trackId: string,
  start: number,
  length: number,
): boolean {
  const end = start + length;
  for (const clip of Object.values(project.clips)) {
    if (clip.trackId !== trackId) continue;
    if (clip.start < end && clip.start + clip.length > start) return true;
  }
  return false;
}

function pushKeyCommands(
  commands: Command[],
  clipId: string,
  channel: KeyChannel,
  keys: Key[],
  maxAt: number,
): void {
  const byFrame = new Map<number, Key>();
  for (const key of keys) {
    const at = clamp(Math.round(key.at), 0, maxAt);
    byFrame.set(at, { at, value: clean(key.value), ease: key.ease });
  }
  const sorted = [...byFrame.values()].sort((a, b) => a.at - b.at);
  for (const key of sorted) {
    commands.push({ op: 'key.set', id: clipId, channel, key });
  }
}

const PRESET_LABEL: Record<CameraRigPreset, string> = {
  focusZoom: 'Focus zoom',
  kenBurns: 'Ken Burns',
  punchZoom: 'Punch zoom',
  subtleDrift: 'Subtle drift',
  panReveal: 'Pan reveal',
};

/**
 * Generate a validated, undoable command batch that adds a deterministic keyframed
 * `camera` clip on a top-most overlay track (reusing the top camera track when free).
 */
export function buildCameraRigCommands(
  project: Pick<Project, 'tracks' | 'clips' | 'width' | 'height'>,
  opts: CameraRigOptions,
): CameraRigPlan {
  const start = FrameSchema.parse(opts.start);
  const length = LengthSchema.parse(opts.length);
  if (start + length > MAX_FRAMES) {
    throw new Error(`Camera rig window [${start}, ${start + length}) exceeds MAX_FRAMES (${MAX_FRAMES}).`);
  }

  const requestedTrackId = opts.trackId ?? newId('trk');
  const clipId = opts.clipId ?? newId('clip');
  const ensured = ensureTopCameraTrack(project, requestedTrackId);

  let cameraTrackId = ensured.trackId;
  let trackCommand = ensured.command;
  if (!trackCommand && hasOverlap(project, cameraTrackId, start, length)) {
    cameraTrackId = requestedTrackId;
    trackCommand = {
      op: 'track.add',
      id: cameraTrackId,
      kind: 'overlay',
      name: 'Camera',
      index: project.tracks.length,
    };
  }

  const commands: Command[] = [];
  if (trackCommand) commands.push(trackCommand);

  const clip: MotionClip = {
    id: clipId,
    trackId: cameraTrackId,
    kind: 'motion',
    start,
    length,
    in: 0,
    designDurationInFrames: length,
    component: { type: 'template', id: 'camera' },
    props: {
      originX: 0,
      originY: 0,
      motionBlur: opts.motionBlur ?? false,
    },
    values: {},
    keys: {},
  };
  commands.push({ op: 'clip.add', clip });

  const endFrame = length - 1;
  const width = project.width;
  const height = project.height;

  switch (opts.preset) {
    case 'focusZoom': {
      const zoomScale = round4(clamp(opts.zoomScale ?? 1.55, 1.01, 4));
      const targetX = opts.targetX ?? 0;
      const targetY = opts.targetY ?? 0;
      const tx = safeOffset(-targetX * zoomScale, zoomScale, width);
      const ty = safeOffset(-targetY * zoomScale, zoomScale, height);

      if (endFrame === 0) {
        pushKeyCommands(commands, clipId, 'scale', [{ at: 0, value: zoomScale, ease: 'linear' }], endFrame);
        pushKeyCommands(commands, clipId, 'x', [{ at: 0, value: tx, ease: 'linear' }], endFrame);
        pushKeyCommands(commands, clipId, 'y', [{ at: 0, value: ty, ease: 'linear' }], endFrame);
      } else {
        const defaultHold = Math.round(length * 0.4);
        const maxHold = Math.max(0, endFrame - 2);
        const holdFrames = clamp(Math.round(opts.holdFrames ?? defaultHold), 0, maxHold);
        const transitionBudget = Math.max(2, endFrame - holdFrames);
        const inEnd = clamp(Math.floor(transitionBudget / 2), 1, Math.max(1, endFrame - holdFrames));
        const outStart = clamp(inEnd + holdFrames, inEnd, endFrame);

        const scaleKeys: Key[] = [
          { at: 0, value: 1, ease: 'easeInOut' },
          { at: inEnd, value: zoomScale, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
          ...(outStart > inEnd ? [{ at: outStart, value: zoomScale, ease: 'easeInOut' as const }] : []),
          { at: endFrame, value: 1, ease: 'linear' },
        ];
        const xKeys: Key[] = [
          { at: 0, value: 0, ease: 'easeInOut' },
          { at: inEnd, value: tx, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
          ...(outStart > inEnd ? [{ at: outStart, value: tx, ease: 'easeInOut' as const }] : []),
          { at: endFrame, value: 0, ease: 'linear' },
        ];
        const yKeys: Key[] = [
          { at: 0, value: 0, ease: 'easeInOut' },
          { at: inEnd, value: ty, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
          ...(outStart > inEnd ? [{ at: outStart, value: ty, ease: 'easeInOut' as const }] : []),
          { at: endFrame, value: 0, ease: 'linear' },
        ];

        pushKeyCommands(commands, clipId, 'scale', scaleKeys, endFrame);
        pushKeyCommands(commands, clipId, 'x', xKeys, endFrame);
        pushKeyCommands(commands, clipId, 'y', yKeys, endFrame);
      }
      break;
    }

    case 'kenBurns': {
      const fromScale = round4(clamp(opts.fromScale ?? 1.0, 0.5, 4));
      const toScale = round4(clamp(opts.toScale ?? opts.zoomScale ?? 1.18, 0.5, 4));
      const fromX = safeOffset(opts.fromX ?? 0, fromScale, width);
      const fromY = safeOffset(opts.fromY ?? 0, fromScale, height);

      let rawToX = opts.toX;
      let rawToY = opts.toY;
      if (rawToX === undefined && rawToY === undefined) {
        if (opts.targetX !== undefined || opts.targetY !== undefined) {
          rawToX = -(opts.targetX ?? 0) * toScale;
          rawToY = -(opts.targetY ?? 0) * toScale;
        } else if (opts.direction) {
          const driftX = ((toScale - 1) * width) / 2;
          const driftY = ((toScale - 1) * height) / 2;
          rawToX = opts.direction === 'right' ? -driftX : opts.direction === 'left' ? driftX : 0;
          rawToY = opts.direction === 'down' ? -driftY : opts.direction === 'up' ? driftY : 0;
        } else {
          rawToX = -width * 0.03;
          rawToY = -height * 0.02;
        }
      }
      const toX = safeOffset(rawToX ?? 0, toScale, width);
      const toY = safeOffset(rawToY ?? 0, toScale, height);

      pushKeyCommands(
        commands,
        clipId,
        'scale',
        [
          { at: 0, value: fromScale, ease: 'easeInOut' },
          { at: endFrame, value: toScale, ease: 'linear' },
        ],
        endFrame,
      );
      pushKeyCommands(
        commands,
        clipId,
        'x',
        [
          { at: 0, value: fromX, ease: 'easeInOut' },
          { at: endFrame, value: toX, ease: 'linear' },
        ],
        endFrame,
      );
      pushKeyCommands(
        commands,
        clipId,
        'y',
        [
          { at: 0, value: fromY, ease: 'easeInOut' },
          { at: endFrame, value: toY, ease: 'linear' },
        ],
        endFrame,
      );
      break;
    }

    case 'punchZoom': {
      const zoomScale = round4(clamp(opts.zoomScale ?? 1.18, 1.02, 4));
      const tx = safeOffset(-(opts.targetX ?? 0) * zoomScale, zoomScale, width);
      const ty = safeOffset(-(opts.targetY ?? 0) * zoomScale, zoomScale, height);

      if (endFrame === 0) {
        pushKeyCommands(commands, clipId, 'scale', [{ at: 0, value: zoomScale, ease: 'linear' }], endFrame);
        if (tx !== 0)
          pushKeyCommands(commands, clipId, 'x', [{ at: 0, value: tx, ease: 'linear' }], endFrame);
        if (ty !== 0)
          pushKeyCommands(commands, clipId, 'y', [{ at: 0, value: ty, ease: 'linear' }], endFrame);
      } else {
        const inEnd = clamp(Math.min(12, Math.round(length * 0.2)), 1, Math.max(1, endFrame - 1));
        const maxHold = Math.max(0, endFrame - inEnd - 1);
        const defaultHold = Math.min(Math.round(length * 0.2), maxHold);
        const holdFrames = clamp(Math.round(opts.holdFrames ?? defaultHold), 0, maxHold);
        const outStart = inEnd + holdFrames;

        pushKeyCommands(
          commands,
          clipId,
          'scale',
          [
            { at: 0, value: 1, ease: 'backOut' },
            { at: inEnd, value: zoomScale, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
            ...(outStart > inEnd ? [{ at: outStart, value: zoomScale, ease: 'easeInOut' as const }] : []),
            { at: endFrame, value: 1, ease: 'linear' },
          ],
          endFrame,
        );
        if (tx !== 0) {
          pushKeyCommands(
            commands,
            clipId,
            'x',
            [
              { at: 0, value: 0, ease: 'backOut' },
              { at: inEnd, value: tx, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
              ...(outStart > inEnd ? [{ at: outStart, value: tx, ease: 'easeInOut' as const }] : []),
              { at: endFrame, value: 0, ease: 'linear' },
            ],
            endFrame,
          );
        }
        if (ty !== 0) {
          pushKeyCommands(
            commands,
            clipId,
            'y',
            [
              { at: 0, value: 0, ease: 'backOut' },
              { at: inEnd, value: ty, ease: outStart > inEnd ? 'linear' : 'easeInOut' },
              ...(outStart > inEnd ? [{ at: outStart, value: ty, ease: 'easeInOut' as const }] : []),
              { at: endFrame, value: 0, ease: 'linear' },
            ],
            endFrame,
          );
        }
      }
      break;
    }

    case 'subtleDrift': {
      const baseScale = round4(clamp(opts.zoomScale ?? 1.06, 1.02, 2.5));
      const ampX = Math.min(width * 0.015, ((baseScale - 1) * width) / 2);
      const ampY = Math.min(height * 0.015, ((baseScale - 1) * height) / 2);
      const steps = Math.max(2, Math.min(5, length));

      const scaleKeys: Key[] = [];
      const xKeys: Key[] = [];
      const yKeys: Key[] = [];
      const rotateKeys: Key[] = [];
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const at = Math.round(t * endFrame);
        const ease = i === steps - 1 ? 'linear' : 'easeInOut';
        const scale = round4(baseScale + 0.015 * Math.sin(t * Math.PI));
        scaleKeys.push({ at, value: scale, ease });
        xKeys.push({ at, value: safeOffset(ampX * Math.sin(t * Math.PI * 2 + 0.4), scale, width), ease });
        yKeys.push({ at, value: safeOffset(ampY * Math.sin(t * Math.PI * 2 - 0.6), scale, height), ease });
        rotateKeys.push({ at, value: round2(0.45 * Math.sin(t * Math.PI * 2 + 1.1)), ease });
      }
      pushKeyCommands(commands, clipId, 'scale', scaleKeys, endFrame);
      pushKeyCommands(commands, clipId, 'x', xKeys, endFrame);
      pushKeyCommands(commands, clipId, 'y', yKeys, endFrame);
      pushKeyCommands(commands, clipId, 'rotate', rotateKeys, endFrame);
      break;
    }

    case 'panReveal': {
      const direction: PanDirection = opts.direction ?? 'right';
      const zoomScale = round4(clamp(opts.zoomScale ?? 1.22, 1.05, 4));
      const panX = round2((zoomScale - 1) * width * 0.5 * 0.85);
      const panY = round2((zoomScale - 1) * height * 0.5 * 0.85);

      const fromX = direction === 'right' ? panX : direction === 'left' ? -panX : 0;
      const toX = direction === 'right' ? -panX : direction === 'left' ? panX : 0;
      const fromY = direction === 'down' ? panY : direction === 'up' ? -panY : 0;
      const toY = direction === 'down' ? -panY : direction === 'up' ? panY : 0;

      pushKeyCommands(
        commands,
        clipId,
        'scale',
        [
          { at: 0, value: zoomScale, ease: 'easeInOut' },
          { at: endFrame, value: zoomScale, ease: 'linear' },
        ],
        endFrame,
      );
      pushKeyCommands(
        commands,
        clipId,
        'x',
        [
          { at: 0, value: fromX, ease: 'easeInOut' },
          { at: endFrame, value: toX, ease: 'linear' },
        ],
        endFrame,
      );
      pushKeyCommands(
        commands,
        clipId,
        'y',
        [
          { at: 0, value: fromY, ease: 'easeInOut' },
          { at: endFrame, value: toY, ease: 'linear' },
        ],
        endFrame,
      );
      break;
    }
  }

  const label = PRESET_LABEL[opts.preset];
  const createdTrack = Boolean(trackCommand);
  const trackNote = createdTrack ? 'new top camera track' : 'top camera track';
  const dirNote = opts.preset === 'panReveal' ? ` (${opts.direction ?? 'right'})` : '';
  const summary = `${label}${dirNote} on ${trackNote} (${start}-${start + length - 1}f)`;

  return { commands, cameraTrackId, clipId, summary, createdTrack };
}
