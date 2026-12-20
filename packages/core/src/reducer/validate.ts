import { isDraft, original } from 'immer';
import { BUILTIN_CATALOG, fieldsFor } from '../catalog';
import type { AnyCommand } from '../commands';
import type { EditError, EditErrorCode } from '../errors';
import { schemaFor } from '../fields';
import { MAX_FRAMES, type Project, ProjectSchema, propChannelField, TRACK_ACCEPTS } from '../model';
import { checkOccupancy } from '../occupancy';
import { TEMPLATE_CATALOG } from '../templates';
import { clipEnd } from '../time';
import { describePropsError, describeUnknownComponent } from './messages';

function location(commands: readonly AnyCommand[], ids: string[], field: string) {
  for (let i = commands.length - 1; i >= 0; i--) {
    const c = commands[i];
    if (!c) continue;
    const at = (...path: string[]) => ({ commandIndex: i, path });
    switch (c.op) {
      case 'key.set':
        if (ids.includes(c.id) && field === 'keys') return at('key');
        break;
      case 'transition.set':
        if (ids.includes(c.transition.id)) return at('transition', field === 'start' ? 'frames' : field);
        break;
      case 'transition.remove':
        if (ids.includes(c.id)) return at('id');
        break;
      case 'clip.add':
        if (ids.includes(c.clip.id)) return at('clip', field);
        break;
      case 'clips.concat':
        if (c.ids.some((id) => ids.includes(id)) && ['start', 'trackId'].includes(field)) return at(field);
        break;
      case 'track.add':
      case 'motion.define':
      case 'marker.set':
        if (ids.includes(c.id)) return at('id');
        break;
      case 'asset.register':
        if (ids.includes(c.asset.id)) return at('asset', field);
        break;
      case 'clip.split':
        if (ids.includes(c.rightId) || (ids.includes(c.id) && field === 'start')) return at('at');
        break;
      case 'clip.props':
        if (ids.includes(c.id) && field === 'props') return at('patch');
        break;
      case 'clip.component':
        if (ids.includes(c.id) && ['component', 'props'].includes(field)) return at(field);
        break;
      case 'clip.trim':
        if (ids.includes(c.id) && ['start', 'length', 'in'].includes(field))
          return at(field === 'in' ? 'start' : field);
        break;
      case 'clip.retime':
        if (ids.includes(c.id) && field === 'length') return at('designDurationInFrames');
        break;
      case 'clip.move':
        if (ids.includes(c.id) && ['start', 'trackId'].includes(field)) return at(field);
        break;
    }
  }
  return { commandIndex: 0, path: ['op'] };
}

export function validate(p: Project, commands: readonly AnyCommand[]): EditError | undefined {
  let error: EditError | undefined;
  function report(code: EditErrorCode, message: string, ids: string[], field: string) {
    const source = location(commands, ids, field);
    if (!error || source.commandIndex < (error.commandIndex ?? Infinity))
      error = { code, message, ...source };
  }
  const tracks = new Map(p.tracks.map((t) => [t.id, t]));
  if (tracks.size !== p.tracks.length)
    report('DUPLICATE_ID', 'Use distinct track ids.', [...tracks.keys()], 'id');
  for (const record of [p.clips, p.markers, p.components, p.transitions, p.assets]) {
    for (const [id, item] of Object.entries(record)) {
      if (id !== item.id) report('INVALID_INPUT', 'Match the record key to its id.', [id], 'id');
    }
  }
  for (const asset of Object.values(p.assets)) {
    if ((asset.kind === 'image') !== (asset.length === null))
      report('INVALID_INPUT', 'Provide a length for timed media only.', [asset.id], 'length');
  }
  for (const clip of Object.values(p.clips)) {
    const ids = [clip.id];
    const track = tracks.get(clip.trackId);
    if (!track) report('NOT_FOUND', 'Choose an existing track.', ids, 'trackId');
    else if (!TRACK_ACCEPTS[track.kind].includes(clip.kind))
      report('TRACK_MISMATCH', 'Choose a compatible track.', ids, 'trackId');
    if (clipEnd(clip) > MAX_FRAMES || clip.start > MAX_FRAMES)
      report('OUT_OF_RANGE', 'Keep the clip within the timeline.', ids, 'start');
    if (clip.in < 0 || clip.in > MAX_FRAMES)
      report('OUT_OF_RANGE', 'Keep the source offset in range.', ids, 'in');
    for (const [channel, keys] of Object.entries(clip.keys)) {
      const propName = propChannelField(channel);
      if (propName !== undefined) {
        const fields = clip.kind === 'motion' ? fieldsFor(p, clip.component) : undefined;
        const field = fields?.[propName];
        const numbers = fields
          ? Object.entries(fields)
              .filter(([, f]) => f.type === 'number')
              .map(([n]) => n)
          : [];
        if (clip.kind !== 'motion')
          report(
            'INVALID_INPUT',
            `Clip ${clip.id} is a ${clip.kind} clip; ${channel} keys need a motion clip.`,
            ids,
            'keys',
          );
        else if (fields && field?.type !== 'number')
          report(
            'INVALID_INPUT',
            `Clip ${clip.id} has no number field "${propName}" (${channel}). Number fields: ${numbers.join(', ') || 'none'}.`,
            ids,
            'keys',
          );
        else if (field?.type === 'number') {
          const bad = keys.find((k) => k.value < field.min || k.value > field.max);
          if (bad)
            report(
              'OUT_OF_RANGE',
              `Clip ${clip.id} field "${propName}" takes values from ${field.min} to ${field.max}; key at ${bad.at} has ${bad.value}.`,
              ids,
              'keys',
            );
        }
      }
      if (keys.some((k, i) => i > 0 && k.at <= (keys[i - 1]?.at ?? -1)))
        report('INVALID_INPUT', 'Sort keys by distinct source frames.', ids, 'keys');
      if (keys.length > 256) report('OUT_OF_RANGE', 'Use at most 256 keys per channel.', ids, 'keys');
    }
    const end = clip.in + clip.length;
    if (clip.kind === 'motion') {
      if (end > clip.designDurationInFrames)
        report('OUT_OF_RANGE', 'Extend the design or trim the clip.', ids, 'length');
      const fields = fieldsFor(p, clip.component);
      if (!fields) {
        const { type } = clip.component;
        const known =
          type === 'builtin'
            ? Object.keys(BUILTIN_CATALOG)
            : type === 'template'
              ? Object.keys(TEMPLATE_CATALOG)
              : Object.keys(p.components);
        report('NOT_FOUND', describeUnknownComponent(clip.id, clip.component, known), ids, 'component');
        continue;
      }
      if (!schemaFor(fields).safeParse(clip.props).success)
        report('INVALID_PROPS', describePropsError(clip.id, fields, clip.props), ids, 'props');
      for (const [name, field] of Object.entries(fields)) {
        const value = clip.props[name];
        if (field.type !== 'image' || typeof value !== 'string' || value === '') continue;
        if (p.assets[value]?.kind !== 'image')
          report('NOT_FOUND', 'Choose an image asset of this project.', ids, 'props');
      }
    } else if (clip.kind !== 'caption') {
      const asset = p.assets[clip.assetId];
      if (!asset) report('NOT_FOUND', 'Register the asset first.', ids, 'assetId');
      else if (asset.kind !== clip.kind)
        report('INVALID_INPUT', 'Match the clip to the asset kind.', ids, 'assetId');
      else if (asset.length !== null && end > asset.length)
        report('OUT_OF_RANGE', 'Trim the clip to fit its source.', ids, 'length');
    }
  }
  for (const edge of Object.values(p.transitions)) {
    for (const side of ['left', 'right'] as const) {
      if (!p.clips[edge[side]])
        report('NOT_FOUND', 'Choose existing clips for the transition.', [edge.id], side);
    }
  }
  const conflict = checkOccupancy(p);
  if (conflict) {
    const ids = [...conflict.ids];
    const before = isDraft(p) ? original(p) : undefined;
    for (const edge of Object.values(before?.transitions ?? {})) {
      if (ids.includes(edge.left) && ids.includes(edge.right)) ids.push(edge.id);
    }
    report('OVERLAP', conflict.message, ids, 'start');
  }
  if (error) return error;
  const parsed = ProjectSchema.safeParse(p);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const id = issue?.path[1];
    return {
      code: 'INVALID_INPUT',
      message: issue?.message ?? 'Check project fields.',
      ...location(commands, typeof id === 'string' ? [id] : [], 'id'),
    };
  }
}
