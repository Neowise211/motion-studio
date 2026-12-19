// Contract between the server core (lane C) and the route modules of other lanes (H: proposals, agents, mcp;
// E: render). Owner: the lead. Lane C implements `ProjectStore` and builds the context in `createApp`; every route
// module is a `RouteModule` registered with one line in app.ts.
import type {
  AnyCommand,
  Batch,
  Commit,
  Id,
  Origin,
  PreparedDefinitions,
  Preset,
  Project,
  ProjectState,
  Receipt,
  ServerEvent,
  TrustedBatch,
  UndoRequest,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import type { AppOptions } from './app';

export type ProjectSummary = { id: Id; name: string; preset: Preset; revision: number; updatedAt: string };

/** The single writer. Every method is serialized per project and persists before it resolves. */
export interface ProjectStore {
  list(): Promise<ProjectSummary[]>;
  create(name: string, preset: Preset): Promise<Project>;
  /** Current state, or null if the project does not exist. */
  get(projectId: Id): Promise<ProjectState | null>;
  /** Commit a batch (already prepared with `prepareBatch`). Publishes a `revision` event on success. */
  commit(
    projectId: Id,
    batch: Batch | TrustedBatch,
    origin: Origin,
    prepared?: PreparedDefinitions,
  ): Promise<Commit>;
  undo(projectId: Id, req: UndoRequest): Promise<Commit>;
  redo(projectId: Id, req: UndoRequest): Promise<Commit>;
  /** Called after every accepted commit, undo or redo (e.g. lane H marks pending proposals stale). */
  onChange(listener: (projectId: Id, receipt: Receipt) => void): () => void;
}

export interface ServerContext {
  dataDir: string;
  options: AppOptions;
  store: ProjectStore;
  /** Send an SSE event to every subscriber of the project's event stream. */
  publish(projectId: Id, event: ServerEvent): void;
  /** Compile `motion.define` commands (lane G's `prepareBatch`), re-exported for convenience. */
  prepare(commands: readonly AnyCommand[]): ReturnType<typeof import('./prepare').prepareBatch>;
  /** Absolute base URL the server is listening on (for MCP URLs handed to agent CLIs). Set after listen. */
  baseUrl(): string;
}

export type RouteModule = (app: FastifyInstance, ctx: ServerContext) => void | Promise<void>;
