import { createProject, materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { TEMPLATES, TimelineComposition } from '@motion-studio/motion';
import { Thumbnail } from '@remotion/player';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

const base = createProject({ preset: '16:9', name: 'Templates' });

function render(id: string, frame: number, props: Record<string, string | number | boolean>) {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(id);
  const length = manifest.defaultDurationInFrames;
  const clip = {
    id: 'clip_t',
    trackId: base.tracks.find((t) => t.kind === 'overlay')?.id ?? 'missing',
    start: 0,
    length,
    in: 0,
    kind: 'motion' as const,
    component: { type: 'template' as const, id },
    props: { ...materializeProps(manifest.fields), ...props },
    designDurationInFrames: length,
    values: {},
    keys: {},
  };
  const project = { ...base, clips: { [clip.id]: clip } };
  return renderToStaticMarkup(
    <Thumbnail
      noSuspense
      component={TimelineComposition}
      inputProps={{ project, assetUrls: {} }}
      compositionWidth={project.width}
      compositionHeight={project.height}
      durationInFrames={length}
      fps={project.fps}
      frameToDisplay={frame}
    />,
  );
}

it('registers one component per manifest, with the same id and fields', () => {
  expect(Object.keys(TEMPLATES).sort()).toEqual(Object.keys(TEMPLATE_CATALOG).sort());
  for (const [id, template] of Object.entries(TEMPLATES)) {
    expect(template.id).toBe(id);
    expect(template.fields).toEqual(TEMPLATE_CATALOG[id]?.fields);
  }
});

it('renders every template with its defaults at the first, middle and last frame', () => {
  for (const [id, manifest] of Object.entries(TEMPLATE_CATALOG)) {
    const last = manifest.defaultDurationInFrames - 1;
    for (const frame of [0, Math.floor(last / 2), last]) {
      const html = render(id, frame, {});
      expect(html).not.toContain('Missing component');
      expect(render(id, frame, {})).toBe(html);
    }
  }
});

it('fills the frame with the background colour or gradient', () => {
  expect(render('background', 0, { color: '#321134' })).toContain('background:#321134');
  expect(render('background', 0, { mode: 'linear', angle: 90 })).toContain('linear-gradient(90deg');
});
