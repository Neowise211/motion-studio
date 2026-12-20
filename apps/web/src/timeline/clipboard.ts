import { type Clip, type Command, clipEnd, MAX_FRAMES, newId, type Project } from '@motion-studio/core';
import { indexTracks, visible } from './geometry';

export function snapshot(project: Project, clips: Clip[]) {
  const ids = new Set(clips.map((c) => c.id));
  return structuredClone({
    clips,
    tracks: project.tracks.filter((t) => clips.some((c) => c.trackId === t.id)),
    transitions: Object.values(project.transitions).filter((t) => ids.has(t.left) && ids.has(t.right)),
  });
}
export type Clipboard = ReturnType<typeof snapshot>;

// Advance the entire selection past each conflict so gaps and layer alignment survive.
function firstFree(project: Project, clips: Clip[], offset: number) {
  const rows = indexTracks(project);
  const limit = MAX_FRAMES - Math.max(...clips.map(clipEnd));
  let delta = offset;
  while (delta <= limit) {
    const before = delta;
    for (const c of clips) {
      const row = rows.get(c.trackId) ?? [];
      const conflict = visible(row, c.start + delta, clipEnd(c) + delta).at(-1);
      if (conflict) delta = clipEnd(conflict) - c.start;
    }
    if (before === delta) return delta;
  }
  return offset;
}

export function copyBatch(project: Project, source: Clipboard, at?: number): Command[] {
  const { clips, tracks, transitions } = source;
  if (!clips.length) return [];
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map(clipEnd));
  const delta = at === undefined ? firstFree(project, clips, end - start) : at - start;
  if (end + delta > MAX_FRAMES) return [];

  const commands: Command[] = [];
  const ids = new Map(clips.map((c) => [c.id, newId('clip')]));
  function copyId(id: string) {
    const copy = ids.get(id);
    if (!copy) throw Error('Missing clip in selection');
    return copy;
  }
  const rows = indexTracks(project);
  // Insert from front to back so earlier insertion indices stay valid.
  for (const track of tracks.slice().reverse()) {
    const group = clips.filter((c) => c.trackId === track.id);
    const row = rows.get(track.id);
    const index = project.tracks.findIndex((t) => t.id === track.id);
    let trackId = track.id;
    if (
      !row ||
      project.tracks[index]?.locked ||
      group.some((c) => visible(row, c.start + delta, clipEnd(c) + delta).length)
    ) {
      trackId = newId('trk');
      commands.push({
        op: 'track.add',
        id: trackId,
        kind: track.kind,
        name: `${track.name.slice(0, 59)} copy`,
        index: index < 0 ? project.tracks.length : index + 1,
      });
    }
    for (const c of group) {
      // Keys use source frames. Moving start alone shifts their timeline positions.
      commands.push({ op: 'clip.add', clip: { ...c, id: copyId(c.id), trackId, start: c.start + delta } });
    }
  }
  for (const t of transitions) {
    commands.push({
      op: 'transition.set',
      transition: { ...t, id: newId('trn'), left: copyId(t.left), right: copyId(t.right) },
    });
  }
  return commands;
}
