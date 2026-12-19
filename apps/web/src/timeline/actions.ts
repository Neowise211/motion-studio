import { type Clip, type Command, clipEnd, newId, type Project, type Proposal } from '@motion-studio/core';
import { playhead, useEditor } from '../state/store';

export function send(commands: Command[], label: string) {
  if (commands.length) void useEditor.getState().dispatch(commands, label);
}
export function split() {
  const { project, selection } = useEditor.getState();
  if (!project) return;
  const at = playhead.frame;
  const commands: Command[] = [];
  for (const id of selection) {
    const c = project.clips[id];
    if (c && at > c.start && at < clipEnd(c) && !project.tracks.find((t) => t.id === c.trackId)?.locked)
      commands.push({ op: 'clip.split', id, at, rightId: newId('clip') });
  }
  send(commands, 'Split clips');
}
export function remove() {
  const { project, selection } = useEditor.getState();
  if (!project) return;
  send(
    selection.filter((id) => project.clips[id]).map((id) => ({ op: 'clip.remove', id })),
    'Delete clips',
  );
}
export function concat(selected: Clip[]) {
  const first = selected[0];
  if (first)
    send(
      [{ op: 'clips.concat', trackId: first.trackId, start: first.start, ids: selected.map((c) => c.id) }],
      'Concat selected',
    );
}
export function preview(project: Project, proposal: Proposal | null, candidate: Project | null) {
  if (
    proposal?.status !== 'pending' ||
    proposal.projectId !== project.id ||
    proposal.baseRevision !== project.revision
  )
    return [];
  return proposal.changedIds.flatMap((id) => candidate?.clips[id] ?? project.clips[id] ?? []);
}
