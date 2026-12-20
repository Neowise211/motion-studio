import { expect, it, vi } from 'vitest';
import { apply, projectWithVideo, rid, trackId, tryApply } from '../../../../tests/acceptance/helpers';
import * as catalog from '../catalog';
import { componentName, fieldsFor } from '../catalog';
import { FieldsSchema, materializeProps, schemaFor, TemplateFieldsSchema } from '../fields';
import { type Clip, ComponentRefSchema } from '../model';
import { redo, undo } from '../writer';
import { TEMPLATE_CATALOG } from './index';

const imageAsset = (id: string) =>
  ({
    id,
    name: 'cover.png',
    sha256: 'a'.repeat(64),
    mime: 'image/png',
    kind: 'image',
    length: null,
  }) as const;

function templateClip(trackId: string, id: string, props: Record<string, string>) {
  return {
    id,
    kind: 'motion',
    trackId,
    start: 0,
    length: 30,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'template', id: 'background' },
    props,
    designDurationInFrames: 30,
  } as const satisfies Clip;
}

it('keeps every manifest valid: id matches its key, fields parse, defaults satisfy the schema', () => {
  for (const [key, manifest] of Object.entries(TEMPLATE_CATALOG)) {
    expect(manifest.id).toBe(key);
    expect(ComponentRefSchema.safeParse({ type: 'template', id: key }).success).toBe(true);
    expect(TemplateFieldsSchema.safeParse(manifest.fields).success).toBe(true);
    expect(schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields)).success).toBe(true);
    expect(manifest.category.length).toBeGreaterThan(0);
    expect(manifest.defaultDurationInFrames).toBeGreaterThan(0);
  }
});

it('keeps every catalog example valid against its template fields', () => {
  for (const manifest of Object.values(TEMPLATE_CATALOG)) {
    for (const example of manifest.examples ?? []) {
      expect(example.title.length).toBeGreaterThan(0);
      const parsed = schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields, example.props));
      expect(parsed.success, `${manifest.id}: ${example.title}`).toBe(true);
      if (example.durationInFrames !== undefined) expect(example.durationInFrames).toBeGreaterThan(0);
    }
  }
});

it('accepts an optional one-sentence description on every field type and bounds its length', () => {
  const fields = {
    a: { type: 'text', default: '', description: 'Shown to agents.' },
    b: { type: 'color', default: '#ffffff', description: 'Fill colour.' },
    c: { type: 'number', min: 0, max: 1, default: 0, description: 'From 0 to 1.' },
    d: { type: 'boolean', default: true, description: 'On or off.' },
    e: { type: 'image', default: '', description: 'An image asset id.' },
    f: { type: 'enum', values: ['x'], default: 'x', description: 'One choice.' },
  };
  expect(FieldsSchema.safeParse(fields).success).toBe(true);
  expect(
    FieldsSchema.safeParse({ a: { type: 'text', default: '', description: 'x'.repeat(241) } }).success,
  ).toBe(false);
});

it('resolves templates by own keys only', () => {
  const project = projectWithVideo().project;
  expect(fieldsFor(project, { type: 'template', id: 'background' })).toBe(
    TEMPLATE_CATALOG.background?.fields,
  );
  expect(componentName(project, { type: 'template', id: 'background' })).toBe('Background');
  expect(fieldsFor(project, { type: 'template', id: 'toString' })).toBeUndefined();
  expect(fieldsFor(project, { type: 'template', id: 'missingOne' })).toBeUndefined();
});

it('adds a template clip with defaults filled and rejects an unknown template', () => {
  const s = projectWithVideo();
  const overlay = trackId(s.project, 'overlay');
  const next = apply(s, [{ op: 'clip.add', clip: templateClip(overlay, 'clip_bg', { color: '#fff9f2' }) }]);
  expect(next.project.clips.clip_bg).toMatchObject({
    props: { mode: 'solid', color: '#fff9f2', color2: '#2a2a40', angle: 180 },
  });
  const unknown = {
    ...templateClip(overlay, 'clip_x', {}),
    component: { type: 'template', id: 'nopeNope' },
  } as const;
  expect(tryApply(s, [{ op: 'clip.add', clip: unknown }])).toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' },
  });
});

it('accepts image fields only as empty or as an id of an image asset in the project', () => {
  const fields = FieldsSchema.parse({ cover: { type: 'image', default: '' } });
  const schema = schemaFor(fields);
  expect(schema.safeParse({ cover: '' }).success).toBe(true);
  expect(schema.safeParse({ cover: 'ast_cover' }).success).toBe(true);
  expect(schema.safeParse({ cover: 'https://example.com/x.png' }).success).toBe(false);
  expect(FieldsSchema.safeParse({ cover: { type: 'image', default: 'ast_cover' } }).success).toBe(false);

  const s = apply(projectWithVideo(), [{ op: 'asset.register', asset: imageAsset('ast_cover') }]);
  const overlay = trackId(s.project, 'overlay');
  const define = (image: string) => [
    {
      op: 'motion.define' as const,
      id: 'cmp_card',
      name: 'Card',
      fields: { cover: { type: 'image' as const, default: '' as const } },
      source: 'example',
    },
    {
      op: 'clip.add' as const,
      clip: {
        ...templateClip(overlay, 'clip_card', { cover: image }),
        component: { type: 'generated' as const, id: 'cmp_card' },
      },
    },
  ];
  const prepared = { cmp_card: { compiled: 'example' } };
  expect(tryApply(s, define('ast_cover'), prepared)).toMatchObject({ ok: true });
  expect(tryApply(s, define('ast_v1'), prepared)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  expect(tryApply(s, define('ast_gone'), prepared)).toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' },
  });
});

it('keeps generated definitions limited to 32 fields', () => {
  const fields = Object.fromEntries(
    Array.from({ length: 33 }, (_, i) => [`f${i}`, { type: 'boolean', default: false }]),
  );
  expect(FieldsSchema.safeParse(fields).success).toBe(false);
  expect(TemplateFieldsSchema.safeParse(fields).success).toBe(true);
});

it.each(['typeText', 'checkbox'])('upgrades legacy %s clips on unrelated edits and history replay', (id) => {
  const state = projectWithVideo();
  const component = { type: 'template', id } as const;
  const fields = fieldsFor(state.project, component);
  if (!fields) throw new Error(id);
  const legacy = Object.fromEntries(
    Object.entries(fields).filter(
      ([key]) => !key.startsWith('annotate') && key !== 'highlight2' && key !== 'highlightColor2',
    ),
  );
  const clip = { ...templateClip(trackId(state.project, 'overlay'), 'clip_old', {}), component };
  // Record real add/remove history with the previous manifest.
  const spy = vi.spyOn(catalog, 'fieldsFor').mockReturnValue(legacy);
  const old = (() => {
    try {
      return apply(state, [{ op: 'clip.add', clip }]);
    } finally {
      spy.mockRestore();
    }
  })();
  expect(old.project.clips.clip_old).not.toHaveProperty('props.annotate');
  const mute = { op: 'track.update', id: trackId(state.project, 'audio'), muted: true } as const;
  const expected = { props: materializeProps(fields) };
  expect(apply(old, [mute]).project.clips.clip_old).toMatchObject(expected);
  const replay = (action: typeof undo, s: typeof state) => {
    const result = action(s, {
      projectId: s.project.id,
      expectedRevision: s.project.revision,
      requestId: rid(),
    });
    if (!result.ok) throw new Error(result.error.message);
    return result.value.state;
  };
  const restored = replay(undo, apply(old, [{ op: 'clip.remove', id: clip.id }]));
  const redone = replay(redo, replay(undo, old));
  for (const s of [restored, redone]) {
    expect(s.project.clips.clip_old).toMatchObject(expected);
    expect(apply(s, [mute]).project.clips.clip_old).toMatchObject(expected);
  }
});
