import { current, isDraft } from 'immer';
import { fieldsFor } from '../catalog';
import type { AnyCommand } from '../commands';
import type { EditErrorCode } from '../errors';
import { materializeProps } from '../fields';
import type { MotionClip, Project, Transition } from '../model';
import { clipEnd, sourceFrameAt } from '../time';
import type { PreparedDefinitions } from '../writer';

export class Rejection {
  constructor(
    readonly code: EditErrorCode,
    readonly message: string,
    readonly path: (string | number)[],
  ) {}
}
function missing(field: string): never {
  throw new Rejection('NOT_FOUND', 'Choose an existing item.', [field]);
}
function duplicate(...path: string[]): never {
  throw new Rejection('DUPLICATE_ID', 'Choose a new id.', path);
}

function overlap(p: Project, edge: Transition) {
  const left = p.clips[edge.left];
  const right = p.clips[edge.right];
  if (!left || !right || left.trackId !== right.trackId) return 0;
  return Math.max(0, clipEnd(left) - right.start);
}

// Wait for both ends of a group move before dropping edges. Explicit declarations
// remain subject to exact occupancy validation, regardless of command order.
export function reconcileTransitions(p: Project, edited: Set<string>, commands: readonly AnyCommand[]) {
  if (!edited.size) return;
  const explicit = new Set(commands.flatMap((c) => (c.op === 'transition.set' ? [c.transition.id] : [])));
  for (const edge of Object.values(p.transitions)) {
    if (explicit.has(edge.id) || !(edited.has(edge.left) || edited.has(edge.right))) continue;
    const left = p.clips[edge.left];
    const right = p.clips[edge.right];
    if (!left || !right) continue;
    const frames = overlap(p, edge);
    if (frames >= 2 && frames < Math.min(left.length, right.length)) edge.frames = frames;
    else delete p.transitions[edge.id];
  }
}

export function apply(p: Project, c: AnyCommand, prepared: PreparedDefinitions, edited: Set<string>) {
  function fillDefaults(clip: MotionClip) {
    const fields = fieldsFor(p, clip.component);
    // Keep unknown keys so strict validation can report them at the end of the batch.
    if (fields) clip.props = { ...materializeProps(fields), ...clip.props };
  }
  const unlocked = (id: string, ...path: string[]) => {
    if (p.tracks.find((t) => t.id === id)?.locked)
      throw new Rejection('TRACK_LOCKED', 'Unlock the track first.', path);
  };
  const editable = (id: string) => {
    const clip = p.clips[id] ?? missing('id');
    unlocked(clip.trackId, 'id');
    return clip;
  };
  switch (c.op) {
    case 'project.rename':
      p.name = c.name;
      return;
    case 'track.add': {
      if (p.tracks.some((t) => t.id === c.id)) duplicate('id');
      const { op, index = p.tracks.length, ...track } = c;
      if (index > p.tracks.length)
        throw new Rejection('OUT_OF_RANGE', 'Choose a valid track position.', ['index']);
      p.tracks.splice(index, 0, { ...track, muted: false, hidden: false, locked: false });
      return;
    }
    case 'track.move': {
      const from = p.tracks.findIndex((t) => t.id === c.id);
      if (from < 0) missing('id');
      const [track] = p.tracks.splice(from, 1);
      if (track) p.tracks.splice(Math.min(c.index, p.tracks.length), 0, track);
      return;
    }
    case 'track.update': {
      const track = p.tracks.find((t) => t.id === c.id) ?? missing('id');
      for (const key of ['locked', 'hidden', 'muted', 'name'] as const) {
        if (c[key] !== undefined) Object.assign(track, { [key]: c[key] });
      }
      return;
    }
    case 'asset.register':
      if (p.assets[c.asset.id]) duplicate('asset', 'id');
      p.assets[c.asset.id] = c.asset;
      return;
    case 'motion.define': {
      if (p.components[c.id]) duplicate('id');
      const compiled = prepared[c.id]?.compiled;
      if (!compiled || compiled.length > 256 * 1024)
        throw new Rejection('COMPILE_ERROR', 'Prepare the component before applying it.', ['source']);
      const { op, ...definition } = c;
      p.components[c.id] = { ...definition, compiled };
      // A preceding add or replacement may reference a definition later in this batch.
      for (const clip of Object.values(p.clips)) {
        if (clip.kind === 'motion' && clip.component.type === 'generated' && clip.component.id === c.id)
          fillDefaults(clip);
      }
      return;
    }
    case 'marker.set':
      p.markers[c.id] = { id: c.id, at: c.at, label: c.label };
      return;
    case 'marker.remove':
      if (!p.markers[c.id]) missing('id');
      delete p.markers[c.id];
      return;
    case 'clip.add':
      if (p.clips[c.clip.id]) duplicate('clip', 'id');
      unlocked(c.clip.trackId, 'clip', 'trackId');
      if (c.clip.kind === 'motion') fillDefaults(c.clip);
      p.clips[c.clip.id] = c.clip;
      return;
    case 'clips.concat': {
      const packed = new Set(c.ids);
      if (packed.size !== c.ids.length) duplicate('ids');
      unlocked(c.trackId, 'trackId');
      let start = c.start;
      for (const [index, id] of c.ids.entries()) {
        if (!p.clips[id]) throw new Rejection('NOT_FOUND', 'Choose existing clips to pack.', ['ids', index]);
        const clip = editable(id);
        clip.trackId = c.trackId;
        clip.start = start;
        start = clipEnd(clip);
      }
      for (const edge of Object.values(p.transitions)) {
        if (packed.has(edge.left) && packed.has(edge.right)) delete p.transitions[edge.id];
      }
      return;
    }
    case 'transition.set':
    case 'transition.remove': {
      const id = c.op === 'transition.set' ? c.transition.id : c.id;
      const old = p.transitions[id];
      if (old) {
        editable(old.left);
        editable(old.right);
      }
      if (c.op === 'transition.remove') {
        if (!old) missing('id');
        delete p.transitions[id];
      } else {
        for (const side of ['left', 'right'] as const) {
          const endpoint = p.clips[c.transition[side]];
          if (endpoint) unlocked(endpoint.trackId, 'transition', side);
        }
        p.transitions[id] = c.transition;
      }
      return;
    }
  }
  const clip = editable(c.id);
  switch (c.op) {
    case 'key.set': {
      const { channel } = c;
      clip.keys[channel] ??= [];
      const keys = clip.keys[channel];
      const i = keys.findIndex((k) => k.at >= c.key.at);
      if (i < 0) keys.push(c.key);
      else if (keys[i]?.at === c.key.at) keys[i] = c.key;
      else keys.splice(i, 0, c.key);
      return;
    }
    case 'key.remove': {
      const keys = clip.keys[c.channel];
      const i = keys?.findIndex((k) => k.at === c.at) ?? -1;
      if (!keys || i < 0) missing('at');
      keys.splice(i, 1);
      return;
    }
    case 'clip.remove':
      for (const edge of Object.values(p.transitions)) {
        if (edge.left === c.id || edge.right === c.id) {
          editable(edge.left);
          editable(edge.right);
          delete p.transitions[edge.id];
        }
      }
      delete p.clips[c.id];
      return;
    case 'clip.move':
      unlocked(c.trackId, 'trackId');
      edited.add(c.id);
      clip.trackId = c.trackId;
      clip.start = c.start;
      return;
    case 'clip.trim':
      edited.add(c.id);
      clip.in = sourceFrameAt(clip, c.start);
      clip.start = c.start;
      clip.length = c.length;
      return;
    case 'clip.split': {
      if (p.clips[c.rightId]) duplicate('rightId');
      if (c.at <= clip.start || c.at >= clipEnd(clip))
        throw new Rejection('OUT_OF_RANGE', 'Cut strictly inside the clip.', ['at']);
      for (const edge of Object.values(p.transitions)) {
        const frames = edited.has(edge.left) || edited.has(edge.right) ? overlap(p, edge) : edge.frames;
        if (edge.left === clip.id) {
          if (c.at >= clipEnd(clip) - frames)
            throw new Rejection('OUT_OF_RANGE', 'Cut before the outgoing transition.', ['at']);
          edge.left = c.rightId;
        } else if (edge.right === clip.id && c.at <= clip.start + frames) {
          throw new Rejection('OUT_OF_RANGE', 'Cut after the incoming transition.', ['at']);
        }
      }
      // Newly inserted objects are not Immer proxies. Keep both halves independent even within this batch.
      const right = structuredClone(isDraft(clip) ? current(clip) : clip);
      right.id = c.rightId;
      right.start = c.at;
      right.in = sourceFrameAt(clip, c.at);
      right.length = clipEnd(clip) - c.at;
      clip.length = c.at - clip.start;
      p.clips[c.rightId] = right;
      if (edited.has(clip.id)) edited.add(c.rightId);
      return;
    }
    case 'clip.value':
      clip.values[c.channel] = c.value;
      return;
    case 'caption.text':
      if (clip.kind !== 'caption') throw new Rejection('INVALID_INPUT', 'Choose a caption clip.', ['id']);
      clip.text = c.text;
      return;
    case 'clip.component':
    case 'clip.props':
    case 'clip.retime':
      if (clip.kind !== 'motion') throw new Rejection('INVALID_INPUT', 'Choose a motion clip.', ['id']);
      if (c.op === 'clip.component') {
        clip.component = c.component;
        clip.props = c.props;
        fillDefaults(clip);
      } else if (c.op === 'clip.props') Object.assign(clip.props, c.patch);
      else clip.designDurationInFrames = c.designDurationInFrames;
      return;
  }
}
