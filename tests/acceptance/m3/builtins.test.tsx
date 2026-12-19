// M3 locked acceptance: five built-in templates with field manifests; props edits re-render without a prompt.
import { BUILTIN_CATALOG, type BuiltinId, materializeProps, schemaFor } from '@motion-studio/core';
import { BUILTINS } from '@motion-studio/motion';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { apply, expectError, projectWithVideo, titleClip, tryApply } from '../helpers';

const IDS = Object.keys(BUILTIN_CATALOG) as BuiltinId[];
const textOf = (html: string) => html.replace(/<[^>]+>/g, '');

function render(id: BuiltinId, frame: number, props: Record<string, string | number | boolean>) {
  const def = BUILTINS[id];
  const Component = def.component;
  return renderToStaticMarkup(
    <Component
      frame={frame}
      duration={def.defaultDurationInFrames}
      fps={30}
      width={1080}
      height={1920}
      props={props}
    />,
  );
}

describe('M3 built-ins', () => {
  it('has exactly the five catalog templates, with matching fields and valid defaults', () => {
    expect(IDS.sort()).toEqual(['counter', 'endCard', 'lowerThird', 'quote', 'title']);
    for (const id of IDS) {
      expect(BUILTINS[id].id).toBe(id);
      expect(BUILTINS[id].fields).toEqual(BUILTIN_CATALOG[id].fields);
      const defaults = materializeProps(BUILTIN_CATALOG[id].fields);
      expect(schemaFor(BUILTIN_CATALOG[id].fields).safeParse(defaults).success).toBe(true);
    }
  });

  it('renders every template at the first, middle and last frame as a pure function of the frame', () => {
    for (const id of IDS) {
      const props = materializeProps(BUILTIN_CATALOG[id].fields);
      const d = BUILTINS[id].defaultDurationInFrames;
      for (const f of [0, Math.floor(d / 2), d - 1]) {
        const a = render(id, f, props);
        expect(a.length).toBeGreaterThan(0);
        expect(render(id, f, props)).toBe(a);
      }
    }
  });

  it('shows new title text and colour after a props edit, with no new prompt', () => {
    let s = projectWithVideo('9:16');
    s = apply(s, [{ op: 'clip.add', clip: titleClip(s.project, 'clip_t', 0, 90, 'Before') }]);
    s = apply(s, [{ op: 'clip.props', id: 'clip_t', patch: { text: 'Launch day', color: '#ff3366' } }]);
    const clip = s.project.clips.clip_t;
    if (clip?.kind !== 'motion') throw new Error('expected a motion clip');
    const html = render('title', 60, clip.props);
    expect(textOf(html)).toContain('Launch day');
    expect(html.toLowerCase()).toContain('#ff3366');
  });

  it('rejects props that do not match the fields', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: titleClip(s.project, 'clip_t', 0) }]);
    expectError(tryApply(s, [{ op: 'clip.props', id: 'clip_t', patch: { color: 'red' } }]), 'INVALID_PROPS');
    expectError(tryApply(s, [{ op: 'clip.props', id: 'clip_t', patch: { nope: 1 } }]), 'INVALID_PROPS');
  });

  it('materializes default props when a clip is added with partial props', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: titleClip(s.project, 'clip_t', 0, 90, 'Only text') }]);
    const clip = s.project.clips.clip_t;
    if (clip?.kind !== 'motion') throw new Error('expected a motion clip');
    expect(clip.props).toEqual({ ...materializeProps(BUILTIN_CATALOG.title.fields), text: 'Only text' });
  });
});
