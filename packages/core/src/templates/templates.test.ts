import { expect, it } from 'vitest';
import { apply, projectWithVideo, trackId, tryApply } from '../../../../tests/acceptance/helpers';
import { componentName, fieldsFor } from '../catalog';
import { FieldsSchema, materializeProps, schemaFor } from '../fields';
import { type Clip, ComponentRefSchema } from '../model';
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
    expect(FieldsSchema.safeParse(manifest.fields).success).toBe(true);
    expect(schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields)).success).toBe(true);
    expect(manifest.category.length).toBeGreaterThan(0);
    expect(manifest.defaultDurationInFrames).toBeGreaterThan(0);
  }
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
