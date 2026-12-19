// The editor store contract. Owner: lane A (integration) implements the networking. Lanes D (timeline),
// E (player), F (inspector, library) and H (chat) read through these hooks and change the project ONLY through
// `dispatch` (rule R1). The store holds the server-confirmed project mirror plus UI-only state.
import type { Command, Project, Proposal } from '@motion-studio/core';
import { create } from 'zustand';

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

/** Lane A replaces the bodies with the real API client; the shape above is the contract. */
export const useEditor = create<EditorState>((set) => ({
  project: null,
  canUndo: false,
  canRedo: false,
  selection: [],
  zoom: 4,
  previewProposal: null,
  previewProject: null,
  error: null,
  dispatch: async () => ({ ok: false, error: 'not connected (lane A)' }),
  undo: async () => {},
  redo: async () => {},
  select: (ids) => set({ selection: ids }),
  setZoom: (zoom) => set({ zoom }),
  setPreviewProposal: (previewProposal) => set({ previewProposal, previewProject: null }),
}));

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
