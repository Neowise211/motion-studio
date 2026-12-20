import { describe, expect, it } from 'vitest';
import type { Project } from './model';
import {
  buildCloneProjectBundle,
  PORTABLE_BUNDLE_FORMAT,
  PORTABLE_BUNDLE_VERSION,
  PortableProjectBundleSchema,
  parseAndRemapProjectBundle,
  sanitizePortableName,
  serializeProjectBundle,
} from './projectIo';
import { createProject, newId } from './writer';

function buildSampleProject(): Project {
  const project = createProject({ name: 'Demo Launch', preset: '16:9' });
  project.revision = 7;
  const videoTrack = project.tracks[0]!;
  const captionTrack = project.tracks[3]!;
  const assetId = newId('ast');
  const compId = newId('cmp');
  const clipA = newId('clip');
  const clipB = newId('clip');
  const capId = newId('clip');
  const trnId = newId('trn');
  const mrkId = newId('mrk');

  project.assets[assetId] = {
    id: assetId,
    name: '/media/private/folder/intro.mp4',
    sha256: 'a'.repeat(64),
    mime: 'video/mp4',
    kind: 'video',
    length: 120,
    width: 1920,
    height: 1080,
  };
  project.components[compId] = {
    id: compId,
    name: 'Banner',
    source: 'export default () => <div>Hi</div>;',
    compiled: '/* compiled */ export default () => null;',
    fields: {
      headline: { type: 'text', default: 'Hello', maxLength: 80, multiline: false },
    },
  };
  project.clips[clipA] = {
    id: clipA,
    trackId: videoTrack.id,
    kind: 'video',
    assetId,
    start: 0,
    length: 60,
    in: 0,
    values: { opacity: 1 },
    keys: {},
  };
  project.clips[clipB] = {
    id: clipB,
    trackId: videoTrack.id,
    kind: 'motion',
    component: { type: 'generated', id: compId },
    props: { headline: 'World' },
    designDurationInFrames: 60,
    start: 45,
    length: 60,
    in: 0,
    values: {},
    keys: {},
  };
  project.clips[capId] = {
    id: capId,
    trackId: captionTrack.id,
    kind: 'caption',
    text: 'Subtitle line',
    start: 0,
    length: 40,
    in: 0,
    values: {},
    keys: {},
  };
  project.transitions[trnId] = {
    id: trnId,
    left: clipA,
    right: clipB,
    frames: 15,
    kind: 'fade',
  };
  project.markers[mrkId] = { id: mrkId, at: 30, label: 'Beat' };
  return project;
}

describe('portable project bundle (projectIo)', () => {
  it('sanitizes filesystem paths and URI schemes from portable names', () => {
    expect(sanitizePortableName('/media/library/folder/clip.mp4')).toBe('clip.mp4');
    expect(sanitizePortableName('file:///var/media/photo.png')).toBe('photo.png');
    expect(sanitizePortableName('D:\\exports\\audio.wav')).toBe('audio.wav');
    expect(sanitizePortableName('   ')).toBe('asset');
  });

  it('serializes a clean bundle stripping stray fields and machine paths', () => {
    const project = buildSampleProject();
    const dirty = {
      ...project,
      secretPath: '/var/secret/project.json',
      assets: Object.fromEntries(
        Object.entries(project.assets).map(([id, a]) => [id, { ...a, localPath: '/var/media/intro.mp4' }]),
      ),
      markers: Object.fromEntries(
        Object.entries(project.markers).map(([id, m]) => [id, { ...m, extra: 'drop-me' }]),
      ),
    } as Project;

    const bundle = serializeProjectBundle(dirty, { exportedAt: '2026-01-01T00:00:00.000Z' });
    expect(bundle.format).toBe(PORTABLE_BUNDLE_FORMAT);
    expect(bundle.version).toBe(PORTABLE_BUNDLE_VERSION);
    expect(PortableProjectBundleSchema.safeParse(bundle).success).toBe(true);
    const json = JSON.stringify(bundle);
    expect(json).not.toContain('secretPath');
    expect(json).not.toContain('localPath');
    expect(json).not.toContain('/media/private/folder/');
    const [asset] = Object.values(bundle.project.assets);
    expect(asset?.name).toBe('intro.mp4');
  });

  it('parses, remaps all IDs, resets revision, optionally renames and clears compiled code', () => {
    const original = buildSampleProject();
    const bundle = serializeProjectBundle(original, { exportedAt: '2026-01-01T00:00:00.000Z' });
    const nextProjectId = newId('prj');

    const result = parseAndRemapProjectBundle(JSON.stringify(bundle), {
      newProjectId: nextProjectId,
      newName: 'Imported Copy',
    });

    expect(result.warnings).toEqual([]);
    expect(result.missingAssets).toEqual([]);
    expect(result.project.id).toBe(nextProjectId);
    expect(result.project.name).toBe('Imported Copy');
    expect(result.project.revision).toBe(0);

    // Every entity gets a fresh ID.
    expect(Object.keys(result.project.assets)).not.toEqual(Object.keys(original.assets));
    expect(Object.keys(result.project.components)).not.toEqual(Object.keys(original.components));
    expect(Object.keys(result.project.clips)).not.toEqual(Object.keys(original.clips));
    expect(Object.keys(result.project.transitions)).not.toEqual(Object.keys(original.transitions));
    expect(Object.keys(result.project.markers)).not.toEqual(Object.keys(original.markers));
    expect(result.project.tracks.map((t) => t.id)).not.toEqual(original.tracks.map((t) => t.id));

    // All internal references remain consistent.
    const trackIds = new Set(result.project.tracks.map((t) => t.id));
    for (const clip of Object.values(result.project.clips)) {
      expect(trackIds.has(clip.trackId)).toBe(true);
      if (clip.kind === 'video') expect(result.project.assets[clip.assetId]).toBeDefined();
      if (clip.kind === 'motion' && clip.component.type === 'generated') {
        expect(result.project.components[clip.component.id]).toBeDefined();
      }
    }
    const [tr] = Object.values(result.project.transitions);
    expect(tr).toBeDefined();
    expect(result.project.clips[tr!.left]).toBeDefined();
    expect(result.project.clips[tr!.right]).toBeDefined();

    // R3: compiled code from untrusted JSON is always cleared.
    const [comp] = Object.values(result.project.components);
    expect(comp?.compiled).toBe('');
  });

  it('drops dangling media clips, cascading transitions, and flags missingAssets', () => {
    const original = buildSampleProject();
    const missingAssetId = Object.keys(original.assets)[0]!;
    delete original.assets[missingAssetId];
    const bundle = serializeProjectBundle(original, { exportedAt: '2026-01-01T00:00:00.000Z' });

    const result = parseAndRemapProjectBundle(bundle, { newProjectId: newId('prj') });
    expect(result.missingAssets).toContain(missingAssetId);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
    expect(Object.values(result.project.clips).some((c) => c.kind === 'video')).toBe(false);
    expect(Object.keys(result.project.transitions)).toHaveLength(0);
    // Non-dangling caption and motion clips survive.
    expect(Object.keys(result.project.clips)).toHaveLength(2);
  });

  it('clears dangling image prop fields on motion clips and flags missingAssets', () => {
    const project = createProject({ name: 'Prop Image Test', preset: '16:9' });
    const compId = newId('cmp');
    const missingImg = newId('ast');
    const clipId = newId('clip');
    project.components[compId] = {
      id: compId,
      name: 'Card',
      source: 'export default () => <div />;',
      compiled: '',
      fields: { cover: { type: 'image', default: '' } },
    };
    project.clips[clipId] = {
      id: clipId,
      trackId: project.tracks[0]!.id,
      kind: 'motion',
      component: { type: 'generated', id: compId },
      props: { cover: missingImg },
      designDurationInFrames: 60,
      start: 0,
      length: 60,
      in: 0,
      values: {},
      keys: {},
    };
    const bundle = serializeProjectBundle(project, { exportedAt: '2026-01-01T00:00:00.000Z' });
    const result = parseAndRemapProjectBundle(bundle, { newProjectId: newId('prj') });
    expect(result.missingAssets).toEqual([missingImg]);
    const [clip] = Object.values(result.project.clips);
    expect(clip?.kind === 'motion' && clip.props.cover).toBe('');
  });

  it('rejects malformed JSON and invalid bundle shapes', () => {
    expect(() => parseAndRemapProjectBundle('{bad', { newProjectId: newId('prj') })).toThrow();
    expect(() =>
      parseAndRemapProjectBundle({ format: 'wrong', version: 1 }, { newProjectId: newId('prj') }),
    ).toThrow();
    const valid = serializeProjectBundle(buildSampleProject(), {
      exportedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(() =>
      parseAndRemapProjectBundle({ ...valid, extraField: true }, { newProjectId: newId('prj') }),
    ).toThrow();
  });

  it('clones a project into a clean portable bundle with fresh IDs and reset revision', () => {
    const original = buildSampleProject();
    const cloneId = newId('prj');
    const cloned = buildCloneProjectBundle(original, cloneId, 'Cloned Project', {
      exportedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(PortableProjectBundleSchema.safeParse(cloned).success).toBe(true);
    expect(cloned.project.id).toBe(cloneId);
    expect(cloned.project.name).toBe('Cloned Project');
    expect(cloned.project.revision).toBe(0);
    expect(Object.keys(cloned.project.clips)).toHaveLength(Object.keys(original.clips).length);
    expect(Object.keys(cloned.project.transitions)).toHaveLength(1);
    expect(Object.keys(cloned.project.clips)).not.toEqual(Object.keys(original.clips));
  });
});
