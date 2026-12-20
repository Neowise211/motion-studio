// HTTP and SSE wire contracts between apps/web, apps/server and packages/agents. Owner: the lead.
// All routes are under /api on the server (127.0.0.1:4317). The web dev server proxies /api and /mcp.
import { z } from 'zod';
import { EditErrorSchema } from './errors';
import { IdSchema, PresetSchema, ProjectSchema } from './model';
import { ProposalSchema } from './proposals';

export const API_PORT = 4317;
export const WEB_PORT = 5173;

export const ROUTES = {
  health: 'GET /api/health',
  listProjects: 'GET /api/projects',
  createProject: 'POST /api/projects',
  getProject: 'GET /api/projects/:projectId',
  auditProject: 'GET /api/projects/:projectId/audit',
  reframePlan: 'POST /api/projects/:projectId/reframe-plan',
  edits: 'POST /api/projects/:projectId/edits',
  undo: 'POST /api/projects/:projectId/undo',
  redo: 'POST /api/projects/:projectId/redo',
  /** Raw bytes in the body, Content-Type = mime, `?name=<file name>`. Returns `{asset, revision}`. */
  importAsset: 'POST /api/projects/:projectId/assets',
  assetBytes: 'GET /api/projects/:projectId/assets/:assetId',
  events: 'GET /api/projects/:projectId/events',
  createProposal: 'POST /api/projects/:projectId/proposals',
  /** `{proposals: Proposal[]}` newest first */
  listProposals: 'GET /api/projects/:projectId/proposals',
  /**
   * UI only (never exposed to agents): `{project, baseRevision}`, the project as it would be after applying the
   * proposal, simulated on the server with its prepared definitions (so new generated components preview too).
   * The real project's revision and history do not change. 409 if the proposal is no longer pending.
   */
  proposalCandidate: 'GET /api/projects/:projectId/proposals/:proposalId/candidate',
  applyProposal: 'POST /api/projects/:projectId/proposals/:proposalId/apply',
  rejectProposal: 'POST /api/projects/:projectId/proposals/:proposalId/reject',
  agents: 'GET /api/agents',
  chat: 'POST /api/projects/:projectId/chat',
  /** `{runId, status: 'running'|'done'|'error'|'cancelled', text, proposalIds, error?}` */
  chatStatus: 'GET /api/projects/:projectId/chat/:runId',
  cancelChat: 'POST /api/projects/:projectId/chat/:runId/cancel',
  /** Body `{frame, scale?, proposalId?}`; returns image/png. M7. */
  framePreview: 'POST /api/projects/:projectId/frame',
  /** Body `{expectedRevision, requestId, format: 'mp4'}`; returns `{jobId}`. Status: `{phase, progress, outputPath?, error?}`. M7. */
  startExport: 'POST /api/projects/:projectId/exports',
  exportStatus: 'GET /api/projects/:projectId/exports/:jobId',
  mcp: 'POST /mcp',
} as const;

export const CreateProjectBodySchema = z.strictObject({
  name: z.string().min(1).max(100),
  preset: PresetSchema,
});

export const ReframePlanBodySchema = z.strictObject({
  targetPreset: PresetSchema,
});

export const ProjectResponseSchema = z.object({
  project: ProjectSchema,
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  /** Label of the entry undo would revert, for the UI. */
  undoLabel: z.string().optional(),
  redoLabel: z.string().optional(),
});
export type ProjectResponse = z.infer<typeof ProjectResponseSchema>;

export const UndoBodySchema = z.strictObject({
  expectedRevision: z.number().int().min(0),
  requestId: IdSchema,
});
export const ApplyProposalBodySchema = UndoBodySchema;

/**
 * Every non-2xx JSON response body. 409 STALE_REVISION (and PROPOSAL_NOT_PENDING), 422 for an invalid edit
 * (including NOT_FOUND for an id referenced inside a command), 404 only when the URL's own resource (project,
 * proposal, asset, run, job) does not exist, 400 for a malformed body, 401/403 for auth, Host and Origin.
 */
export const ErrorResponseSchema = z.object({ error: EditErrorSchema });

export const ChatBodySchema = z.strictObject({
  provider: z.enum(['codex', 'claude', 'openai-compatible', 'mock']),
  prompt: z.string().min(1).max(8000),
  /** Names of images already uploaded with `POST /api/projects/:id/attachments`. Lane FX10. */
  attachments: z.array(z.string().min(1).max(120)).max(8).optional(),
});

export const AgentInfoSchema = z.object({
  id: z.enum(['codex', 'claude', 'openai-compatible', 'mock']),
  label: z.string(),
  available: z.boolean(),
  reason: z.string().optional(),
  /** Where data goes, shown before sending: 'local CLI' or the endpoint host (never the key). */
  destination: z.string().optional(),
});
export type AgentInfo = z.infer<typeof AgentInfoSchema>;

/** Server-sent events on GET /api/projects/:projectId/events. One JSON object per `data:` line. */
export const ServerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('revision'),
    projectId: IdSchema,
    revision: z.number().int(),
    changedIds: z.array(z.string()),
  }),
  z.object({
    type: z.literal('proposal'),
    proposal: ProposalSchema,
    removedIds: z.array(IdSchema).optional(),
  }),
  z.object({ type: z.literal('chat.text'), runId: IdSchema, delta: z.string() }),
  z.object({ type: z.literal('chat.tool'), runId: IdSchema, name: z.string(), ok: z.boolean().optional() }),
  z.object({ type: z.literal('chat.proposal'), runId: IdSchema, proposalId: IdSchema }),
  z.object({ type: z.literal('chat.error'), runId: IdSchema, code: z.string(), message: z.string() }),
  z.object({ type: z.literal('chat.done'), runId: IdSchema }),
  z.object({
    type: z.literal('export'),
    jobId: z.string(),
    phase: z.enum(['queued', 'bundling', 'rendering', 'encoding', 'done', 'error', 'cancelled']),
    progress: z.number().min(0).max(1),
    /** Estimated seconds left. Absent until the export has enough progress to estimate. */
    etaSeconds: z.number().int().min(0).optional(),
    outputPath: z.string().optional(),
    error: z.string().optional(),
  }),
]);
export type ServerEvent = z.infer<typeof ServerEventSchema>;
