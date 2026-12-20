// The agent tool vocabulary. MCP (`McpServer.registerTool`) and in-process agents use these exact names and
// schemas. Only `edit_propose` changes anything, and it only creates a proposal: the user applies it in the UI.
// There is deliberately no edit_apply, edit_undo or export tool for agents. Owner: lane H.
import {
  CommandSchema,
  IdSchema,
  type Project,
  type Proposal,
  ProposeInputSchema,
} from '@motion-studio/core';
import { z } from 'zod';

export const TOOL_NAMES = [
  'timeline_read',
  'components_list',
  'motion_read',
  'edit_propose',
  'proposal_read',
  'frame_preview',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const ToolInputSchemas = {
  /** The project without generated sources and compiled code, plus duration and the built-in catalog. */
  timeline_read: z.strictObject({ projectId: IdSchema }),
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
} satisfies Record<ToolName, z.ZodType>;

export type ToolInputs = { [K in ToolName]: z.input<(typeof ToolInputSchemas)[K]> };

export type PublicSnapshot = Omit<Project, 'components'> & {
  components: Record<string, { id: string; name: string; fields: Project['components'][string]['fields'] }>;
  durationInFrames: number;
  builtins: {
    id: string;
    name: string;
    description: string;
    fields: unknown;
    defaultDurationInFrames: number;
  }[];
  /** The extensible template library; use component {type:"template",id}. */
  templates: (PublicSnapshot['builtins'][number] & { category: string })[];
};

export type ToolOutputs = {
  timeline_read: PublicSnapshot;
  components_list: {
    builtins: PublicSnapshot['builtins'];
    templates: PublicSnapshot['templates'];
    generated: { id: string; name: string; fields: unknown }[];
  };
  motion_read: { id: string; name: string; source: string; fields: unknown };
  edit_propose:
    | { ok: true; proposal: Proposal }
    | { ok: false; error: import('@motion-studio/core').EditError };
  proposal_read: Proposal;
  frame_preview: { pngBase64: string; frame: number; revision: number };
};

/** Short descriptions shown to agents. Keep them actionable. */
export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  timeline_read:
    'Read the project: tracks, clips (frames at 30 fps), assets, markers, transitions, revision. Call this first; pass its revision as expectedRevision.',
  components_list:
    'List built-in motion templates, the template library (component {type:"template",id}) and generated components with the props (fields) each accepts.',
  motion_read: 'Read the TSX source and fields of a generated motion component.',
  edit_propose:
    'Propose an ordered batch of commands (clip.add, clip.trim, clip.split, clip.move, clips.concat, clip.props, motion.define, key.set, transition.set, ...) with a short rationale. The user previews and applies it. Errors name the failing command index.',
  proposal_read: 'Read a proposal status: pending, applied, rejected or stale.',
  frame_preview:
    'Render one frame as a PNG to check your work. Use a proposalId for your pending proposal. Scale defaults to 0.5 (maximum 1). PNG limit 2 MiB.',
};

export { CommandSchema };
