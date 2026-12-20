import {
  BUILTIN_CATALOG,
  fieldsFor,
  type Project,
  type Proposal,
  type ProposeInput,
  projectDuration,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import type { z } from 'zod';
import { catalogSearch } from './catalog';
import type { ToolPort } from './contract';
import { guideRead } from './guide';
import {
  disabledOptInToolMessage,
  OptInToolInputSchemas,
  type OptInToolInputs,
  type OptInToolName,
  type OptInToolOutputs,
  type PublicSnapshot,
  TIMELINE_SECTIONS,
  type TimelineSummary,
  ToolError,
  ToolInputSchemas,
  type ToolInputs,
  type ToolName,
  type ToolOutputs,
} from './tools';

const REF_MAX = 40;
const clip = (text: string) => (text.length > REF_MAX ? `${text.slice(0, REF_MAX - 1)}…` : text);

/** Page details in track order, then markers. Always return the complete track directory. */
export function summarize(project: Project, offset = 0): TimelineSummary {
  const byTrack = new Map<string, Project['clips'][string][]>();
  for (const c of Object.values(project.clips)) {
    const list = byTrack.get(c.trackId);
    if (list) list.push(c);
    else byTrack.set(c.trackId, [c]);
  }
  const trackOf = (clipId: string) => project.clips[clipId]?.trackId;
  const transitions = Object.values(project.transitions);
  const summary: TimelineSummary = {
    revision: project.revision,
    projectId: project.id,
    trackIds: project.tracks.map((t) => t.id),
    nextOffset: null,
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
      clips: [],
      transitions: [],
    })),
    markers: [],
  };

  // Reserve room for a numeric cursor and count each JSON item plus its comma.
  // Even if track metadata alone exceeds the target, every page must advance.
  const encoder = new TextEncoder();
  const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
  let remaining = 8192 - bytes(summary) - 16;
  let position = 0;
  function append<T>(list: T[], item: T) {
    if (position++ < offset) return true;
    remaining -= bytes(item) + 1;
    if (remaining < 0 && position > offset + 1) {
      summary.nextOffset = position - 1;
      return false;
    }
    list.push(item);
    return true;
  }

  for (const track of summary.tracks) {
    const clips = byTrack.get(track.id) ?? [];
    clips.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    for (const c of clips) {
      const ref =
        c.kind === 'motion'
          ? `${c.component.type}:${c.component.id}`
          : clip(c.kind === 'caption' ? c.text : (project.assets[c.assetId]?.name ?? c.assetId));
      const { id, kind, start, length } = c;
      if (!append(track.clips, { id, kind, start, length, ref })) return summary;
    }
    for (const { id, left, right, frames, kind } of transitions) {
      if (trackOf(left) === track.id && !append(track.transitions, { id, left, right, frames, kind }))
        return summary;
    }
  }
  for (const { id, at, label } of Object.values(project.markers).sort((a, b) => a.at - b.at)) {
    if (!append(summary.markers, { id, at, label: clip(label) })) break;
  }
  return summary;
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
    if (c.kind !== 'motion') continue;
    if (c.component.type === 'generated') usedComponents.add(c.component.id);
    if (narrowed && include.has('assets')) {
      for (const [name, field] of Object.entries(fieldsFor(project, c.component) ?? {})) {
        const value = c.props[name];
        if (field.type === 'image' && typeof value === 'string' && value) usedAssets.add(value);
      }
    }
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
  /** Stores a generated image in the project's media store without changing the project. */
  generateImage?(
    input: z.output<(typeof ToolInputSchemas)['image_generate']>,
    signal: AbortSignal,
  ): Promise<ToolOutputs['image_generate']>;
  /** Chat attachments of the project (lane FX10). Absent when the host has no attachment storage. */
  attachment?(projectId: string, name: string, signal: AbortSignal): Promise<ToolOutputs['attachment_read']>;
  /** Opt-in finish tool handlers (gated by user settings / env flags). */
  applyProposal?(
    input: z.output<(typeof OptInToolInputSchemas)['proposal_apply']>,
    signal: AbortSignal,
  ): Promise<OptInToolOutputs['proposal_apply']>;
  importAsset?(
    input: z.output<(typeof OptInToolInputSchemas)['asset_import']>,
    signal: AbortSignal,
  ): Promise<OptInToolOutputs['asset_import']>;
  exportProject?(
    input: z.output<(typeof OptInToolInputSchemas)['project_export']>,
    signal: AbortSignal,
  ): Promise<OptInToolOutputs['project_export']>;
  exportStatus?(
    input: z.output<(typeof OptInToolInputSchemas)['export_status']>,
    signal: AbortSignal,
  ): Promise<OptInToolOutputs['export_status']>;
}

/** ToolPort extended with opt-in finish tool dispatch (keeps the default `ToolPort` contract M6-safe). */
export interface FinishToolPort extends ToolPort {
  callOptIn<N extends OptInToolName>(
    name: N,
    input: OptInToolInputs[N],
    signal: AbortSignal,
  ): Promise<OptInToolOutputs[N]>;
}

export function projectTools(store: ToolStore, scope?: string): FinishToolPort {
  const builtins = Object.values(BUILTIN_CATALOG);
  // Examples are large; catalog_search serves them. Everything else stays so existing readers keep working.
  const templates = Object.values(TEMPLATE_CATALOG).map(({ examples: _examples, ...rest }) => rest);
  async function invoke(name: ToolName, raw: unknown, signal: AbortSignal): Promise<ToolOutputs[ToolName]> {
    signal.throwIfAborted();
    const input = ToolInputSchemas[name].parse(raw);
    const projectId = input.projectId as string;
    if (name === 'timeline_read') {
      const { from, to } = ToolInputSchemas.timeline_read.parse(input);
      if (from !== undefined && to !== undefined && to <= from) throw new Error('`to` must exceed `from`.');
    }
    if (name === 'guide_read') return guideRead(ToolInputSchemas.guide_read.parse(input).topic);
    if (scope !== undefined && scope !== projectId) throw new Error('Project outside this run.');
    if (name === 'edit_propose') return store.propose(ToolInputSchemas.edit_propose.parse(input), signal);
    if (name === 'frame_preview') {
      if (!store.preview) throw new Error('Still rendering unavailable.');
      return store.preview(ToolInputSchemas.frame_preview.parse(input), signal);
    }
    if (name === 'image_generate') {
      if (!store.generateImage) throw new Error('Image generation unavailable.');
      return store.generateImage(ToolInputSchemas.image_generate.parse(input), signal);
    }
    if (name === 'attachment_read') {
      if (!store.attachment) throw new ToolError('Attachments unavailable.');
      return store.attachment(projectId, ToolInputSchemas.attachment_read.parse(input).name, signal);
    }
    if (name === 'catalog_search') return catalogSearch(ToolInputSchemas.catalog_search.parse(input));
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
    if (name === 'timeline_summary')
      return summarize(project, ToolInputSchemas.timeline_summary.parse(input).offset);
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
  async function invokeOptIn(
    name: OptInToolName,
    raw: unknown,
    signal: AbortSignal,
  ): Promise<OptInToolOutputs[OptInToolName]> {
    signal.throwIfAborted();
    const input = OptInToolInputSchemas[name].parse(raw);
    if (scope !== undefined && scope !== input.projectId) throw new Error('Project outside this run.');
    if (name === 'proposal_apply') {
      if (!store.applyProposal) throw new ToolError(disabledOptInToolMessage(name));
      return store.applyProposal(OptInToolInputSchemas.proposal_apply.parse(input), signal);
    }
    if (name === 'asset_import') {
      if (!store.importAsset) throw new ToolError(disabledOptInToolMessage(name));
      return store.importAsset(OptInToolInputSchemas.asset_import.parse(input), signal);
    }
    if (name === 'project_export') {
      if (!store.exportProject) throw new ToolError(disabledOptInToolMessage(name));
      return store.exportProject(OptInToolInputSchemas.project_export.parse(input), signal);
    }
    if (!store.exportStatus) throw new ToolError(disabledOptInToolMessage(name));
    return store.exportStatus(OptInToolInputSchemas.export_status.parse(input), signal);
  }
  return {
    async call<N extends ToolName>(name: N, input: ToolInputs[N], signal: AbortSignal) {
      return structuredClone(await invoke(name, input, signal)) as ToolOutputs[N];
    },
    async callOptIn<N extends OptInToolName>(name: N, input: OptInToolInputs[N], signal: AbortSignal) {
      return structuredClone(await invokeOptIn(name, input, signal)) as OptInToolOutputs[N];
    },
  };
}
