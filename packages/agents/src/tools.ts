// The agent tool vocabulary. MCP (`McpServer.registerTool`) and in-process agents use these exact names and
// schemas. Only `edit_propose` changes anything, and it only creates a proposal: the user applies it in the UI.
// There is deliberately no edit_apply, edit_undo or export tool for agents. Owner: lane H.
import {
  type Asset,
  CommandSchema,
  IdSchema,
  type Project,
  type Proposal,
  ProposalCommandSchema,
  ProposeInputSchema,
} from '@motion-studio/core';
import { z } from 'zod';
import type { CatalogSearchResult } from './catalog';

export const TOOL_NAMES = [
  'timeline_summary',
  'timeline_read',
  'components_list',
  'motion_read',
  'edit_propose',
  'proposal_read',
  'frame_preview',
  'visual_critique',
  'image_generate',
  // Lane FX10: discovery, guide and chat attachments.
  'catalog_search',
  'guide_read',
  'attachment_read',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const TIMELINE_SECTIONS = ['assets', 'components', 'clips', 'transitions', 'markers'] as const;
export type TimelineSection = (typeof TIMELINE_SECTIONS)[number];

export const ToolInputSchemas = {
  /** Compact map of the timeline (ids, order, positions) that fits agent tool-output limits. Call it first. */
  timeline_summary: z.strictObject({
    projectId: IdSchema,
    offset: z.number().int().nonnegative().optional(),
  }),
  /**
   * The project without generated sources and compiled code, plus duration and the built-in catalog. All filters are
   * optional and combine with AND. `from`/`to` keep clips overlapping the frame range [from, to) and markers in it.
   */
  timeline_read: z.strictObject({
    projectId: IdSchema,
    trackIds: z.array(IdSchema).max(64).optional(),
    clipIds: z.array(IdSchema).max(500).optional(),
    from: z.number().int().min(0).optional(),
    to: z.number().int().min(0).optional(),
    include: z.array(z.enum(TIMELINE_SECTIONS)).max(TIMELINE_SECTIONS.length).optional(),
  }),
  /** Built-in templates and generated components with their fields (what props each accepts). */
  components_list: z.strictObject({ projectId: IdSchema }),
  /** Source and fields of one generated component. */
  motion_read: z.strictObject({ projectId: IdSchema, componentId: IdSchema }),
  /** Create a proposal: an ordered command batch plus a rationale, against `expectedRevision`. */
  edit_propose: ProposeInputSchema,
  proposal_read: z.strictObject({ projectId: IdSchema, proposalId: IdSchema }),
  /** A PNG still of committed state, or of a pending proposal, at a frame. M7. */
  frame_preview: z.strictObject({
    projectId: IdSchema,
    proposalId: IdSchema.optional(),
    frame: z.number().int().min(0),
    scale: z.union([z.literal(0.25), z.literal(0.5), z.literal(1)]).default(0.5),
  }),
  /** Run visual self-critique across sampled frames, optionally against a reference asset. */
  visual_critique: z.strictObject({
    projectId: IdSchema,
    proposalId: IdSchema.optional(),
    frames: z.array(z.number().int().min(0)).min(1).max(12).optional(),
    count: z.number().int().min(2).max(12).default(6),
    fromFrame: z.number().int().min(0).optional(),
    toFrame: z.number().int().min(0).optional(),
    scale: z.number().min(0.1).max(1).default(0.5),
    referenceAssetId: IdSchema.optional(),
    includeSheet: z.boolean().default(true),
  }),
  /** Generate an image on the configured endpoint and store it. Never edits the project. */
  image_generate: z.strictObject({
    projectId: IdSchema,
    prompt: z.string().trim().min(1).max(4000),
    size: z.enum(['1024x1024', '1024x1536', '1536x1024', 'auto']).default('1024x1024'),
    model: z.string().trim().min(1).max(200).optional(),
    name: z.string().trim().min(1).max(160).optional(),
  }),
  /** Search templates (and list transitions, channels, easings, rules). Lane FX10. */
  catalog_search: z.strictObject({
    projectId: IdSchema,
    query: z.string().max(200).optional(),
    category: z.string().max(64).optional(),
    ids: z.array(z.string().max(64)).max(20).optional(),
    offset: z.number().int().nonnegative().optional(),
  }),
  guide_read: z.strictObject({ projectId: IdSchema.optional(), topic: z.string().max(100).optional() }),
  attachment_read: z.strictObject({ projectId: IdSchema, name: z.string().min(1).max(120) }),
} satisfies Record<ToolName, z.ZodType>;

export type ToolInputs = { [K in ToolName]: z.input<(typeof ToolInputSchemas)[K]> };

type CatalogEntry = {
  id: string;
  name: string;
  description: string;
  fields: unknown;
  defaultDurationInFrames: number;
};

/**
 * What `timeline_read` returns. `revision` and `tracks` come first. Sections left out by `include` or reduced by
 * a filter are absent or smaller; `durationInFrames` always describes the whole project.
 */
export type PublicSnapshot = Omit<Project, 'components' | 'assets' | 'clips' | 'transitions' | 'markers'> & {
  components?: Record<string, { id: string; name: string; fields: Project['components'][string]['fields'] }>;
  assets?: Project['assets'];
  clips?: Project['clips'];
  transitions?: Project['transitions'];
  markers?: Project['markers'];
  durationInFrames: number;
  builtins?: CatalogEntry[];
  /** The extensible template library; use component {type:"template",id}. */
  templates?: (CatalogEntry & { category: string })[];
};

export type TimelineSummaryClip = {
  id: string;
  kind: string;
  start: number;
  length: number;
  /** Motion: `builtin:<id>`, `template:<id>` or `generated:<cmp id>`. Media: asset name. Caption: text excerpt. */
  ref: string;
};
export type TimelineSummary = {
  /** Array position is the track index. Always complete, before paged details. */
  trackIds: string[];
  nextOffset: number | null;
  revision: number;
  projectId: string;
  fps: number;
  preset: string;
  durationInFrames: number;
  tracks: {
    index: number;
    id: string;
    name: string;
    kind: string;
    locked: boolean;
    hidden: boolean;
    clips: TimelineSummaryClip[];
    transitions: { id: string; left: string; right: string; frames: number; kind: string }[];
  }[];
  markers: { id: string; at: number; label: string }[];
};

export type ToolOutputs = {
  timeline_summary: TimelineSummary;
  timeline_read: PublicSnapshot;
  components_list: {
    builtins: PublicSnapshot['builtins'];
    templates: PublicSnapshot['templates'];
    generated: { id: string; name: string; fields: unknown }[];
  };
  motion_read: { id: string; name: string; source: string; fields: unknown };
  edit_propose:
    | {
        ok: true;
        proposal: Proposal /** Soft layout hints (at most 10); never blocking. */;
        hints?: string[];
      }
    | { ok: false; error: import('@motion-studio/core').EditError };
  proposal_read: Proposal;
  frame_preview: { pngBase64: string; frame: number; revision: number; note?: string };
  visual_critique: {
    scores: {
      scale: number;
      layout: number;
      typography: number;
      colour: number;
      motion: number;
      timing: number;
      contrast: number;
      overall: number;
    };
    readyToShip: boolean;
    polishChecklist: {
      noBlankFrames: boolean;
      subjectScaleHealthy: boolean;
      titleSafeClear: boolean;
      contrastReadable: boolean;
      motionPresent: boolean;
      paletteMatched: boolean;
      timingBalanced: boolean;
    };
    issues: {
      severity: 'critical' | 'major' | 'minor';
      dimension: 'scale' | 'layout' | 'typography' | 'colour' | 'motion' | 'timing' | 'contrast';
      frame: number | null;
      message: string;
      suggestion: string;
    }[];
    worstFrames: { frame: number; score: number; issues: number; reason: string }[];
    sampledFrames: number[];
    hasReference: boolean;
    revision: number;
    note?: string;
    contactSheetPngBase64?: string;
  };
  image_generate: {
    asset: Asset;
    /** Include this command, unchanged, in your `edit_propose` batch before any clip that uses the image. */
    command: { op: 'asset.register'; asset: Asset };
    /** The project revision when the image was stored (use the latest timeline_summary revision for edit_propose). */
    revision: number;
  };
  catalog_search: CatalogSearchResult;
  guide_read: { topic: string | null; topics: string[]; markdown: string };
  /** The attached image, scaled to at most 1280 px on its long side. */
  attachment_read: { name: string; mimeType: string; imageBase64: string; width?: number; height?: number };
};

/** Short descriptions shown to agents. Keep them actionable. */
export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  timeline_summary:
    'Call first for revision and all trackIds in index order. Clips, transitions and markers are paged. Pass nextOffset as offset until null, restarting if revision changes. Use revision as expectedRevision.',
  timeline_read:
    'Read full details (clip props and keyframes, assets, generated components, transitions, markers, built-in catalog). Large: call timeline_summary first, then narrow this with trackIds, clipIds, from/to frames (30 fps) or include (assets, components, clips, transitions, markers).',
  components_list:
    'List built-in motion templates, the template library (component {type:"template",id}) and generated components with the props (fields) each accepts.',
  motion_read: 'Read the TSX source and fields of a generated motion component.',
  edit_propose:
    'Propose an ordered batch of commands (clip.add, clip.trim, clip.split, clip.move, clips.concat, clip.props, motion.define, key.set, transition.set, ...) with a short rationale. key.set channel: x, y, scale, rotate, rotateX, rotateY, opacity, or `prop:<numberField>` to animate a number field of a motion clip over time (e.g. `prop:amplitude`, values within the field min and max). transition.set accepts optional options {direction left|right|up|down, edge none|soft|glow|halftone|wavy, edgeColor, edgeColor2 (hex), edgeWidth 0-400px, waves 0-12, amplitude px, centerX/centerY 0-1, easing linear|easeIn|easeOut|easeInOut} for wipe, wave, slide, push, iris (see docs/transitions.md). The user previews and applies it. Errors name the failing command index. For long videos pass baseProposalId (your previous PENDING proposal, same expectedRevision): the batch is validated after that proposal, so it can use the clips, tracks and assets it creates; frame_preview of the new proposalId shows the whole chain. The user applies a chain in order. A successful result may include `hints` (soft layout advice such as text that is too small for the frame); consider them and re-propose if they apply.',
  proposal_read: 'Read a proposal status: pending, applied, rejected or stale.',
  frame_preview:
    'Render one frame as a PNG to check your work. Use a proposalId for your pending proposal (for a stacked one the still includes every proposal it builds on). Scale defaults to 0.5 (maximum 1). PNG limit 2 MiB.',
  visual_critique:
    'Critique sampled frames (default 6, max 12) for scale, layout, typography, colour, motion, timing and contrast. Returns dimension scores, readyToShip, polishChecklist, ranked issues with frame numbers, worstFrames and (when includeSheet is true) a labeled contact sheet PNG so you can inspect the sequence visually. Pass proposalId to critique a pending proposal, or referenceAssetId to compare against an imported image/video asset.',
  image_generate:
    'Generate an image (cover, avatar, halftone source) from a prompt; takes up to 2 minutes. It stores the file but does NOT change the project. It returns {asset, command, revision}: put `command` (an asset.register) unchanged in your edit_propose batch BEFORE the clips or template props that use asset.id (image fields take the asset id), then check it with frame_preview on that proposalId. Sizes: 1024x1024, 1024x1536, 1536x1024, auto. At most 2 generations run at once; do not repeat a call that succeeded.',
  catalog_search:
    'Find templates by what you want to see (query words match name, tags, description, field labels), or by category or exact ids. Returns ids, descriptions, and with ids (or few results) every field with type, range, enum values and ready clip.add examples. Also lists transition kinds, keyframe channels, easings and the rules that trip agents. Page with nextOffset as offset.',
  guide_read:
    'Read the agent guide once before building: planning scenes on tracks, frame maths, recipes that map looks to templates, common mistakes. Optional topic returns one section.',
  attachment_read:
    'Look at a reference image the user attached to the chat (names are listed in the prompt). Returns the image scaled to at most 1280 px.',
};

export { CommandSchema };

/** An error whose message is safe and useful to show the agent (unlike unexpected failures, which stay generic). */
export class ToolError extends Error {}

/**
 * The JSON Schema of a tool's input, in a form every client accepts: draft 2020-12 (tuples as `prefixItems`, which
 * strict validators such as xAI's require; the default draft-07 array-valued `items` is rejected) and command unions
 * as `anyOf` (Codex flattens `oneOf` branches it cannot read). Used by the MCP server and the OpenAI-compatible
 * adapter so every agent sees the same schema.
 */
export function toolJsonSchema(name: ToolName): { type: 'object'; [key: string]: unknown } {
  return z.toJSONSchema(ToolInputSchemas[name], {
    target: 'draft-2020-12',
    io: 'input',
    override: ({ zodSchema, jsonSchema }) => {
      if ((zodSchema === CommandSchema || zodSchema === ProposalCommandSchema) && jsonSchema.oneOf) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
    },
  }) as { type: 'object'; [key: string]: unknown };
}
