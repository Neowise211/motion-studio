import {
  type Clip,
  type Command,
  createProject,
  initialState,
  type Project,
  simulate,
} from '@motion-studio/core';
import { expect, it } from 'vitest';
import { layoutHints } from './hints';

function buildProject(commands: (project: Project) => Command[], preset: '16:9' | '9:16' = '16:9') {
  const base = createProject({ name: 'Hints', preset });
  const sim = simulate(initialState(base).project, commands(base));
  if (!sim.ok) throw new Error(sim.error.message);
  return { project: sim.value.project, ids: sim.value.changedIds };
}

function makeTypeTextClip(
  id: string,
  trackId: string,
  props: Record<string, string | number | boolean>,
  overrides: Partial<Pick<Clip, 'start' | 'length' | 'in' | 'values' | 'keys'>> = {},
): Clip {
  const length = overrides.length ?? 60;
  return {
    id,
    kind: 'motion',
    trackId,
    start: overrides.start ?? 0,
    length,
    in: overrides.in ?? 0,
    values: overrides.values ?? {},
    keys: overrides.keys ?? {},
    component: { type: 'template', id: 'typeText' },
    props,
    designDurationInFrames: (overrides.in ?? 0) + length,
  };
}

function build(
  template: string,
  props: Record<string, string | number | boolean>,
  preset: '16:9' | '9:16' = '16:9',
  overrides: Partial<Pick<Clip, 'start' | 'length' | 'in' | 'values' | 'keys'>> = {},
): { project: Project; ids: string[] } {
  const length = overrides.length ?? 60;
  return buildProject((base) => {
    const track = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    const clip: Clip = {
      id: 'clip_h',
      kind: 'motion',
      trackId: track,
      start: overrides.start ?? 0,
      length,
      in: overrides.in ?? 0,
      values: overrides.values ?? {},
      keys: overrides.keys ?? {},
      component: { type: 'template', id: template },
      props,
      designDurationInFrames: (overrides.in ?? 0) + length,
    };
    return [{ op: 'clip.add', clip }];
  }, preset);
}
const hints = (
  t: string,
  p: Record<string, string | number | boolean>,
  preset?: '16:9' | '9:16',
  overrides?: Partial<Pick<Clip, 'start' | 'length' | 'in' | 'values' | 'keys'>>,
) => {
  const { project, ids } = build(t, p, preset, overrides);
  return layoutHints(project, ids);
};

it('flags a small short headline on 1920x1080', () => {
  expect(hints('typeText', { text: 'Make it count', fontSize: 56 })[0]).toContain(
    'Headline at 56 px reads small on 1920x1080; promos use 90-110 px',
  );
});

it('flags a headline below 5% of the frame height on other sizes', () => {
  expect(hints('typeText', { text: 'Hi there', fontSize: 80 }, '9:16')[0]).toContain(
    'reads small on 1080x1920',
  );
});

it('does not flag a long line or a good headline, and the default size is fine', () => {
  expect(hints('typeText', { text: 'one two three four five six seven eight', fontSize: 56 })).toEqual([]);
  expect(hints('typeText', { text: 'Big idea', fontSize: 100 })).toEqual([]);
  expect(hints('typeText', { text: 'Big idea' })).toEqual([]);
});

it('flags small uiPanel text and narrow panels at scale 1 only', () => {
  expect(hints('uiPanel', { fontSize: 20 }).join(' ')).toContain('Panel text at 20 px');
  expect(hints('uiPanel', { width: 400 }).join(' ')).toContain('400 px wide');
  expect(hints('uiPanel', { width: 400, fontSize: 20, scale: 2 })).toEqual([]);
  expect(hints('uiPanel', { width: 1100, fontSize: 32 })).toEqual([]);
});

it('flags raw asset ids in text fields but not @img tokens', () => {
  expect(hints('typeText', { text: 'Photo ast_abc123 here', fontSize: 100 })[0]).toContain('raw asset id');
  expect(hints('uiPanel', { content: '@img:ast_abc123 **Ada**' })).toEqual([]);
  expect(hints('uiPanel', { content: 'See ast_abc123' })[0]).toContain('raw asset id');
});

it('flags typeText still typing when the clip ends or within the last 0.3 s', () => {
  // 48 chars at 24 cps at 30 fps = 60 frames; clip ends at 60 -> still typing.
  expect(hints('typeText', { text: 'a'.repeat(48), charsPerSecond: 24, fontSize: 96 })[0]).toContain(
    'still typing when the clip ends',
  );
  // 41 chars at 24 cps at 30 fps = 51.25 frames; limit is 60 - 9 = 51 -> inside final 0.3 s.
  expect(hints('typeText', { text: 'a'.repeat(41), charsPerSecond: 24, fontSize: 96 })[0]).toContain(
    'still typing when the clip ends',
  );
  // 40 chars at 24 cps at 30 fps = 50 frames <= 51 -> clean.
  expect(hints('typeText', { text: 'a'.repeat(40), charsPerSecond: 24, fontSize: 96 })).toEqual([]);
  // Non-type modes and enter overrides ignore typing timing.
  expect(
    hints('typeText', { text: 'a'.repeat(80), mode: 'words', charsPerSecond: 24, fontSize: 96 }),
  ).toEqual([]);
  expect(hints('typeText', { text: 'a'.repeat(80), mode: 'type', enter: 'rise', fontSize: 96 })).toEqual([]);
});

it('flags a typed line that starts more than 1 s after its clip starts', () => {
  expect(
    hints('typeText', { text: 'Hi', startFrame: 31, fontSize: 96 }, '16:9', { length: 120 })[0],
  ).toContain('after the clip starts');
  expect(hints('typeText', { text: 'Hi', startFrame: 30, fontSize: 96 }, '16:9', { length: 120 })).toEqual(
    [],
  );
  // Respects clip.in as the clip start on the source clock.
  expect(
    hints('typeText', { text: 'Hi', startFrame: 60, fontSize: 96 }, '16:9', { in: 30, length: 120 }),
  ).toEqual([]);
  expect(
    hints('typeText', { text: 'Hi', startFrame: 61, fontSize: 96 }, '16:9', { in: 30, length: 120 })[0],
  ).toContain('after the clip starts');
  // Non-type mode ignores startFrame delay.
  expect(
    hints('typeText', { text: 'Hi', mode: 'fade', startFrame: 60, fontSize: 96 }, '16:9', { length: 120 }),
  ).toEqual([]);
});

it('flags overlapping text clips on screen with overlapping boxes once per pair', () => {
  const { project, ids } = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_over2', kind: 'overlay', name: 'Text 2' },
      { op: 'clip.add', clip: makeTypeTextClip('clip_a', t1, { text: 'Hello world', fontSize: 96 }) },
      {
        op: 'clip.add',
        clip: makeTypeTextClip(
          'clip_b',
          'trk_over2',
          { text: 'Second line', fontSize: 96 },
          { start: 30, length: 60 },
        ),
      },
    ];
  });
  const got = layoutHints(project, ids);
  expect(got).toHaveLength(1);
  expect(got[0]).toContain('clip_a');
  expect(got[0]).toContain('clip_b');
  expect(got[0]).toContain('overlap');
  // Also catches overlap when only the newly added clip is in changedIds.
  expect(layoutHints(project, ['clip_b'])).toHaveLength(1);
});

it('flags horizontally crossing left and right aligned text clips', () => {
  const { project, ids } = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_over2', kind: 'overlay', name: 'Text 2' },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_l', t1, {
          text: 'A very wide left headline',
          fontSize: 96,
          align: 'left',
        }),
      },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_r', 'trk_over2', {
          text: 'A very wide right headline',
          fontSize: 96,
          align: 'right',
        }),
      },
    ];
  });
  expect(layoutHints(project, ids).join(' ')).toContain('overlap');
});

it('does not flag text clips separated in time, layout, keyframes, visibility, or transitions', () => {
  // Separated in time.
  const sequential = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'clip.add', clip: makeTypeTextClip('clip_a', t1, { text: 'First', fontSize: 96 }) },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_b', t1, { text: 'Second', fontSize: 96 }, { start: 60 }),
      },
    ];
  });
  expect(layoutHints(sequential.project, sequential.ids)).toEqual([]);

  // Separated vertically (vertical top vs bottom, and y -420 vs y 0).
  const vertical = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_v2', kind: 'overlay', name: 'Text 2' },
      { op: 'track.add', id: 'trk_v3', kind: 'overlay', name: 'Text 3' },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_top', t1, { text: 'Top', fontSize: 96, vertical: 'top' }),
      },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_bot', 'trk_v2', { text: 'Bottom', fontSize: 96, vertical: 'bottom' }),
      },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_mid', 'trk_v3', { text: 'Middle', fontSize: 96 }, { values: { y: 0 } }),
      },
    ];
  });
  expect(layoutHints(vertical.project, vertical.ids)).toEqual([]);

  // Separated horizontally (short left and right).
  const horizontal = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_h2', kind: 'overlay', name: 'Text 2' },
      { op: 'clip.add', clip: makeTypeTextClip('clip_l', t1, { text: 'Left', fontSize: 96, align: 'left' }) },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_r', 'trk_h2', { text: 'Right', fontSize: 96, align: 'right' }),
      },
    ];
  });
  expect(layoutHints(horizontal.project, horizontal.ids)).toEqual([]);

  // Moved apart via keyframes before overlap midpoint.
  const keyed = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_k2', kind: 'overlay', name: 'Text 2' },
      {
        op: 'clip.add',
        clip: makeTypeTextClip(
          'clip_a',
          t1,
          { text: 'Headline', fontSize: 96 },
          {
            length: 90,
            keys: {
              y: [
                { at: 20, value: 0, ease: 'backOut' },
                { at: 40, value: -400, ease: 'linear' },
              ],
              scale: [
                { at: 20, value: 1, ease: 'backOut' },
                { at: 40, value: 0.65, ease: 'linear' },
              ],
            },
          },
        ),
      },
      {
        op: 'clip.add',
        clip: makeTypeTextClip('clip_b', 'trk_k2', { text: 'Body', fontSize: 96 }, { start: 45, length: 60 }),
      },
    ];
  });
  expect(layoutHints(keyed.project, keyed.ids)).toEqual([]);

  // Connected by a transition.
  const transition = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'clip.add', clip: makeTypeTextClip('clip_a', t1, { text: 'One', fontSize: 96 }) },
      { op: 'clip.add', clip: makeTypeTextClip('clip_b', t1, { text: 'Two', fontSize: 96 }, { start: 45 }) },
      {
        op: 'transition.set',
        transition: { id: 'trn_1', left: 'clip_a', right: 'clip_b', frames: 15, kind: 'fade' },
      },
    ];
  });
  expect(layoutHints(transition.project, transition.ids)).toEqual([]);

  // Hidden track or zero opacity.
  const hidden = buildProject((base) => {
    const t1 = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
    return [
      { op: 'track.add', id: 'trk_hid', kind: 'overlay', name: 'Hidden' },
      { op: 'track.update', id: 'trk_hid', hidden: true },
      { op: 'track.add', id: 'trk_op', kind: 'overlay', name: 'Fade' },
      { op: 'clip.add', clip: makeTypeTextClip('clip_a', t1, { text: 'Visible', fontSize: 96 }) },
      { op: 'clip.add', clip: makeTypeTextClip('clip_b', 'trk_hid', { text: 'Hidden', fontSize: 96 }) },
      {
        op: 'clip.add',
        clip: makeTypeTextClip(
          'clip_c',
          'trk_op',
          { text: 'Gone', fontSize: 96 },
          { values: { opacity: 0 } },
        ),
      },
    ];
  });
  expect(layoutHints(hidden.project, hidden.ids)).toEqual([]);
});

it('caps hints at 10 and ignores unchanged clips', () => {
  const { project } = build('typeText', { text: 'Hi', fontSize: 20 });
  expect(layoutHints(project, [])).toEqual([]);
  expect(layoutHints(project, Array(30).fill('clip_h')).length).toBeLessThanOrEqual(10);
});
