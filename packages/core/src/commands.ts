// The closed command vocabulary. The UI, the inspector, HTTP, MCP and tests all use these schemas.
// Owner: lane B (domain). Adding a variant is a contract change: ask the lead.
import { z } from 'zod';
import { FieldsSchema, PropsSchema } from './fields';
import {
  AssetSchema,
  ChannelSchema,
  ClipSchema,
  ComponentRefSchema,
  FrameSchema,
  IdSchema,
  KeyChannelSchema,
  KeySchema,
  LengthSchema,
  TrackKindSchema,
  TransitionSchema,
} from './model';

export const CommandSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('track.add'),
    id: IdSchema,
    kind: TrackKindSchema,
    name: z.string().min(1).max(64),
    /** Insert position in tracks (back to front). Default: on top. */
    index: z.number().int().min(0).optional(),
  }),
  /** Reorder: the track ends at `index` in tracks (back to front), clamped to the last position. Locked tracks may move. */
  z.strictObject({ op: z.literal('track.move'), id: IdSchema, index: z.number().int().min(0) }),
  z.strictObject({
    op: z.literal('track.update'),
    id: IdSchema,
    name: z.string().min(1).max(64).optional(),
    locked: z.boolean().optional(),
    muted: z.boolean().optional(),
    hidden: z.boolean().optional(),
  }),
  /**
   * Define a generated motion component from TSX plus its fields. The server compiles the source (packages/sandbox
   * `compileDefinition`) and passes a `PreparedDefinition` to the writer; the reducer rejects an unprepared one.
   * Redefining an existing id is rejected: a changed component gets a new id (then `clip.component`).
   */
  z.strictObject({
    op: z.literal('motion.define'),
    id: IdSchema,
    name: z.string().min(1).max(64),
    source: z
      .string()
      .min(1)
      .max(32 * 1024),
    /** Editable props of the component, as data (ADR-005). Never extracted from or executed in the TSX. */
    fields: FieldsSchema,
  }),
  z.strictObject({ op: z.literal('clip.add'), clip: ClipSchema }),
  z.strictObject({ op: z.literal('clip.remove'), id: IdSchema }),
  /** Move to `start` on `trackId` (same or another compatible track). */
  z.strictObject({ op: z.literal('clip.move'), id: IdSchema, trackId: IdSchema, start: FrameSchema }),
  /**
   * New timeline window. `in` shifts by (newStart - oldStart), so a left trim keeps the content in place.
   * Rejected if the source window goes out of range (media length, or designDurationInFrames for motion).
   */
  z.strictObject({ op: z.literal('clip.trim'), id: IdSchema, start: FrameSchema, length: LengthSchema }),
  /** Split at absolute timeline frame `at`, strictly inside the clip. The right piece gets id `rightId`. */
  z.strictObject({ op: z.literal('clip.split'), id: IdSchema, at: FrameSchema, rightId: IdSchema }),
  /**
   * Place `ids` end to end on `trackId` from `start`, in the given order, closing gaps. Source windows are kept.
   * Clips not listed never move. Transitions between packed clips are removed (hard cuts).
   */
  z.strictObject({
    op: z.literal('clips.concat'),
    ids: z.array(IdSchema).min(1).max(500),
    trackId: IdSchema,
    start: FrameSchema,
  }),
  /** Change a motion clip's component (and its props, revalidated against the new fields). */
  z.strictObject({
    op: z.literal('clip.component'),
    id: IdSchema,
    component: ComponentRefSchema,
    props: PropsSchema.default({}),
  }),
  /** Patch a motion clip's props; the merged props are revalidated against the component's fields. */
  z.strictObject({ op: z.literal('clip.props'), id: IdSchema, patch: PropsSchema }),
  /** Set the design duration of a motion clip. Requires in + length <= designDurationInFrames. */
  z.strictObject({ op: z.literal('clip.retime'), id: IdSchema, designDurationInFrames: LengthSchema }),
  /** Static value of a channel (used when the channel has no keys). */
  z.strictObject({
    op: z.literal('clip.value'),
    id: IdSchema,
    channel: ChannelSchema,
    value: z.number().finite(),
  }),
  /** Set (insert or replace at the same `at`) a key. `key.at` is in source frames. */
  z.strictObject({ op: z.literal('key.set'), id: IdSchema, channel: KeyChannelSchema, key: KeySchema }),
  z.strictObject({ op: z.literal('key.remove'), id: IdSchema, channel: KeyChannelSchema, at: FrameSchema }),
  z.strictObject({ op: z.literal('caption.text'), id: IdSchema, text: z.string().max(500) }),
  z.strictObject({ op: z.literal('transition.set'), transition: TransitionSchema }),
  z.strictObject({ op: z.literal('transition.remove'), id: IdSchema }),
  z.strictObject({ op: z.literal('marker.set'), id: IdSchema, at: FrameSchema, label: z.string().max(100) }),
  z.strictObject({ op: z.literal('marker.remove'), id: IdSchema }),
  z.strictObject({ op: z.literal('project.rename'), name: z.string().min(1).max(100) }),
]);
export type Command = z.infer<typeof CommandSchema>;
export type CommandOp = Command['op'];

/** Commands only trusted server code may issue (never accepted from HTTP clients or agents). The asset import
 * route stages and probes the bytes, then commits `asset.register` through the same writer. */
export const InternalCommandSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('asset.register'), asset: AssetSchema }),
]);

/**
 * What an agent may put in a proposal: every public command plus `asset.register` for an image that the
 * server already stored (`image_generate`). The server checks that the media file exists in the project's
 * store when the proposal is created. HTTP edits still reject `asset.register`.
 */
export const ProposalCommandSchema = z.discriminatedUnion('op', [
  ...CommandSchema.options,
  z.strictObject({
    op: z.literal('asset.register'),
    asset: AssetSchema.extend({ kind: z.literal('image'), length: z.null() }),
  }),
]);
export type ProposalCommand = z.infer<typeof ProposalCommandSchema>;

export const BatchSchema = z.strictObject({
  projectId: IdSchema,
  /** The revision the commands were made against. A different current revision fails with STALE_REVISION. */
  expectedRevision: z.number().int().min(0),
  /** Idempotency key. A retry with the same id and payload returns the first receipt. */
  requestId: IdSchema,
  commands: z.array(CommandSchema).min(1).max(100),
  /** Short history label, e.g. "Split clip". Defaults to a label derived from the commands. */
  label: z.string().max(100).optional(),
});
export type Batch = z.infer<typeof BatchSchema>;

export type InternalCommand = z.infer<typeof InternalCommandSchema>;
/** What the reducer accepts: public commands plus internal ones. */
export type AnyCommand = Command | InternalCommand;
