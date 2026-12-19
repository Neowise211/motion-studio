// The single writer's state: the project plus undo/redo history. Pure; the server persists it as state.json.
// Owner: lane B (domain).
import type { Patch } from 'immer';
import type { Batch } from './commands';
import type { EditError, Result } from './errors';
import type { Id, Project } from './model';

export type Origin = { kind: 'user' } | { kind: 'agent'; provider: string; proposalId: Id };

export type HistoryEntry = {
  label: string;
  origin: Origin;
  /** Forward and inverse patches on the project content (revision excluded). */
  patches: Patch[];
  inversePatches: Patch[];
  /** Revision produced when this entry was first applied. */
  revision: number;
};

export type ProjectState = {
  project: Project;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** requestId -> receipt, for idempotent retries (bounded, most recent kept). */
  receipts: Record<string, Receipt & { digest: string }>;
};

export type Receipt = {
  requestId: Id;
  /** Revision after the batch, undo or redo. */
  revision: number;
  /** Ids of clips, tracks, components, transitions or markers that changed. */
  changedIds: Id[];
  label: string;
  origin: Origin;
};

export const HISTORY_LIMIT = 100;

export type Commit = Result<{ state: ProjectState; receipt: Receipt }, EditError>;

export type UndoRequest = { projectId: Id; expectedRevision: number; requestId: Id };
export type { Batch };
