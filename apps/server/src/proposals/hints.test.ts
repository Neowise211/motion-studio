import { type Clip, createProject, initialState, type Project, simulate } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { layoutHints } from './hints';

function build(
  template: string,
  props: Record<string, string | number | boolean>,
  preset: '16:9' | '9:16' = '16:9',
): { project: Project; ids: string[] } {
  const base = createProject({ name: 'Hints', preset });
  const track = base.tracks.find((t) => t.kind === 'overlay')?.id as string;
  const clip: Clip = {
    id: 'clip_h',
    kind: 'motion',
    trackId: track,
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'template', id: template },
    props,
    designDurationInFrames: 60,
  };
  const sim = simulate(initialState(base).project, [{ op: 'clip.add', clip }]);
  if (!sim.ok) throw new Error(sim.error.message);
  return { project: sim.value.project, ids: sim.value.changedIds };
}
const hints = (t: string, p: Record<string, string | number | boolean>, preset?: '16:9' | '9:16') => {
  const { project, ids } = build(t, p, preset);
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
  expect(hints('uiPanel', { content: '@img:ast_abc123 **Mae**' })).toEqual([]);
  expect(hints('uiPanel', { content: 'See ast_abc123' })[0]).toContain('raw asset id');
});

it('caps hints at 10 and ignores unchanged clips', () => {
  const { project } = build('typeText', { text: 'Hi', fontSize: 20 });
  expect(layoutHints(project, [])).toEqual([]);
  expect(layoutHints(project, Array(30).fill('clip_h')).length).toBeLessThanOrEqual(10);
});
