// The pure transaction functions behind the single writer. The server serialises calls per project and persists
// the returned state; the browser calls `simulate` for optimistic previews. Owner: lane B (domain).
//
// M1 ships the signatures and `createProject`. Lane B implements the rest in M2 (and M5 for keys/transitions),
// against the locked tests in tests/acceptance/m2 and m5.
import type { AnyCommand, Batch } from './commands';
import { type EditError, err, type Result } from './errors';
import type { Commit, Origin, ProjectState, UndoRequest } from './history';
import { FPS, PRESET_SIZE, type Preset, type Project, type Track } from './model';

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented yet (see SPEC.md milestones)`);
  }
}

let counter = 0;
/** A new id with the given prefix. Uses crypto.randomUUID where available. */
export function newId(
  prefix: 'prj' | 'trk' | 'clip' | 'ast' | 'cmp' | 'trn' | 'mrk' | 'prop' | 'req' | 'run',
): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(counter++).toString(36)}`;
  return `${prefix}_${uuid}`;
}

/** A new empty project with one track of each kind (video, overlay, audio, caption), back to front. */
export function createProject(opts: { name: string; preset: Preset; id?: string }): Project {
  const size = PRESET_SIZE[opts.preset];
  const track = (kind: Track['kind'], name: string): Track => ({
    id: newId('trk'),
    kind,
    name,
    locked: false,
    muted: false,
    hidden: false,
  });
  return {
    schemaVersion: 1,
    id: opts.id ?? newId('prj'),
    name: opts.name,
    revision: 0,
    fps: FPS,
    preset: opts.preset,
    width: size.width,
    height: size.height,
    assets: {},
    components: {},
    tracks: [
      track('video', 'Video'),
      track('overlay', 'Overlay'),
      track('audio', 'Audio'),
      track('caption', 'Captions'),
    ],
    clips: {},
    transitions: {},
    markers: {},
  };
}

/** A fresh writer state for a project. */
export function initialState(project: Project): ProjectState {
  return { project, past: [], future: [], receipts: {} };
}

/**
 * Compiled output for the `motion.define` commands of a batch, keyed by component id. Only the server builds it
 * (packages/sandbox `compileDefinition`); agents and HTTP clients can never supply compiled code.
 */
export type PreparedDefinitions = Readonly<Record<string, { compiled: string }>>;

/**
 * Apply commands to a project, all or nothing. Pure: returns a new project (revision unchanged) and the ids that
 * changed, or the first error with its command index and field path. Invariants (SPEC.md, "Invariants") are
 * checked on the FINAL result, so a batch that swaps two clips is legal. A `motion.define` without an entry in
 * `prepared` fails with COMPILE_ERROR.
 */
export function simulate(
  _project: Project,
  _commands: readonly AnyCommand[],
  _prepared: PreparedDefinitions = {},
): Result<{ project: Project; changedIds: string[] }> {
  throw new NotImplementedError('simulate');
}

/** A batch from trusted server code: like `Batch`, but may contain internal commands (`asset.register`). */
export type TrustedBatch = Omit<Batch, 'commands'> & { commands: AnyCommand[] };

/**
 * Commit a batch: check idempotency (requestId + payload digest), then `expectedRevision === project.revision`
 * (else STALE_REVISION), then simulate, then push one history entry, clear `future`, and increment the revision
 * by exactly 1. Pure.
 */
export function commit(
  _state: ProjectState,
  _batch: Batch | TrustedBatch,
  _origin: Origin,
  _prepared: PreparedDefinitions = {},
): Commit {
  throw new NotImplementedError('commit');
}

/** Undo the last history entry as a new revision (revision + 1). Checks expectedRevision and requestId. */
export function undo(_state: ProjectState, _req: UndoRequest): Commit {
  throw new NotImplementedError('undo');
}

/** Redo the last undone entry as a new revision (revision + 1). */
export function redo(_state: ProjectState, _req: UndoRequest): Commit {
  throw new NotImplementedError('redo');
}

/** Helper for callers that want a typed failure without throwing. */
export const fail = (error: EditError) => err(error);
