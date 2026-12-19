import type { Clip, Project, Transition } from './model';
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
  // Consume each declaration once, when its adjacent pair is encountered.
  const outgoing = new Map<string, Transition>();
  for (const edge of Object.values(project.transitions)) {
    const existing = outgoing.get(edge.left);
    if (existing)
      return { ids: [edge.id, existing.id], message: 'Declare only one outgoing transition per clip.' };
    outgoing.set(edge.left, edge);
  }
  for (const clips of tracks.values()) {
    clips.sort((a, b) => a.start - b.start);
    let previous: Clip | undefined;
    let earlier: Clip | undefined;
    for (const clip of clips) {
      if (previous && earlier && clipEnd(earlier) > clip.start)
        return {
          ids: [earlier.id, previous.id, clip.id],
          message: 'Avoid three overlapping clips.',
        };
      if (previous && clipEnd(previous) > clip.start) {
        const edge = outgoing.get(previous.id);
        const overlap = clipEnd(previous) - clip.start;
        if (
          !edge ||
          edge.right !== clip.id ||
          edge.frames !== overlap ||
          overlap >= Math.min(previous.length, clip.length)
        ) {
          return {
            ids: [previous.id, clip.id, ...(edge ? [edge.id] : [])],
            message: 'Declare the exact overlap and leave each clip longer than its transition.',
          };
        }
        outgoing.delete(previous.id);
      }
      earlier = previous;
      previous = clip;
    }
  }
  for (const edge of outgoing.values()) {
    return {
      ids: [edge.id, edge.left, edge.right],
      message: 'Use a transition between adjacent overlapping clips on the same track.',
    };
  }
}
