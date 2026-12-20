import { type Clip, type Command, FPS, newId } from '@motion-studio/core';
import { assetBeats } from '../api/client';
import { useEditor } from '../state/store';

export function beatMarkers(
  clip: Pick<Clip, 'start' | 'in' | 'length'>,
  beats: number[],
  existing: Set<number>,
): Command[] {
  const commands: Command[] = [];
  for (const seconds of beats) {
    const offset = seconds * FPS - clip.in;
    if (offset < 0 || offset >= clip.length) continue;
    const at = clip.start + Math.min(clip.length - 1, Math.round(offset));
    if (existing.has(at)) continue;
    existing.add(at);
    commands.push({ op: 'marker.set', id: newId('mrk'), at, label: 'beat' });
  }
  return commands;
}

export async function addBeatMarkers(id: string) {
  const { project } = useEditor.getState();
  const clip = project?.clips[id];
  if (!project || clip?.kind !== 'audio') return;
  try {
    const { beats } = await assetBeats(project.id, clip.assetId);
    const current = useEditor.getState().project;
    if (current?.id !== project.id) return;
    if (current.revision !== project.revision)
      throw new Error('Project changed during beat analysis. Try again.');
    const existing = new Set(
      Object.values(project.markers)
        .filter((m) => m.label === 'beat')
        .map((m) => m.at),
    );
    const commands = beatMarkers(clip, beats, existing);
    if (!commands.length) throw new Error('No new beats found in this clip.');
    const limit = 100; // BatchSchema caps one undoable edit at 100 commands.
    if (commands.length > limit)
      throw new Error(
        `Found ${commands.length} beats. Trim or split the clip to add at most ${limit} markers in one edit.`,
      );
    await useEditor.getState().dispatch(commands, 'Add beat markers');
  } catch (error) {
    if (useEditor.getState().project?.id === project.id)
      useEditor.setState({ error: error instanceof Error ? error.message : 'Beat analysis failed.' });
  }
}
