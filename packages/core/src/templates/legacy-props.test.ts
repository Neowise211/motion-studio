import { expect, it } from 'vitest';
import { apply, projectWithVideo, trackId, tryApply } from '../../../../tests/acceptance/helpers';
import { BUILTIN_CATALOG, fieldsFor } from '../catalog';
import { materializeProps } from '../fields';
import type { Clip, MotionClip } from '../model';
import { propsAt } from '../time';
import { simulate } from '../writer';
import { fillTemplateProps, TEMPLATE_CATALOG } from './index';

// Props as saved before the fields in `added` existed.
const LEGACY: Record<string, string[]> = {
  pointer: ['path', 'ripple', 'rippleColor', 'enter', 'exit'],
  scribble: ['cursor', 'cursorAfter', 'cursorSize'],
  waveform: ['style', 'grow', 'growStart', 'growFrames', 'align', 'lineMode', 'blipWidth'],
  typeText: ['annotate', 'highlight2', 'highlightColor2'],
};

function oldProject(id: string) {
  const state = projectWithVideo();
  const component = { type: 'template', id } as const;
  const fields = fieldsFor(state.project, component);
  if (!fields) throw new Error(id);
  const clip: Clip = {
    id: 'clip_old',
    kind: 'motion',
    trackId: trackId(state.project, 'overlay'),
    start: 0,
    length: 30,
    in: 0,
    values: {},
    keys: {},
    component,
    props: {},
    designDurationInFrames: 30,
  };
  const added = state.project.revision;
  void added;
  const next = apply(state, [{ op: 'clip.add', clip }]);
  const saved = structuredClone(next);
  const props = (saved.project.clips.clip_old as MotionClip).props as Record<string, unknown>;
  for (const key of Object.keys(props))
    if ((LEGACY[id] ?? []).some((prefix) => key === prefix || key.startsWith(prefix))) delete props[key];
  return { saved, fields, props };
}

it.each(Object.keys(LEGACY))('loads, edits and patches a project saved with old %s props', (id) => {
  const { saved, fields, props } = oldProject(id);
  expect(Object.keys(props).length).toBeLessThan(Object.keys(fields).length);
  const rename = simulate(saved.project, [{ op: 'project.rename', name: 'Renamed' }]);
  expect(rename.ok).toBe(true);
  // Patch a field that did not exist when the project was saved.
  const added = Object.keys(fields).find((k) =>
    (LEGACY[id] ?? []).some((p) => k === p || k.startsWith(p)),
  ) as string;
  const value = (fields[added] as { default: string | number | boolean }).default;
  const patched = apply(saved, [{ op: 'clip.props', id: 'clip_old', patch: { [added]: value } }]);
  expect(patched.project.clips.clip_old).toMatchObject({ props: materializeProps(fields) });
});

it('still rejects unknown keys and bad values on a legacy clip', () => {
  const { saved } = oldProject('pointer');
  const unknown = tryApply(saved, [{ op: 'clip.props', id: 'clip_old', patch: { nope: 1 } }]);
  expect(unknown.ok).toBe(false);
  const bad = tryApply(saved, [{ op: 'clip.props', id: 'clip_old', patch: { size: 'huge' } }]);
  expect(bad.ok).toBe(false);
});

it('backfills missing defaults for every library template and builtin on any edit', () => {
  for (const id of Object.keys(TEMPLATE_CATALOG)) {
    const { saved, fields } = oldProject(id);
    const props = (saved.project.clips.clip_old as MotionClip).props as Record<string, unknown>;
    const dropped = Object.keys(fields).at(-1) as string;
    delete props[dropped];
    const res = apply(saved, [{ op: 'project.rename', name: 'x' }]);
    expect((res.project.clips.clip_old as MotionClip).props).toHaveProperty(dropped);
  }
  expect(Object.keys(BUILTIN_CATALOG).length).toBeGreaterThan(0);
});

it('backfills the old pointer look: no fades and a ring in the stored pointer colour', () => {
  const { saved } = oldProject('pointer');
  const clip = saved.project.clips.clip_old as MotionClip;
  clip.props.color = '#ff0000';
  const next = apply(saved, [{ op: 'project.rename', name: 'x' }]);
  expect((next.project.clips.clip_old as MotionClip).props).toMatchObject({
    enter: 0,
    exit: 0,
    ripple: true,
    rippleColor: '#ff0000',
  });
});

it('combines keyed props with backfilled defaults: sampled values win, missing keys are filled', () => {
  const fields = TEMPLATE_CATALOG.pointer?.fields;
  if (!fields) throw new Error('pointer');
  const stored = { ...materializeProps(fields), color: '#ff0000', size: 64 };
  for (const key of ['path', 'ripple', 'rippleColor', 'enter', 'exit'])
    delete (stored as Record<string, unknown>)[key];
  const clip = {
    props: stored,
    keys: {
      'prop:size': [
        { at: 0, value: 40, ease: 'linear' as const },
        { at: 20, value: 120, ease: 'linear' as const },
      ],
      // A field the clip never stored: its keys still apply.
      'prop:enter': [
        { at: 0, value: 4, ease: 'linear' as const },
        { at: 20, value: 8, ease: 'linear' as const },
      ],
    },
  };
  const sampled = propsAt(clip, fields, 10);
  const filled = fillTemplateProps('pointer', fields, sampled);
  expect(filled.size).toBe(80);
  expect(filled.enter).toBe(6);
  expect(filled.exit).toBe(0);
  expect(filled.ripple).toBe(true);
  expect(filled.rippleColor).toBe('#ff0000');
});
