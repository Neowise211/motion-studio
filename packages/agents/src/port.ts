import {
  BUILTIN_CATALOG,
  type Project,
  type Proposal,
  type ProposeInput,
  projectDuration,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import type { ToolPort } from './contract';
import {
  type PublicSnapshot,
  TIMELINE_SECTIONS,
  type TimelineSummary,
  ToolInputSchemas,
  type ToolInputs,
  type ToolName,
  type ToolOutputs,
} from './tools';

const REF_MAX = 40;
const clip = (text: string) => (text.length > REF_MAX ? `${text.slice(0, REF_MAX - 1)}…` : text);

/** Under 8 KB for 50 clips: no props, keys, assets or sources; one short object per clip. */
export function summarize(project: Project): TimelineSummary {
  const byTrack = new Map<string, Project['clips'][string][]>();
  for (const c of Object.values(project.clips)) {
    const list = byTrack.get(c.trackId);
    if (list) list.push(c);
    else byTrack.set(c.trackId, [c]);
  }
  const trackOf = (clipId: string) => project.clips[clipId]?.trackId;
  const transitions = Object.values(project.transitions);
  return {
    revision: project.revision,
    projectId: project.id,
    fps: project.fps,
    preset: project.preset,
    durationInFrames: projectDuration(project),
    tracks: project.tracks.map((t, index) => ({
      index,
      id: t.id,
      name: t.name,
      kind: t.kind,
      locked: t.locked,
      hidden: t.hidden,
      clips: (byTrack.get(t.id) ?? [])
        .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          start: c.start,
          length: c.length,
          ref:
            c.kind === 'motion'
              ? `${c.component.type}:${c.component.id}`
              : c.kind === 'caption'
                ? clip(c.text)
                : clip(project.assets[c.assetId]?.name ?? c.assetId),
        })),
      transitions: transitions
        .filter((tr) => trackOf(tr.left) === t.id)
        .map(({ id, left, right, frames, kind }) => ({ id, left, right, frames, kind })),
    })),
    markers: Object.values(project.markers)
      .sort((a, b) => a.at - b.at)
      .map(({ id, at, label }) => ({ id, at, label: clip(label) })),
  };
}

function readTimeline(
  project: Project,
  input: ToolInputs['timeline_read'],
  builtins: unknown[],
  templates: unknown[],
): PublicSnapshot {
  const { trackIds, clipIds, from, to } = input;
  const include = new Set(input.include ?? TIMELINE_SECTIONS);
  const tracks = trackIds ? project.tracks.filter((t) => trackIds.includes(t.id)) : project.tracks;
  const keepTrack = new Set(tracks.map((t) => t.id));
  const wantClip = clipIds && new Set(clipIds);
  const clips = Object.fromEntries(
    Object.entries(project.clips).filter(
      ([id, c]) =>
        keepTrack.has(c.trackId) &&
        (!wantClip || wantClip.has(id)) &&
        (from === undefined || c.start + c.length > from) &&
        (to === undefined || c.start < to),
    ),
  );
  const narrowed = trackIds || clipIds || from !== undefined || to !== undefined;
  const transitions = Object.fromEntries(
    Object.entries(project.transitions).filter(([, t]) => !narrowed || t.left in clips || t.right in clips),
  );
  const markers = Object.fromEntries(
    Object.entries(project.markers).filter(
      ([, m]) => (from === undefined || m.at >= from) && (to === undefined || m.at < to),
    ),
  );
  // Narrowed reads only list what the returned clips use.
  const usedAssets = new Set<string>();
  const usedComponents = new Set<string>();
  for (const c of Object.values(clips)) {
    if ('assetId' in c) usedAssets.add(c.assetId);
    if (c.kind === 'motion' && c.component.type === 'generated') usedComponents.add(c.component.id);
  }
  const pick = <T>(record: Record<string, T>, used: Set<string>) =>
    narrowed ? Object.fromEntries(Object.entries(record).filter(([id]) => used.has(id))) : record;
  const {
    revision,
    clips: _c,
    transitions: _t,
    markers: _m,
    assets,
    components,
    tracks: _tracks,
    ...rest
  } = project;
  const out: PublicSnapshot = { revision, tracks, ...rest, durationInFrames: projectDuration(project) };
  if (include.has('clips')) out.clips = clips;
  if (include.has('transitions')) out.transitions = transitions;
  if (include.has('markers')) out.markers = markers;
  if (include.has('assets')) out.assets = pick(assets, usedAssets);
  if (include.has('components')) {
    out.components = Object.fromEntries(
      Object.entries(pick(components, usedComponents)).map(([id, { name, fields }]) => [
        id,
        { id, name, fields },
      ]),
    );
    out.builtins = builtins as PublicSnapshot['builtins'];
    out.templates = templates as PublicSnapshot['templates'];
  }
  return out;
}

export interface ToolStore {
  get(id: string): Promise<Project>;
  propose(input: ProposeInput, signal: AbortSignal): Promise<ToolOutputs['edit_propose']>;
  proposal(projectId: string, id: string): Proposal | undefined;
  preview?(input: ToolInputs['frame_preview'], signal: AbortSignal): Promise<ToolOutputs['frame_preview']>;
}
export function projectTools(store: ToolStore, scope?: string): ToolPort {
  const builtins = Object.values(BUILTIN_CATALOG);
  const templates = Object.values(TEMPLATE_CATALOG);
  async function invoke(name: ToolName, raw: unknown, signal: AbortSignal): Promise<ToolOutputs[ToolName]> {
    signal.throwIfAborted();
    const input = ToolInputSchemas[name].parse(raw);
    const { projectId } = input;
    if (name === 'timeline_read') {
      const { from, to } = ToolInputSchemas.timeline_read.parse(input);
      if (from !== undefined && to !== undefined && to <= from) throw new Error('`to` must exceed `from`.');
    }
    if (scope !== undefined && scope !== projectId) throw new Error('Project outside this run.');
    if (name === 'edit_propose') return store.propose(ToolInputSchemas.edit_propose.parse(input), signal);
    if (name === 'frame_preview') {
      if (!store.preview) throw new Error('Still rendering unavailable.');
      return store.preview(ToolInputSchemas.frame_preview.parse(input), signal);
    }
    if (name === 'proposal_read') {
      const proposal = store.proposal(projectId, ToolInputSchemas.proposal_read.parse(input).proposalId);
      if (!proposal) throw new Error('Unknown proposal.');
      return proposal;
    }
    const project = await store.get(projectId);
    if (name === 'motion_read') {
      const component = project.components[ToolInputSchemas.motion_read.parse(input).componentId];
      if (!component) throw new Error('Unknown component.');
      const { id, name, fields, source } = component;
      return { id, name, fields, source };
    }
    if (name === 'timeline_summary') return summarize(project);
    if (name === 'components_list') {
      const generated = Object.values(project.components).map(({ id, name, fields }) => ({
        id,
        name,
        fields,
      }));
      return { builtins, templates, generated };
    }
    return readTimeline(project, ToolInputSchemas.timeline_read.parse(input), builtins, templates);
  }
  return {
    async call<N extends ToolName>(name: N, input: ToolInputs[N], signal: AbortSignal) {
      return structuredClone(await invoke(name, input, signal)) as ToolOutputs[N];
    },
  };
}
