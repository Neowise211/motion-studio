import { expect, it, vi } from 'vitest';
import { apply, projectWithVideo, rid, trackId } from '../../../../tests/acceptance/helpers';
import * as catalog from '../catalog';
import { fieldsFor } from '../catalog';
import { materializeProps } from '../fields';
import { redo, undo } from '../writer';
import { TEMPLATE_CATALOG } from './index';
import { textMotionFields } from './textMotion';

// Projects and history saved before `textMotionFields` existed carry typeText props without those keys.
// The generic "backfill missing template props with field defaults" step of PR #59 covers every template, so
// this test needs no typeText-specific migration. It switches on when that step is on main, which is also when
// the pointer manifest has the `path` field that PR adds; before that the check cannot pass for any template.
const genericBackfillOnMain = 'path' in (TEMPLATE_CATALOG.pointer?.fields ?? {});

it('spreads the text-motion group into typeText with defaults that leave old projects unchanged', () => {
  const fields = TEMPLATE_CATALOG.typeText?.fields ?? {};
  for (const key of Object.keys(textMotionFields)) expect(fields[key]).toBe(textMotionFields[key]);
  const defaults = materializeProps(textMotionFields);
  expect(defaults).toMatchObject({ enter: 'inherit', exit: 'none', emphasisScale: 1, emphasisWords: '' });
});

it.runIf(genericBackfillOnMain)(
  'loads, edits and replays history of a typeText clip saved before the text-motion fields existed',
  () => {
    const state = projectWithVideo();
    const component = { type: 'template', id: 'typeText' } as const;
    const fields = fieldsFor(state.project, component);
    if (!fields) throw new Error('typeText');
    const legacy = Object.fromEntries(Object.entries(fields).filter(([key]) => !(key in textMotionFields)));
    const clip = {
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
    } as const;
    // Record real add/remove history with the previous manifest.
    const spy = vi.spyOn(catalog, 'fieldsFor').mockReturnValue(legacy);
    const old = (() => {
      try {
        return apply(state, [{ op: 'clip.add', clip }]);
      } finally {
        spy.mockRestore();
      }
    })();
    expect(old.project.clips.clip_old).not.toHaveProperty('props.enter');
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
  },
);
