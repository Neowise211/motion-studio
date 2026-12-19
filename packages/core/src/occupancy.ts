import type { Clip, Project } from './model';
import { clipEnd } from './time';

export type Conflict = { ids: string[]; message: string };

/** Shared by the writer and drag feedback. Returns the first conflicting pair. */
export function checkOccupancy(project: Pick<Project, 'clips' | 'transitions'>): Conflict | undefined {
  const tracks = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const group = tracks.get(clip.trackId) ?? [];
    group.push(clip);
    tracks.set(clip.trackId, group);
  }
  for (const clips of tracks.values()) {
    clips.sort((a, b) => a.start - b.start);
    let previous: Clip | undefined;
    for (const clip of clips) {
      if (previous && clipEnd(previous) > clip.start)
        return { ids: [previous.id, clip.id], message: 'Move or trim the overlapping clips.' };
      previous = clip;
    }
  }
}
