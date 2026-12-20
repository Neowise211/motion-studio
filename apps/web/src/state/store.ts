// The editor store contract. Owner: lane A (integration) implements the networking. Lanes D (timeline),
// E (player), F (inspector, library) and H (chat) read through these hooks and change the project ONLY through
// `dispatch` (rule R1). The store holds the server-confirmed project mirror plus UI-only state.

import {
  type Command,
  CommandSchema,
  newId,
  type Preset,
  PresetSchema,
  type Project,
  type ProjectResponse,
  type Proposal,
} from '@motion-studio/core';
import { create } from 'zustand';
import launch from '../../../../samples/launch.json';
import * as api from '../api/client';
import { createExportTracker } from './export';

export type EditorState = {
  /** Last project confirmed by the server (never a speculative revision). Null until loaded. */
  project: Project | null;
  canUndo: boolean;
  canRedo: boolean;
  /** UI-only state. */
  selection: string[];
  /** Pixels per frame on the timeline. */
  zoom: number;
  /** Pending proposal being previewed in the Player and timeline (ghost clips), if any. */
  previewProposal: Proposal | null;
  /** The server-simulated project for `previewProposal` (GET .../proposals/:id/candidate). Player shows it. */
  previewProject: Project | null;
  /** Last error from the server, shown in a toast. */
  error: string | null;

  /** Send one batch (one history entry) against the confirmed revision. Resolves after the server confirms. */
  dispatch: (commands: Command[], label?: string) => Promise<{ ok: boolean; error?: string }>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  select: (ids: string[]) => void;
  setZoom: (zoom: number) => void;
  /** Set or clear the previewed proposal; lane A fetches its candidate project into `previewProject`. */
  setPreviewProposal: (proposal: Proposal | null) => void;
};

type Result = Awaited<ReturnType<EditorState['dispatch']>>;
type ProjectSummary = Awaited<ReturnType<typeof api.listProjects>>['projects'][number];

export function createEditor() {
  const exports = createExportTracker();
  let tail = Promise.resolve();
  let disconnect: (() => void) | undefined;
  let session = 0;
  const store = create<EditorState>((set) => ({
    project: null,
    canUndo: false,
    canRedo: false,
    selection: [],
    zoom: 4,
    previewProposal: null,
    previewProject: null,
    error: null,
    dispatch: (commands, label) => write('edits', commands, label),
    undo: async () => {
      await write('undo');
    },
    redo: async () => {
      await write('redo');
    },
    select: (selection) => set({ selection }),
    setZoom: (zoom) => set({ zoom }),
    setPreviewProposal: (previewProposal) => {
      set({ previewProposal, previewProject: null });
      if (!previewProposal) return;
      const { projectId, id } = previewProposal;
      const active = () => store.getState().previewProposal === previewProposal;
      void api
        .proposalCandidate(projectId, id)
        .then(({ project, baseRevision }) => {
          if (!active()) return;
          const current = store.getState().project;
          if (
            project.id !== current?.id ||
            baseRevision !== current.revision ||
            baseRevision !== previewProposal.baseRevision
          )
            throw new Error('The proposal is out of date.');
          set({ previewProject: project });
        })
        .catch((error) => {
          if (!active()) return;
          set({ previewProposal: null, previewProject: null });
          fail(error);
        });
    },
  }));
  function fail(reason: unknown): Result {
    const error = reason instanceof Error ? reason.message : String(reason);
    store.setState({ error });
    return { ok: false, error };
  }
  function queue(operation: () => Promise<void>): Promise<Result> {
    const next = tail.then(operation).then(() => ({ ok: true }), fail);
    tail = next.then(() => {});
    return next;
  }
  async function refresh(id: string, version: number) {
    const snapshot = await api.getProject(id);
    const current = store.getState().project;
    if (
      version !== session ||
      current?.id !== id ||
      snapshot.project.id !== id ||
      snapshot.project.revision <= current.revision
    )
      return;
    store.setState({ ...snapshot, previewProposal: null, previewProject: null });
  }
  function write(kind: 'edits' | 'undo' | 'redo', commands: Command[] = [], label?: string) {
    const version = session;
    return queue(async () => {
      const project = store.getState().project;
      if (!project || version !== session) throw new Error('The active project changed. Try the edit again.');
      const { id, revision } = project;
      const body = { expectedRevision: revision, requestId: newId('req') };
      try {
        const ack =
          kind === 'edits'
            ? await api.edits({ ...body, projectId: id, commands, label })
            : await (kind === 'undo' ? api.undo : api.redo)(id, body);
        // SSE may already have confirmed this write, or a newer one.
        if ((store.getState().project?.revision ?? -1) < ack.revision) await refresh(id, version);
      } catch (error) {
        if (error instanceof api.ApiError && error.status === 409) await refresh(id, version);
        throw error;
      }
    });
  }
  function exportVideo(options?: api.ExportOptions) {
    const version = session;
    return queue(async () => {
      const project = store.getState().project;
      if (!project || session !== version) throw new Error('The active project changed. Start export again.');
      if (exports.busy()) return;
      store.setState({ error: null });
      try {
        await exports.start(project, options);
      } catch (error) {
        if (error instanceof api.ApiError && error.status === 409) {
          if (error.code === 'STALE_REVISION') {
            await refresh(project.id, version);
            throw new Error(
              'The project changed before export. Review the latest revision and export again.',
            );
          }
          if (error.code === 'INVALID_INPUT')
            throw new Error('The renderer is busy. Try exporting again when the current job finishes.');
        }
        throw error;
      }
    });
  }
  function activate(snapshot: ProjectResponse) {
    disconnect?.();
    const version = ++session;
    const { id } = snapshot.project;
    store.setState({ ...snapshot, selection: [], previewProposal: null, previewProject: null, error: null });
    playhead.set(0);
    const sync = () => {
      void refresh(id, version).catch((error) => {
        if (session === version) fail(error);
      });
    };
    disconnect = api.subscribe(
      id,
      (event) => {
        if (event.type === 'export') exports.receive(id, event);
        if (
          event.type === 'revision' &&
          event.projectId === id &&
          event.revision > (store.getState().project?.revision ?? -1)
        )
          sync();
      },
      sync,
    );
    localStorage.setItem('motion.lastProject', id);
  }
  function open(id: string) {
    return queue(async () => activate(await api.getProject(id)));
  }
  function createBlank(name: string, preset: Preset) {
    return queue(async () => activate(await api.createProject({ name, preset })));
  }
  function start(onList: (projects: ProjectSummary[]) => void) {
    const version = ++session;
    return queue(async () => {
      const { projects } = await api.listProjects();
      if (session !== version) return;
      onList(projects);
      const requested =
        new URLSearchParams(location.search).get('project') ?? localStorage.getItem('motion.lastProject');
      const previous = projects.find((p) => p.id === requested) ?? projects[0];
      let snapshot: ProjectResponse;
      if (previous) snapshot = await api.getProject(previous.id);
      else {
        const { project } = await api.createProject({
          name: launch.name,
          preset: PresetSchema.parse(launch.preset),
        });
        await api.edits({
          projectId: project.id,
          expectedRevision: project.revision,
          requestId: newId('req'),
          label: launch.name,
          commands: CommandSchema.array().parse(launch.commands),
        });
        snapshot = await api.getProject(project.id);
      }
      if (session === version) activate(snapshot);
    });
  }
  function stop() {
    session++;
    exports.clear();
    disconnect?.();
  }
  return {
    store,
    start,
    stop,
    open,
    createBlank,
    exports,
    exportVideo,
    dismiss: () => store.setState({ error: null }),
  };
}
export const editor = createEditor();
export const useEditor = editor.store;
/**
 * The current frame lives OUTSIDE React state (ADR-008): the Player writes it, the timeline playhead reads it
 * with a subscription and updates the DOM in requestAnimationFrame. Owner: lane E writes, lane D reads.
 */
export const playhead = {
  frame: 0,
  listeners: new Set<(frame: number) => void>(),
  set(frame: number) {
    this.frame = frame;
    for (const l of this.listeners) l(frame);
  },
  subscribe(l: (frame: number) => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  },
  /** Seek request from the timeline (click on ruler, keyboard). Lane E wires it to the Player. */
  seek: (_frame: number) => {},
  /** Play or pause (Space shortcut). Lane E replaces it with the Player's toggle. */
  toggle: () => {},
  /** Whether the Player is playing. Lane E keeps it current. */
  playing: false,
};
