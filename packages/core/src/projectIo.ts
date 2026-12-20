// Portable project bundle serialization, strict validation, ID remapping and cloning. Pure, no filesystem I/O.
import { z } from 'zod';
import { fieldsFor } from './catalog';
import {
  type Asset,
  type Clip,
  type Id,
  IdSchema,
  type Key,
  type Marker,
  type MotionDefinition,
  type Project,
  ProjectSchema,
  TRACK_ACCEPTS,
  type Track,
  type Transition,
} from './model';
import { checkOccupancy } from './occupancy';
import { newId } from './writer';

export const PORTABLE_BUNDLE_FORMAT = 'motion-studio-project' as const;
export const PORTABLE_BUNDLE_VERSION = 1 as const;

export const PortableProjectBundleSchema = z.strictObject({
  format: z.literal(PORTABLE_BUNDLE_FORMAT),
  version: z.literal(PORTABLE_BUNDLE_VERSION),
  exportedAt: z.iso.datetime(),
  project: ProjectSchema,
});
export type PortableProjectBundle = z.infer<typeof PortableProjectBundleSchema>;

export type ImportProjectOptions = {
  newProjectId: Id;
  newName?: string;
};

export type ImportedProjectResult = {
  project: Project;
  warnings: string[];
  missingAssets: string[];
};

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeEntries<T>(record: Record<string, T> | undefined): [string, T][] {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return [];
  return Object.entries(record).filter(([key]) => !RESERVED_KEYS.has(key));
}

/**
 * Strip directory prefixes, URI schemes and control characters from a portable name (such as an asset filename)
 * so machine-local filesystem paths never enter an exported or imported bundle.
 */
export function sanitizePortableName(raw: string, fallback = 'asset'): string {
  const withoutScheme = raw.replace(/^file:\/\//i, '');
  const parts = withoutScheme.split(/[\\/]+/);
  const base = [...(parts.at(-1) ?? '')]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
  const safe = base || fallback;
  return safe.slice(0, 200);
}

function cleanKeys(raw: Record<string, Key[]>): Record<string, Key[]> {
  const out: Record<string, Key[]> = {};
  for (const [channel, keys] of safeEntries(raw)) {
    out[channel] = keys.map((key) => ({
      at: key.at,
      value: key.value,
      ease:
        typeof key.ease === 'string'
          ? key.ease
          : { bezier: [key.ease.bezier[0], key.ease.bezier[1], key.ease.bezier[2], key.ease.bezier[3]] },
    }));
  }
  return out;
}

function cleanTrack(track: Track): Track {
  return {
    id: track.id,
    kind: track.kind,
    name: track.name,
    locked: track.locked,
    muted: track.muted,
    hidden: track.hidden,
  };
}

function cleanAsset(asset: Asset): Asset {
  const out: Asset = {
    id: asset.id,
    name: sanitizePortableName(asset.name, 'asset'),
    sha256: asset.sha256,
    mime: asset.mime,
    kind: asset.kind,
    length: asset.length,
  };
  if (asset.width !== undefined) out.width = asset.width;
  if (asset.height !== undefined) out.height = asset.height;
  return out;
}

function cleanComponent(comp: MotionDefinition, clearCompiled: boolean): MotionDefinition {
  const fields: MotionDefinition['fields'] = {};
  for (const [name, field] of safeEntries(comp.fields)) {
    const base = {
      ...(field.label !== undefined ? { label: field.label } : {}),
      ...(field.description !== undefined ? { description: field.description } : {}),
    };
    switch (field.type) {
      case 'text':
        fields[name] = {
          type: 'text',
          ...base,
          default: field.default,
          maxLength: field.maxLength,
          multiline: field.multiline,
        };
        break;
      case 'color':
        fields[name] = { type: 'color', ...base, default: field.default };
        break;
      case 'number':
        fields[name] = {
          type: 'number',
          ...base,
          min: field.min,
          max: field.max,
          ...(field.step !== undefined ? { step: field.step } : {}),
          default: field.default,
        };
        break;
      case 'boolean':
        fields[name] = { type: 'boolean', ...base, default: field.default };
        break;
      case 'image':
        fields[name] = { type: 'image', ...base, default: '' };
        break;
      case 'enum':
        fields[name] = { type: 'enum', ...base, values: [...field.values], default: field.default };
        break;
    }
  }
  return {
    id: comp.id,
    name: comp.name,
    source: comp.source,
    compiled: clearCompiled ? '' : comp.compiled,
    fields,
  };
}

function cleanClip(clip: Clip): Clip {
  const values: Clip['values'] = {};
  for (const [k, v] of safeEntries(clip.values as Record<string, number | undefined>)) {
    if (v !== undefined) (values as Record<string, number>)[k] = v;
  }
  const base = {
    id: clip.id,
    trackId: clip.trackId,
    start: clip.start,
    length: clip.length,
    in: clip.in,
    values,
    keys: cleanKeys(clip.keys),
  };
  if (clip.kind === 'motion') {
    const props: Record<string, string | number | boolean> = {};
    for (const [k, v] of safeEntries(clip.props)) props[k] = v;
    return {
      ...base,
      kind: 'motion',
      component:
        clip.component.type === 'generated'
          ? { type: 'generated', id: clip.component.id }
          : clip.component.type === 'builtin'
            ? { type: 'builtin', id: clip.component.id }
            : { type: 'template', id: clip.component.id },
      props,
      designDurationInFrames: clip.designDurationInFrames,
    };
  }
  if (clip.kind === 'caption') {
    return { ...base, kind: 'caption', text: clip.text };
  }
  return { ...base, kind: clip.kind, assetId: clip.assetId };
}

function cleanTransition(transition: Transition): Transition {
  const out: Transition = {
    id: transition.id,
    left: transition.left,
    right: transition.right,
    frames: transition.frames,
    kind: transition.kind,
  };
  if (transition.options) {
    const opts: NonNullable<Transition['options']> = {};
    const o = transition.options;
    if (o.direction !== undefined) opts.direction = o.direction;
    if (o.edge !== undefined) opts.edge = o.edge;
    if (o.edgeColor !== undefined) opts.edgeColor = o.edgeColor;
    if (o.edgeColor2 !== undefined) opts.edgeColor2 = o.edgeColor2;
    if (o.edgeWidth !== undefined) opts.edgeWidth = o.edgeWidth;
    if (o.waves !== undefined) opts.waves = o.waves;
    if (o.amplitude !== undefined) opts.amplitude = o.amplitude;
    if (o.centerX !== undefined) opts.centerX = o.centerX;
    if (o.centerY !== undefined) opts.centerY = o.centerY;
    if (o.easing !== undefined) opts.easing = o.easing;
    if (Object.keys(opts).length > 0) out.options = opts;
  }
  return out;
}

function cleanMarker(marker: Marker): Marker {
  return { id: marker.id, at: marker.at, label: marker.label };
}

function stripProjectFields(project: Project, clearCompiled: boolean): Project {
  const assets: Record<string, Asset> = {};
  for (const [id, asset] of safeEntries(project.assets)) {
    assets[id] = cleanAsset(asset);
  }
  const components: Record<string, MotionDefinition> = {};
  for (const [id, comp] of safeEntries(project.components)) {
    components[id] = cleanComponent(comp, clearCompiled);
  }
  const clips: Record<string, Clip> = {};
  for (const [id, clip] of safeEntries(project.clips)) {
    clips[id] = cleanClip(clip);
  }
  const transitions: Record<string, Transition> = {};
  for (const [id, transition] of safeEntries(project.transitions)) {
    transitions[id] = cleanTransition(transition);
  }
  const markers: Record<string, Marker> = {};
  for (const [id, marker] of safeEntries(project.markers)) {
    markers[id] = cleanMarker(marker);
  }
  return {
    schemaVersion: project.schemaVersion,
    id: project.id,
    name: project.name,
    revision: project.revision,
    fps: project.fps,
    preset: project.preset,
    width: project.width,
    height: project.height,
    assets,
    components,
    tracks: Array.isArray(project.tracks) ? project.tracks.map(cleanTrack) : [],
    clips,
    transitions,
    markers,
  };
}

/**
 * Create a clean, validated portable JSON bundle from a project.
 * Strips stray non-schema properties and removes directory prefixes from asset names so no machine paths leak.
 */
export function serializeProjectBundle(
  project: Project,
  options: { exportedAt?: string } = {},
): PortableProjectBundle {
  const stripped = stripProjectFields(project, false);
  const validatedProject = ProjectSchema.parse(stripped);
  return PortableProjectBundleSchema.parse({
    format: PORTABLE_BUNDLE_FORMAT,
    version: PORTABLE_BUNDLE_VERSION,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    project: validatedProject,
  });
}

function remapProject(
  source: Project,
  options: ImportProjectOptions,
  clearCompiled: boolean,
): ImportedProjectResult {
  const newProjectId = IdSchema.parse(options.newProjectId);
  const newName =
    options.newName !== undefined ? ProjectSchema.shape.name.parse(options.newName.trim()) : source.name;
  const warnings: string[] = [];
  const missingAssetSet = new Set<string>();

  const trackIdMap = new Map<string, Id>();
  const oldTrackById = new Map<string, Track>();
  const tracks: Track[] = [];
  for (const track of source.tracks) {
    if (oldTrackById.has(track.id)) {
      warnings.push(`Dropped duplicate track "${track.name}" (${track.id}).`);
      continue;
    }
    const freshId = newId('trk');
    oldTrackById.set(track.id, track);
    trackIdMap.set(track.id, freshId);
    tracks.push({ ...cleanTrack(track), id: freshId });
  }

  const assetIdMap = new Map<string, Id>();
  const validOldAssets = new Map<string, Asset>();
  const assets: Record<string, Asset> = {};
  for (const [key, asset] of safeEntries(source.assets)) {
    if (key !== asset.id) {
      warnings.push(`Dropped asset with mismatched key "${key}" and id "${asset.id}".`);
      continue;
    }
    if ((asset.kind === 'image') !== (asset.length === null)) {
      warnings.push(`Dropped asset "${asset.name}" (${asset.id}) with inconsistent media length.`);
      continue;
    }
    const freshId = newId('ast');
    validOldAssets.set(asset.id, asset);
    assetIdMap.set(asset.id, freshId);
    assets[freshId] = { ...cleanAsset(asset), id: freshId };
  }

  const componentIdMap = new Map<string, Id>();
  const validOldComponents = new Set<string>();
  const components: Record<string, MotionDefinition> = {};
  for (const [key, comp] of safeEntries(source.components)) {
    if (key !== comp.id) {
      warnings.push(`Dropped component with mismatched key "${key}" and id "${comp.id}".`);
      continue;
    }
    const freshId = newId('cmp');
    validOldComponents.add(comp.id);
    componentIdMap.set(comp.id, freshId);
    components[freshId] = { ...cleanComponent(comp, clearCompiled), id: freshId };
  }

  const clipIdMap = new Map<string, Id>();
  const clips: Record<string, Clip> = {};
  for (const [key, rawClip] of safeEntries(source.clips)) {
    if (key !== rawClip.id) {
      warnings.push(`Dropped clip with mismatched key "${key}" and id "${rawClip.id}".`);
      continue;
    }
    const oldTrack = oldTrackById.get(rawClip.trackId);
    const mappedTrackId = trackIdMap.get(rawClip.trackId);
    if (!oldTrack || !mappedTrackId) {
      warnings.push(`Dropped clip ${rawClip.id}: missing track ${rawClip.trackId}.`);
      continue;
    }
    if (!TRACK_ACCEPTS[oldTrack.kind].includes(rawClip.kind)) {
      warnings.push(
        `Dropped clip ${rawClip.id}: ${rawClip.kind} clip is incompatible with ${oldTrack.kind} track.`,
      );
      continue;
    }
    const cleaned = cleanClip(rawClip);
    if (cleaned.kind === 'video' || cleaned.kind === 'audio' || cleaned.kind === 'image') {
      const oldAsset = validOldAssets.get(cleaned.assetId);
      const mappedAssetId = assetIdMap.get(cleaned.assetId);
      if (!oldAsset || !mappedAssetId) {
        missingAssetSet.add(cleaned.assetId);
        warnings.push(`Dropped ${cleaned.kind} clip ${cleaned.id}: missing asset ${cleaned.assetId}.`);
        continue;
      }
      if (oldAsset.kind !== cleaned.kind) {
        missingAssetSet.add(cleaned.assetId);
        warnings.push(
          `Dropped ${cleaned.kind} clip ${cleaned.id}: asset ${cleaned.assetId} is ${oldAsset.kind}.`,
        );
        continue;
      }
      if (oldAsset.length !== null && cleaned.in + cleaned.length > oldAsset.length) {
        warnings.push(`Dropped ${cleaned.kind} clip ${cleaned.id}: range exceeds asset length.`);
        continue;
      }
      const freshId = newId('clip');
      clipIdMap.set(cleaned.id, freshId);
      clips[freshId] = { ...cleaned, id: freshId, trackId: mappedTrackId, assetId: mappedAssetId };
    } else if (cleaned.kind === 'motion') {
      if (cleaned.in + cleaned.length > cleaned.designDurationInFrames) {
        warnings.push(`Dropped motion clip ${cleaned.id}: range exceeds designDurationInFrames.`);
        continue;
      }
      if (cleaned.component.type === 'generated' && !validOldComponents.has(cleaned.component.id)) {
        warnings.push(
          `Dropped motion clip ${cleaned.id}: missing generated component ${cleaned.component.id}.`,
        );
        continue;
      }
      const nextComponent =
        cleaned.component.type === 'generated'
          ? {
              type: 'generated' as const,
              id: componentIdMap.get(cleaned.component.id) ?? cleaned.component.id,
            }
          : cleaned.component;
      const fields = fieldsFor({ components }, nextComponent);
      if (!fields) {
        warnings.push(`Dropped motion clip ${cleaned.id}: unknown component ${cleaned.component.id}.`);
        continue;
      }
      const nextProps = { ...cleaned.props };
      for (const [propName, field] of Object.entries(fields)) {
        if (field.type !== 'image') continue;
        const val = nextProps[propName];
        if (typeof val !== 'string' || val === '') continue;
        const oldAsset = validOldAssets.get(val);
        const mappedAssetId = assetIdMap.get(val);
        if (!oldAsset || oldAsset.kind !== 'image' || !mappedAssetId) {
          missingAssetSet.add(val);
          nextProps[propName] = '';
          warnings.push(`Cleared missing image asset ${val} from clip ${cleaned.id} prop "${propName}".`);
        } else {
          nextProps[propName] = mappedAssetId;
        }
      }
      const freshId = newId('clip');
      clipIdMap.set(cleaned.id, freshId);
      clips[freshId] = {
        ...cleaned,
        id: freshId,
        trackId: mappedTrackId,
        component: nextComponent,
        props: nextProps,
      };
    } else {
      const freshId = newId('clip');
      clipIdMap.set(cleaned.id, freshId);
      clips[freshId] = { ...cleaned, id: freshId, trackId: mappedTrackId };
    }
  }

  const transitions: Record<string, Transition> = {};
  for (const [key, rawTransition] of safeEntries(source.transitions)) {
    if (key !== rawTransition.id) {
      warnings.push(`Dropped transition with mismatched key "${key}" and id "${rawTransition.id}".`);
      continue;
    }
    const left = clipIdMap.get(rawTransition.left);
    const right = clipIdMap.get(rawTransition.right);
    if (!left || !right) {
      warnings.push(`Dropped transition ${rawTransition.id}: referenced clip is missing.`);
      continue;
    }
    const freshId = newId('trn');
    transitions[freshId] = { ...cleanTransition(rawTransition), id: freshId, left, right };
  }

  // Drop any dangling/invalid transitions that fail occupancy after clip cleanup.
  while (true) {
    const conflict = checkOccupancy({ clips, transitions });
    if (!conflict) break;
    const badTransitionId = conflict.ids.find((id) => Object.hasOwn(transitions, id));
    if (!badTransitionId) break;
    delete transitions[badTransitionId];
    warnings.push(`Dropped inconsistent transition ${badTransitionId}: ${conflict.message}`);
  }

  const markers: Record<string, Marker> = {};
  for (const [key, rawMarker] of safeEntries(source.markers)) {
    if (key !== rawMarker.id) {
      warnings.push(`Dropped marker with mismatched key "${key}" and id "${rawMarker.id}".`);
      continue;
    }
    const freshId = newId('mrk');
    markers[freshId] = { ...cleanMarker(rawMarker), id: freshId };
  }

  const project = ProjectSchema.parse({
    schemaVersion: 1,
    id: newProjectId,
    name: newName,
    revision: 0,
    fps: source.fps,
    preset: source.preset,
    width: source.width,
    height: source.height,
    assets,
    components,
    tracks,
    clips,
    transitions,
    markers,
  });

  return {
    project,
    warnings,
    missingAssets: [...missingAssetSet],
  };
}

/**
 * Strictly validate an untrusted JSON project bundle, assign `newProjectId`, reset `revision` to 0,
 * optionally rename, remap all internal entity IDs consistently, clear untrusted `compiled` code (R3),
 * and drop dangling media/clip/transition references with clear warnings and `missingAssets`.
 */
export function parseAndRemapProjectBundle(
  rawJson: string | unknown,
  options: ImportProjectOptions,
): ImportedProjectResult {
  let parsedJson: unknown = rawJson;
  if (typeof rawJson === 'string') {
    try {
      parsedJson = JSON.parse(rawJson);
    } catch {
      throw new Error('Bundle is not valid JSON.');
    }
  }
  const bundle = PortableProjectBundleSchema.parse(parsedJson);
  return remapProject(bundle.project, options, true);
}

/**
 * Clone an existing project into a clean portable bundle with a fresh project ID, fresh internal IDs,
 * revision reset to 0, and an optional new name.
 */
export function buildCloneProjectBundle(
  project: Project,
  newProjectId: Id,
  newName?: string,
  options: { exportedAt?: string } = {},
): PortableProjectBundle {
  const clean = serializeProjectBundle(project, options);
  const { project: cloned } = remapProject(clean.project, { newProjectId, newName }, false);
  return PortableProjectBundleSchema.parse({
    format: PORTABLE_BUNDLE_FORMAT,
    version: PORTABLE_BUNDLE_VERSION,
    exportedAt: options.exportedAt ?? clean.exportedAt,
    project: cloned,
  });
}
