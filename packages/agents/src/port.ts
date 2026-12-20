import {
  BUILTIN_CATALOG,
  type Project,
  type Proposal,
  type ProposeInput,
  projectDuration,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import type { ToolPort } from './contract';
import { ToolInputSchemas, type ToolInputs, type ToolName, type ToolOutputs } from './tools';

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
    const generated = Object.values(project.components).map(({ id, name, fields }) => ({ id, name, fields }));
    if (name === 'components_list') return { builtins, templates, generated };
    return {
      ...project,
      components: Object.fromEntries(generated.map((c) => [c.id, c])),
      durationInFrames: projectDuration(project),
      builtins,
      templates,
    };
  }
  return {
    async call<N extends ToolName>(name: N, input: ToolInputs[N], signal: AbortSignal) {
      return structuredClone(await invoke(name, input, signal)) as ToolOutputs[N];
    },
  };
}
