// The project document. Pure data, validated by Zod. Time is in integer frames at the project fps.
// Owner: lane B (domain). Changing a shape here is a contract change: ask the lead (SPEC.md, "Contracts").
import { z } from 'zod';
import { FieldsSchema, PropsSchema } from './fields';

export const FPS = 30;
/** One hour at 30 fps. Every frame value is bounded by this. */
export const MAX_FRAMES = 60 * 60 * FPS;

export const FrameSchema = z.number().int().min(0).max(MAX_FRAMES);
export type Frame = z.infer<typeof FrameSchema>;
export const LengthSchema = z.number().int().min(1).max(MAX_FRAMES);

/** `<prefix>_<suffix>`, e.g. `clip_3f2a...`. Prefixes: prj, trk, clip, ast, cmp, trn, mrk, prop, req, run. */
export const IdSchema = z.string().regex(/^[a-z]{2,5}_[A-Za-z0-9-]{1,64}$/, 'ids look like clip_<uuid>');
export type Id = z.infer<typeof IdSchema>;

export const PresetSchema = z.enum(['9:16', '16:9']);
export type Preset = z.infer<typeof PresetSchema>;
export const PRESET_SIZE: Record<Preset, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export const TrackKindSchema = z.enum(['video', 'overlay', 'audio', 'caption']);
export type TrackKind = z.infer<typeof TrackKindSchema>;

export const TrackSchema = z.strictObject({
  id: IdSchema,
  kind: TrackKindSchema,
  name: z.string().min(1).max(64),
  locked: z.boolean().default(false),
  muted: z.boolean().default(false),
  hidden: z.boolean().default(false),
});
export type Track = z.infer<typeof TrackSchema>;

/** Animatable channels. Defaults: x 0, y 0 (px from centre), scale 1, rotate/rotateX/rotateY 0 (deg), opacity 1, volume 1. */
export const ChannelSchema = z.enum(['x', 'y', 'scale', 'rotate', 'rotateX', 'rotateY', 'opacity', 'volume']);
export type Channel = z.infer<typeof ChannelSchema>;
export const CHANNEL_DEFAULTS: Record<Channel, number> = {
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  rotateX: 0,
  rotateY: 0,
  opacity: 1,
  volume: 1,
};

/** A keyed property: a transform `Channel`, or `prop:<fieldName>` for a number field of a motion clip's component. */
export const PROP_CHANNEL_RE = /^prop:[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
export const KeyChannelSchema = z.union([
  ChannelSchema,
  z.string().regex(PROP_CHANNEL_RE, 'use a channel or prop:<fieldName>'),
]);
export type KeyChannel = z.infer<typeof KeyChannelSchema>;
/** Field name of a `prop:<name>` key channel, else undefined. */
export function propChannelField(channel: string): string | undefined {
  return PROP_CHANNEL_RE.test(channel) ? channel.slice(5) : undefined;
}

export const EasingSchema = z.union([
  z.enum([
    'linear',
    'hold',
    'easeIn',
    'easeOut',
    'easeInOut',
    // Overshoot presets: back* leave the 0..1 range briefly, elasticOut rings, bounceOut lands and rebounds.
    'backOut',
    'backIn',
    'backInOut',
    'elasticOut',
    'bounceOut',
  ]),
  z.strictObject({ bezier: z.tuple([z.number(), z.number(), z.number(), z.number()]) }),
]);
export type Easing = z.infer<typeof EasingSchema>;

/** A keyframe. `at` is in SOURCE frames (the same clock as `clip.in`), so keys survive split and trim. */
export const KeySchema = z.strictObject({
  at: FrameSchema,
  value: z.number().finite(),
  ease: EasingSchema.default('linear'),
});
export type Key = z.infer<typeof KeySchema>;

const ClipBaseShape = {
  id: IdSchema,
  trackId: IdSchema,
  /** First timeline frame of the clip. */
  start: FrameSchema,
  /** Number of frames the clip occupies on the timeline. */
  length: LengthSchema,
  /** Source offset: timeline frame t samples source frame `in + (t - start)`. */
  in: FrameSchema.default(0),
  values: z.partialRecord(ChannelSchema, z.number().finite()).default({}),
  keys: z.record(KeyChannelSchema, z.array(KeySchema).max(256)).default({}),
};

export const BuiltinIdSchema = z.enum(['title', 'lowerThird', 'counter', 'quote', 'endCard']);
export type BuiltinId = z.infer<typeof BuiltinIdSchema>;

/**
 * Id of a trusted template in the extensible template library (`TEMPLATE_CATALOG`). Unlike the five locked built-ins,
 * the set grows over time, so the schema only checks the shape; `fieldsFor` resolves it and validation reports an
 * unknown id as NOT_FOUND.
 */
export const TemplateIdSchema = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]{1,31}$/, 'template ids look like typeText');
export type TemplateId = z.infer<typeof TemplateIdSchema>;

export const ComponentRefSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('builtin'), id: BuiltinIdSchema }),
  z.strictObject({ type: z.literal('template'), id: TemplateIdSchema }),
  z.strictObject({ type: z.literal('generated'), id: IdSchema }),
]);
export type ComponentRef = z.infer<typeof ComponentRefSchema>;

export const MediaClipSchema = z.strictObject({
  ...ClipBaseShape,
  kind: z.enum(['video', 'audio', 'image']),
  assetId: IdSchema,
});
export const MotionClipSchema = z.strictObject({
  ...ClipBaseShape,
  kind: z.literal('motion'),
  component: ComponentRefSchema,
  props: PropsSchema.default({}),
  /** The animation's own length. Split pieces keep it, so the right half continues the animation. */
  designDurationInFrames: LengthSchema,
});
export const CaptionClipSchema = z.strictObject({
  ...ClipBaseShape,
  kind: z.literal('caption'),
  text: z.string().max(500),
});
export const ClipSchema = z.discriminatedUnion('kind', [
  MediaClipSchema,
  MotionClipSchema,
  CaptionClipSchema,
]);
export type MediaClip = z.infer<typeof MediaClipSchema>;
export type MotionClip = z.infer<typeof MotionClipSchema>;
export type CaptionClip = z.infer<typeof CaptionClipSchema>;
export type Clip = z.infer<typeof ClipSchema>;
export type ClipKind = Clip['kind'];

/** Which clip kinds each track kind accepts. */
export const TRACK_ACCEPTS: Record<TrackKind, readonly ClipKind[]> = {
  video: ['video', 'image', 'motion'],
  overlay: ['video', 'image', 'motion'],
  audio: ['audio'],
  caption: ['caption'],
};

export const AssetSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(200),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  mime: z.string().max(100),
  kind: z.enum(['video', 'audio', 'image']),
  /** Length in project frames, rounded down. Null for images. */
  length: LengthSchema.nullable(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

/**
 * A generated motion component. `source` is the agent's TSX. `compiled` is the sandbox-ready JS that only the
 * server produces (agents never supply it). `fields` comes from the `motion.define` command as data (ADR-005).
 */
export const MotionDefinitionSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(64),
  source: z.string().max(32 * 1024),
  compiled: z.string().max(256 * 1024),
  fields: FieldsSchema,
});
export type MotionDefinition = z.infer<typeof MotionDefinitionSchema>;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * Optional look of a transition. `direction` is the way the edge (and the new scene) travels. Absent options
 * keep each kind's original look. See docs/transitions.md.
 */
export const TransitionOptionsSchema = z.strictObject({
  direction: z.enum(['left', 'right', 'up', 'down']).optional(),
  edge: z.enum(['none', 'soft', 'glow', 'halftone', 'wavy']).optional(),
  edgeColor: z.string().regex(HEX_COLOR).optional(),
  edgeColor2: z.string().regex(HEX_COLOR).optional(),
  edgeWidth: z.number().min(0).max(400).optional(),
  waves: z.number().min(0).max(12).optional(),
  amplitude: z.number().min(0).max(2000).optional(),
  centerX: z.number().min(0).max(1).optional(),
  centerY: z.number().min(0).max(1).optional(),
  easing: z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut']).optional(),
});
export type TransitionOptions = z.infer<typeof TransitionOptionsSchema>;

/**
 * A transition between two adjacent clips on one track (M5). The clips overlap by exactly `frames`; the later clip
 * is composited over the earlier with progress 0 -> 1.
 */
export const TransitionSchema = z.strictObject({
  id: IdSchema,
  left: IdSchema,
  right: IdSchema,
  frames: z.number().int().min(2).max(MAX_FRAMES),
  kind: z.enum([
    'fade',
    'wipe',
    'slide',
    'wave',
    'iris',
    'push',
    'zoom',
    'blur',
    'glitch',
    'flip',
    'whipPan',
    'filmBurn',
    'gridWipe',
    'zoomBlur',
    'halftoneSpiral',
  ]),
  options: TransitionOptionsSchema.optional(),
});
export type Transition = z.infer<typeof TransitionSchema>;

export const MarkerSchema = z.strictObject({
  id: IdSchema,
  at: FrameSchema,
  label: z.string().max(100),
});
export type Marker = z.infer<typeof MarkerSchema>;

export const ProjectSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: IdSchema,
  name: z.string().min(1).max(100),
  /** Increments exactly once per accepted batch, undo or redo. Never goes backwards. */
  revision: z.number().int().min(0),
  fps: z.literal(FPS),
  preset: PresetSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  assets: z.record(IdSchema, AssetSchema),
  components: z.record(IdSchema, MotionDefinitionSchema),
  /** Back to front: tracks[0] renders first (bottom). */
  tracks: z.array(TrackSchema).max(32),
  clips: z.record(IdSchema, ClipSchema),
  transitions: z.record(IdSchema, TransitionSchema),
  markers: z.record(IdSchema, MarkerSchema),
});
export type Project = z.infer<typeof ProjectSchema>;
