// Curated, deterministic keyframe motion choreography presets. Pure functions emitting key.set / key.remove commands.
import { z } from 'zod';
import { type Command, CommandSchema } from './commands';
import { type Channel, type Clip, type Easing, MAX_FRAMES } from './model';

export const MOTION_PRESET_CATEGORIES = ['entrance', 'emphasis', 'exit', 'camera'] as const;
export const MotionPresetCategorySchema = z.enum(MOTION_PRESET_CATEGORIES);
export type MotionPresetCategory = z.infer<typeof MotionPresetCategorySchema>;

export const MOTION_PRESET_IDS = [
  // Entrance
  'heroPopIn',
  'slideUpReveal',
  'elasticDrop',
  'flipIn3d',
  'glideFromLeft',
  // Emphasis
  'gentleFloat',
  'pulseAttention',
  'subtleTilt',
  // Exit
  'smoothFadeOut',
  'slideDownExit',
  'zoomOutExit',
  // Camera
  'cinematicPushIn',
  'dramaticFocusZoom',
] as const;
export const MotionPresetIdSchema = z.enum(MOTION_PRESET_IDS);
export type MotionPresetId = z.infer<typeof MotionPresetIdSchema>;

export const MotionPresetOptionsSchema = z.strictObject({
  durationFrames: z.number().int().min(1).max(MAX_FRAMES).optional(),
  intensity: z.number().finite().min(0).max(5).optional(),
  replaceExisting: z.boolean().optional(),
  offsetFrames: z.number().int().min(0).max(MAX_FRAMES).optional(),
});
export type MotionPresetOptions = z.infer<typeof MotionPresetOptionsSchema>;

export type MotionPresetDefinition = {
  id: MotionPresetId;
  label: string;
  category: MotionPresetCategory;
  description: string;
  channels: readonly Channel[];
  defaultDurationFrames: number;
};

type KeySpec = {
  t: number; // normalized [0, 1] inside the preset window
  value: number;
  ease: Easing;
};

type PresetBlueprint = MotionPresetDefinition & {
  anchor: 'start' | 'end' | 'center' | 'full';
  build: (ctx: {
    start: number;
    end: number;
    intensity: number;
  }) => Partial<Record<Channel, KeySpec[] | { at: number; value: number; ease: Easing }[]>>;
};

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const scaleFrom1 = (target: number, intensity: number) =>
  Math.max(0.05, round4(1 + (target - 1) * intensity));
const offsetVal = (target: number, intensity: number) => round4(target * intensity);

const BLUEPRINTS: readonly PresetBlueprint[] = [
  // Entrance
  {
    id: 'heroPopIn',
    label: 'Pop In',
    category: 'entrance',
    description: 'Scale 0.82 to 1.0 with overshoot pop and fade in.',
    channels: ['scale', 'opacity'],
    defaultDurationFrames: 18,
    anchor: 'start',
    build: ({ intensity }) => ({
      scale: [
        { t: 0, value: scaleFrom1(0.82, intensity), ease: 'backOut' },
        { t: 1, value: 1, ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 0, ease: 'easeOut' },
        { t: 0.7, value: 1, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'slideUpReveal',
    label: 'Slide Up',
    category: 'entrance',
    description: 'Smooth upward reveal from +90 px with fade in.',
    channels: ['y', 'opacity'],
    defaultDurationFrames: 20,
    anchor: 'start',
    build: ({ intensity }) => ({
      y: [
        { t: 0, value: offsetVal(90, intensity), ease: 'easeOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 0, ease: 'easeOut' },
        { t: 0.8, value: 1, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'elasticDrop',
    label: 'Elastic Drop',
    category: 'entrance',
    description: 'Drops from -140 px with elastic settle.',
    channels: ['y'],
    defaultDurationFrames: 28,
    anchor: 'start',
    build: ({ intensity }) => ({
      y: [
        { t: 0, value: offsetVal(-140, intensity), ease: 'elasticOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'flipIn3d',
    label: '3D Flip',
    category: 'entrance',
    description: 'Rotates in around Y from -35 deg with overshoot and fade in.',
    channels: ['rotateY', 'opacity'],
    defaultDurationFrames: 22,
    anchor: 'start',
    build: ({ intensity }) => ({
      rotateY: [
        { t: 0, value: offsetVal(-35, intensity), ease: 'backOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 0, ease: 'easeOut' },
        { t: 0.65, value: 1, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'glideFromLeft',
    label: 'Glide Left',
    category: 'entrance',
    description: 'Glides smoothly from -160 px left with fade in.',
    channels: ['x', 'opacity'],
    defaultDurationFrames: 22,
    anchor: 'start',
    build: ({ intensity }) => ({
      x: [
        { t: 0, value: offsetVal(-160, intensity), ease: 'easeOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 0, ease: 'easeOut' },
        { t: 0.75, value: 1, ease: 'linear' },
      ],
    }),
  },

  // Emphasis
  {
    id: 'gentleFloat',
    label: 'Float',
    category: 'emphasis',
    description: 'Multi-key sinusoidal vertical hover across the clip.',
    channels: ['y'],
    defaultDurationFrames: 90,
    anchor: 'full',
    build: ({ start, end, intensity }) => {
      const span = Math.max(1, end - start);
      const amp = 14 * intensity;
      const cycles = Math.max(1, Math.round(span / 60));
      const segments = Math.min(16, Math.max(4, cycles * 4));
      const keys: { at: number; value: number; ease: Easing }[] = [];
      for (let i = 0; i <= segments; i++) {
        const ratio = i / segments;
        const at = start + Math.round(span * ratio);
        const raw = Math.sin(ratio * Math.PI * 2 * cycles) * amp;
        const value = i === 0 || i === segments ? 0 : round4(raw);
        keys.push({ at, value, ease: i === segments ? 'linear' : 'easeInOut' });
      }
      return { y: keys };
    },
  },
  {
    id: 'pulseAttention',
    label: 'Pulse',
    category: 'emphasis',
    description: 'Subtle scale pulse from 1.0 to 1.06 and back.',
    channels: ['scale'],
    defaultDurationFrames: 24,
    anchor: 'center',
    build: ({ intensity }) => ({
      scale: [
        { t: 0, value: 1, ease: 'backOut' },
        { t: 0.45, value: scaleFrom1(1.06, intensity), ease: 'easeInOut' },
        { t: 1, value: 1, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'subtleTilt',
    label: 'Tilt',
    category: 'emphasis',
    description: 'Gentle rock from -2 deg to +2 deg and back to 0.',
    channels: ['rotate'],
    defaultDurationFrames: 36,
    anchor: 'center',
    build: ({ intensity }) => ({
      rotate: [
        { t: 0, value: offsetVal(-2, intensity), ease: 'easeInOut' },
        { t: 0.5, value: offsetVal(2, intensity), ease: 'easeInOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
    }),
  },

  // Exit
  {
    id: 'smoothFadeOut',
    label: 'Fade Out',
    category: 'exit',
    description: 'Smooth opacity fade from 1 to 0 at clip end.',
    channels: ['opacity'],
    defaultDurationFrames: 18,
    anchor: 'end',
    build: () => ({
      opacity: [
        { t: 0, value: 1, ease: 'easeInOut' },
        { t: 1, value: 0, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'slideDownExit',
    label: 'Slide Down',
    category: 'exit',
    description: 'Slides down +90 px while fading out.',
    channels: ['y', 'opacity'],
    defaultDurationFrames: 20,
    anchor: 'end',
    build: ({ intensity }) => ({
      y: [
        { t: 0, value: 0, ease: 'easeIn' },
        { t: 1, value: offsetVal(90, intensity), ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 1, ease: 'easeIn' },
        { t: 1, value: 0, ease: 'linear' },
      ],
    }),
  },
  {
    id: 'zoomOutExit',
    label: 'Zoom Out',
    category: 'exit',
    description: 'Scales down to 0.88 while fading out.',
    channels: ['scale', 'opacity'],
    defaultDurationFrames: 18,
    anchor: 'end',
    build: ({ intensity }) => ({
      scale: [
        { t: 0, value: 1, ease: 'easeIn' },
        { t: 1, value: scaleFrom1(0.88, intensity), ease: 'linear' },
      ],
      opacity: [
        { t: 0, value: 1, ease: 'easeIn' },
        { t: 1, value: 0, ease: 'linear' },
      ],
    }),
  },

  // Camera
  {
    id: 'cinematicPushIn',
    label: 'Push In',
    category: 'camera',
    description: 'Slow cinematic zoom from 1.0 to 1.14 across the clip.',
    channels: ['scale'],
    defaultDurationFrames: 90,
    anchor: 'full',
    build: ({ intensity }) => ({
      scale: [
        { t: 0, value: 1, ease: 'easeInOut' },
        { t: 1, value: scaleFrom1(1.14, intensity), ease: 'linear' },
      ],
    }),
  },
  {
    id: 'dramaticFocusZoom',
    label: 'Focus Zoom',
    category: 'camera',
    description: 'Zooms in to 1.45, holds for emphasis, then eases back to 1.0.',
    channels: ['scale'],
    defaultDurationFrames: 72,
    anchor: 'full',
    build: ({ intensity }) => ({
      scale: [
        { t: 0, value: 1, ease: 'easeInOut' },
        { t: 0.28, value: scaleFrom1(1.45, intensity), ease: 'hold' },
        { t: 0.72, value: scaleFrom1(1.45, intensity), ease: 'easeInOut' },
        { t: 1, value: 1, ease: 'linear' },
      ],
    }),
  },
];

export const MOTION_PRESETS: readonly MotionPresetDefinition[] = BLUEPRINTS.map(
  ({ anchor: _a, build: _b, ...def }) => def,
);

const BLUEPRINT_MAP = new Map<MotionPresetId, PresetBlueprint>(BLUEPRINTS.map((bp) => [bp.id, bp]));

export function getMotionPreset(id: MotionPresetId): MotionPresetDefinition {
  const bp = BLUEPRINT_MAP.get(id);
  if (!bp) throw new Error(`Unknown motion preset: ${String(id)}`);
  const { anchor: _a, build: _b, ...def } = bp;
  return def;
}

function isAbsoluteKey(
  k: KeySpec | { at: number; value: number; ease: Easing },
): k is { at: number; value: number; ease: Easing } {
  return 'at' in k;
}

/**
 * Emit validated `key.set` (and optional `key.remove` when `replaceExisting` is true) commands
 * that apply a motion choreography preset to `clip` strictly inside `[clip.in, clip.in + clip.length - 1]`.
 */
export function buildMotionPresetCommands(
  clip: Pick<Clip, 'id' | 'in' | 'length' | 'keys'>,
  presetId: MotionPresetId,
  opts: MotionPresetOptions = {},
): Command[] {
  const parsedId = MotionPresetIdSchema.parse(presetId);
  const parsedOpts = MotionPresetOptionsSchema.parse(opts);
  const bp = BLUEPRINT_MAP.get(parsedId);
  if (!bp) throw new Error(`Unknown motion preset: ${parsedId}`);

  const intensity = parsedOpts.intensity ?? 1;
  const replaceExisting = parsedOpts.replaceExisting ?? false;
  const clipStart = clip.in;
  const clipLast = clip.in + Math.max(1, clip.length) - 1;
  const maxSpan = Math.max(0, clipLast - clipStart);

  const requestedDur = parsedOpts.durationFrames ?? bp.defaultDurationFrames;
  const durSpan =
    bp.anchor === 'full' && parsedOpts.durationFrames === undefined
      ? maxSpan
      : Math.min(maxSpan, Math.max(0, requestedDur - 1));

  let start: number;
  let end: number;
  if (parsedOpts.offsetFrames !== undefined) {
    const clampedOffset = Math.min(maxSpan, Math.max(0, parsedOpts.offsetFrames));
    start = clipStart + clampedOffset;
    end = Math.min(clipLast, start + durSpan);
  } else if (bp.anchor === 'start') {
    start = clipStart;
    end = Math.min(clipLast, start + durSpan);
  } else if (bp.anchor === 'end') {
    end = clipLast;
    start = Math.max(clipStart, end - durSpan);
  } else if (bp.anchor === 'center') {
    const center = clipStart + Math.floor(maxSpan / 2);
    start = Math.max(clipStart, center - Math.floor(durSpan / 2));
    end = Math.min(clipLast, start + durSpan);
  } else {
    start = clipStart;
    end = Math.min(clipLast, start + durSpan);
  }

  const rawChannels = bp.build({ start, end, intensity });
  const commands: Command[] = [];

  for (const channel of bp.channels) {
    const specs = rawChannels[channel];
    if (!specs || specs.length === 0) continue;

    if (replaceExisting) {
      const existing = clip.keys[channel] ?? [];
      for (const oldKey of existing) {
        commands.push(
          CommandSchema.parse({
            op: 'key.remove',
            id: clip.id,
            channel,
            at: oldKey.at,
          }),
        );
      }
    }

    const span = end - start;
    // Deduplicate by `at` frame so short clips never emit duplicate timestamps for the same channel.
    const byAt = new Map<number, { at: number; value: number; ease: Easing }>();
    for (const spec of specs) {
      const rawAt = isAbsoluteKey(spec) ? spec.at : start + Math.round(span * spec.t);
      const at = Math.min(clipLast, Math.max(clipStart, rawAt));
      byAt.set(at, { at, value: round4(spec.value), ease: spec.ease });
    }
    const sorted = [...byAt.values()].sort((a, b) => a.at - b.at);
    for (const key of sorted) {
      commands.push(
        CommandSchema.parse({
          op: 'key.set',
          id: clip.id,
          channel,
          key,
        }),
      );
    }
  }

  return commands;
}

/**
 * Emit staggered entrance commands across multiple clips in order, offsetting each clip's
 * preset start by `index * staggerFrames` (clamped safely inside each clip's source window).
 */
export function buildStaggeredEntranceCommands(
  clips: readonly Pick<Clip, 'id' | 'in' | 'length' | 'keys'>[],
  presetId: MotionPresetId,
  staggerFrames: number,
  opts: Omit<MotionPresetOptions, 'offsetFrames'> = {},
): Command[] {
  const step = Math.max(0, Math.round(staggerFrames));
  const commands: Command[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    if (!clip) continue;
    commands.push(
      ...buildMotionPresetCommands(clip, presetId, {
        ...opts,
        offsetFrames: i * step,
      }),
    );
  }
  return commands;
}
