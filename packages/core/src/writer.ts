import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { enablePatches, Immer, type Patch } from 'immer';
import { fieldsFor } from './catalog';
import { type AnyCommand, type Batch, BatchSchema, CommandSchema, InternalCommandSchema } from './commands';
import { type EditError, err, ok, type Result, staleRevision } from './errors';
import {
  type Commit,
  HISTORY_LIMIT,
  type Origin,
  type ProjectState,
  type Receipt,
  type UndoRequest,
} from './history';
import { FPS, PRESET_SIZE, type Preset, type Project, type Track } from './model';
import { apply, Rejection, reconcileTransitions } from './reducer/apply';
import { validate } from './reducer/validate';
import { fillTemplateProps } from './templates/compat';

enablePatches();
const immer = new Immer({ autoFreeze: false });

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

type Simulation = { project: Project; patches: Patch[]; inversePatches: Patch[] };

/**
 * Projects and history patches saved before a template or builtin gained fields lack those keys, and strict
 * validation would reject them. Backfill ONLY missing keys with the field defaults, for every builtin and library
 * template clip (generated components are left alone). Existing values and unknown keys are untouched, so unknown
 * keys are still rejected by the strict check.
 */
function upgradeTemplateProps(project: Project) {
  for (const clip of Object.values(project.clips)) {
    if (clip.kind !== 'motion' || clip.component.type === 'generated') continue;
    const fields = fieldsFor(project, clip.component);
    if (!fields) continue;
    const id = clip.component.type === 'template' ? clip.component.id : '';
    for (const [key, value] of Object.entries(fillTemplateProps(id, fields, clip.props))) {
      if (!Object.hasOwn(clip.props, key)) clip.props[key] = value;
    }
  }
}

function run(
  project: Project,
  commands: readonly AnyCommand[],
  prepared: PreparedDefinitions,
): Result<Simulation> {
  let index = 0;
  try {
    const [next, patches, inversePatches] = immer.produceWithPatches(project, (draft) => {
      upgradeTemplateProps(draft);
      const edited = new Set<string>();
      for (const [i, command] of commands.entries()) {
        index = i;
        const schema = command?.op === 'asset.register' ? InternalCommandSchema : CommandSchema;
        const parsed = schema.safeParse(command);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const path = issue?.path.map((k) => (typeof k === 'symbol' ? String(k) : k)) ?? [];
          const code =
            path.includes('props') || path.includes('patch')
              ? 'INVALID_PROPS'
              : ['start', 'length', 'at', 'in', 'frames', 'designDurationInFrames'].includes(
                    String(path.at(-1)),
                  )
                ? 'OUT_OF_RANGE'
                : 'INVALID_INPUT';
          throw new Rejection(code, issue?.message ?? 'Check the command fields.', path);
        }
        apply(draft, parsed.data, prepared, edited);
      }
      reconcileTransitions(draft, edited, commands);
      const error = validate(draft, commands);
      if (error) {
        index = error.commandIndex ?? 0;
        throw new Rejection(error.code, error.message, error.path ?? []);
      }
    });
    return ok({ project: next, patches, inversePatches });
  } catch (e) {
    if (e instanceof Rejection) return err({ ...e, commandIndex: index });
    throw e;
  }
}

function changedIds(before: Project, after: Project) {
  const ids = new Set<string>();
  // Project-level fields have no id of their own: report the project id so rebase sees renames (also undo/redo).
  if (before.name !== after.name) ids.add(after.id);
  for (const key of ['assets', 'components', 'clips', 'markers', 'transitions'] as const) {
    if (before[key] === after[key]) continue;
    for (const id of [...Object.keys(before[key]), ...Object.keys(after[key])]) {
      if (before[key][id] !== after[key][id]) ids.add(id);
    }
  }
  // Compare only surviving tracks so inserting a new track does not flag every track above it.
  if (before.tracks !== after.tracks) {
    const previous = new Set(before.tracks.map((track) => track.id));
    const current = new Set(after.tracks.map((track) => track.id));
    const order = before.tracks.filter((track) => current.has(track.id));
    const retained = after.tracks.filter((track) => previous.has(track.id));
    retained.forEach((track, index) => {
      if (track.id !== order[index]?.id) ids.add(track.id);
    });
  }
  for (const track of after.tracks) if (!before.tracks.includes(track)) ids.add(track.id);
  for (const track of before.tracks) if (!after.tracks.includes(track)) ids.add(track.id);
  return [...ids];
}

/**
 * Apply commands to a project, all or nothing. Pure: returns a new project (revision unchanged) and the ids that
 * changed, or the first error with its command index and field path. Invariants (SPEC.md, "Invariants") are
 * checked on the FINAL result, so a batch that swaps two clips is legal. A `motion.define` without an entry in
 * `prepared` fails with COMPILE_ERROR.
 */

export function simulate(
  project: Project,
  commands: readonly AnyCommand[],
  prepared: PreparedDefinitions = {},
): Result<{ project: Project; changedIds: string[] }> {
  const result = run(project, commands, prepared);
  if (!result.ok) return result;
  return ok({ project: result.value.project, changedIds: changedIds(project, result.value.project) });
}

export type TrustedBatch = Omit<Batch, 'commands'> & { commands: AnyCommand[] };

const envelope = BatchSchema.omit({ commands: true });
function transaction(
  state: ProjectState,
  req: UndoRequest,
  operation: string,
  origin: Origin,
  edit: () => Result<Pick<ProjectState, 'project' | 'past' | 'future'> & { label: string }>,
): Commit {
  const { requestId, expectedRevision, projectId } = req;
  const payload = JSON.stringify([operation, req, origin], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );
  const digest = bytesToHex(sha256(new TextEncoder().encode(payload)));
  const saved = Object.hasOwn(state.receipts, requestId) ? state.receipts[requestId] : undefined;
  if (saved) {
    const { digest: original, ...receipt } = saved;
    return original === digest
      ? ok({ state, receipt })
      : err({ code: 'REQUEST_ID_REUSED', message: 'Retry the original request or use a fresh request id.' });
  }
  if (expectedRevision !== state.project.revision)
    return err(staleRevision(expectedRevision, state.project.revision));
  if (projectId !== state.project.id)
    return err({ code: 'NOT_FOUND', message: 'Choose the current project.' });
  if (!envelope.safeParse({ projectId, expectedRevision, requestId }).success)
    return err({ code: 'INVALID_INPUT', message: 'Check the request identifiers.' });
  const result = edit();
  if (!result.ok) return result;
  const { project, past, future, label } = result.value;
  const revision = expectedRevision + 1;
  const receipt: Receipt = {
    requestId,
    revision,
    origin,
    label,
    changedIds: changedIds(state.project, project),
  };
  const receipts = Object.fromEntries(Object.entries(state.receipts).slice(-199));
  receipts[requestId] = { ...receipt, digest };
  return ok({ state: { project: { ...project, revision }, past, future, receipts }, receipt });
}

export function commit(
  state: ProjectState,
  batch: Batch | TrustedBatch,
  origin: Origin,
  prepared: PreparedDefinitions = {},
): Commit {
  return transaction(state, batch, 'commit', origin, () => {
    const { commands, ...header } = batch;
    if (
      !envelope.safeParse(header).success ||
      !Array.isArray(commands) ||
      commands.length < 1 ||
      commands.length > 100
    )
      return err({ code: 'INVALID_INPUT', message: 'Check the batch fields and provide 1 to 100 commands.' });
    const result = run(state.project, commands, prepared);
    if (!result.ok) return result;
    const { project, patches, inversePatches } = result.value;
    const label =
      batch.label ?? (commands.length === 1 ? commands[0]?.op : undefined) ?? `${commands.length} edits`;
    const entry = { label, origin, patches, inversePatches, revision: state.project.revision + 1 };
    return ok({ project, label, past: [...state.past, entry].slice(-HISTORY_LIMIT), future: [] });
  });
}

function replay(state: ProjectState, req: UndoRequest, action: 'undo' | 'redo'): Commit {
  return transaction(state, req, action, { kind: 'user' }, () => {
    const backwards = action === 'undo';
    const entry = (backwards ? state.past : state.future).at(-1);
    if (!entry)
      return err({
        code: backwards ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO',
        message: `There is nothing to ${action}.`,
      });
    const project = immer.applyPatches(state.project, backwards ? entry.inversePatches : entry.patches);
    return ok({
      project: immer.produce(project, upgradeTemplateProps),
      label: entry.label,
      past: backwards ? state.past.slice(0, -1) : [...state.past, entry],
      future: backwards ? [...state.future, entry] : state.future.slice(0, -1),
    });
  });
}
export function undo(state: ProjectState, req: UndoRequest): Commit {
  return replay(state, req, 'undo');
}
export function redo(state: ProjectState, req: UndoRequest): Commit {
  return replay(state, req, 'redo');
}

export const fail = (error: EditError) => err(error);
