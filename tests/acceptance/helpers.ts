// Shared helpers for the locked acceptance tests. LOCKED: lanes must not edit this file (SPEC.md).
import {
  type AnyCommand,
  type Asset,
  type Clip,
  type Commit,
  commit,
  createProject,
  initialState,
  type Origin,
  type PreparedDefinitions,
  type Project,
  type ProjectState,
} from '@motion-studio/core';
import { expect } from 'vitest';

export const USER: Origin = { kind: 'user' };

let n = 0;
export const rid = (prefix = 'req') => `${prefix}_t${(n++).toString(36)}${Date.now().toString(36)}`;

export function trackId(project: Project, kind: 'video' | 'overlay' | 'audio' | 'caption'): string {
  const t = project.tracks.find((tr) => tr.kind === kind);
  if (!t) throw new Error(`no ${kind} track`);
  return t.id;
}

/** Commit commands as the user against the current revision; fail the test on error. */
export function apply(
  state: ProjectState,
  commands: AnyCommand[],
  prepared: PreparedDefinitions = {},
): ProjectState {
  const res = tryApply(state, commands, prepared);
  if (!res.ok) throw new Error(`commit failed: ${JSON.stringify(res.error)}`);
  return res.value.state;
}

export function tryApply(
  state: ProjectState,
  commands: AnyCommand[],
  prepared: PreparedDefinitions = {},
  expectedRevision = state.project.revision,
): Commit {
  return commit(
    state,
    { projectId: state.project.id, expectedRevision, requestId: rid(), commands },
    USER,
    prepared,
  );
}

export function videoAsset(id: string, length: number): Asset {
  return {
    id,
    name: `${id}.mp4`,
    sha256: 'a'.repeat(64),
    mime: 'video/mp4',
    kind: 'video',
    length,
    width: 1920,
    height: 1080,
  };
}

/** A 16:9 project with one registered 300-frame video asset `ast_v1`. */
export function projectWithVideo(preset: '9:16' | '16:9' = '16:9'): ProjectState {
  const s = initialState(createProject({ name: 'Acceptance', preset }));
  return apply(s, [{ op: 'asset.register', asset: videoAsset('ast_v1', 300) }]);
}

export function videoClip(project: Project, id: string, start: number, length: number, inFrame = 0): Clip {
  return {
    id,
    kind: 'video',
    assetId: 'ast_v1',
    trackId: trackId(project, 'video'),
    start,
    length,
    in: inFrame,
    values: {},
    keys: {},
  };
}

export function titleClip(project: Project, id: string, start: number, length = 90, text = 'Hello'): Clip {
  return {
    id,
    kind: 'motion',
    trackId: trackId(project, 'overlay'),
    start,
    length,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: { text },
    designDurationInFrames: length,
  };
}

/** Project content without the revision, for comparing states across undo/redo. */
export function content(project: Project): Omit<Project, 'revision'> {
  const { revision: _r, ...rest } = project;
  return rest;
}

export function expectError(res: Commit, code: string): void {
  expect(res.ok).toBe(false);
  if (!res.ok) expect(res.error.code).toBe(code);
}
