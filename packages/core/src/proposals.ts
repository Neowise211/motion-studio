// Agent edits arrive as proposals: an immutable candidate batch plus a rationale. Applying one is a UI action.
import { z } from 'zod';
import { ProposalCommandSchema } from './commands';
import { EditErrorSchema } from './errors';
import { IdSchema } from './model';

export const ProposalStatusSchema = z.enum(['pending', 'applied', 'rejected', 'stale']);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const ProposalSchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  /** Which agent made it: 'codex' | 'claude' | 'openai-compatible' | 'mcp' | 'mock'. */
  provider: z.string().max(40),
  runId: IdSchema.optional(),
  rationale: z.string().max(2000),
  /** The revision the commands were simulated against. Apply requires the project to still be at it. */
  baseRevision: z.number().int().min(0),
  /**
   * Stacked proposal: the commands were validated on top of this pending proposal (and its own base chain).
   * Cleared when the base is applied; the proposal turns stale when the base is rejected.
   */
  baseProposalId: IdSchema.optional(),
  commands: z.array(ProposalCommandSchema).min(1).max(100),
  status: ProposalStatusSchema,
  /** Ids the candidate changes, for highlighting ghost clips. */
  changedIds: z.array(IdSchema),
  createdAt: z.string(),
  /** Set when status is 'stale' or an apply failed. */
  error: EditErrorSchema.optional(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** Input of the `edit_propose` tool and of POST /api/projects/:id/proposals. */
export const ProposeInputSchema = z.strictObject({
  projectId: IdSchema,
  expectedRevision: z.number().int().min(0),
  requestId: IdSchema,
  commands: z.array(ProposalCommandSchema).min(1).max(100),
  rationale: z.string().min(1).max(2000),
  /** A pending proposal of the same project to build on: this batch is validated after applying that chain. */
  baseProposalId: IdSchema.optional(),
});
export type ProposeInput = z.infer<typeof ProposeInputSchema>;
