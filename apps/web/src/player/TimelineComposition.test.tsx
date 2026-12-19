import { type Clip, createProject, type MotionClip, type Project } from '@motion-studio/core';
import { TimelineComposition } from '@motion-studio/motion';
import { Thumbnail } from '@remotion/player';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('../../../../packages/motion/src/builtins', () => ({
  BUILTINS: {
    title: {
      component: ({ frame, duration }: { frame: number; duration: number }) => (
        <span>
          sample {frame}/{duration}
        </span>
      ),
    },
  },
}));

const base = createProject({ preset: '16:9', name: 'Playback' });
const title: MotionClip = {
  id: 'clip_title',
  trackId: base.tracks[0]?.id ?? 'missing',
  start: 5,
  length: 20,
  in: 10,
  kind: 'motion',
  component: { type: 'builtin', id: 'title' },
  props: {},
  designDurationInFrames: 60,
  values: {},
  keys: {
    x: [
      { at: 10, value: 0, ease: 'linear' },
      { at: 30, value: 100, ease: 'linear' },
    ],
  },
};

function render(frame: number, clips: Clip[], overrides: Partial<Project> = {}) {
  const project = { ...base, clips: Object.fromEntries(clips.map((c) => [c.id, c])), ...overrides };
  return renderToStaticMarkup(
    <Thumbnail
      noSuspense
      component={TimelineComposition}
      inputProps={{ project, assetUrls: {} }}
      compositionWidth={project.width}
      compositionHeight={project.height}
      durationInFrames={60}
      fps={project.fps}
      frameToDisplay={frame}
    />,
  );
}

it('shows only the half-open interval', () => {
  expect(render(4, [title])).not.toContain('sample');
  expect(render(5, [title])).toContain('sample 10/60');
  expect(render(24, [title])).toContain('sample 29/60');
  expect(render(25, [title])).not.toContain('sample');
});

it('continues both the design and source-keyed transform across a split', () => {
  const original = render(13, [title]);
  expect(original).toContain('sample 18/60');
  expect(original).toContain('translate(40px, 0px)');
  expect(
    render(13, [
      { ...title, length: 8 },
      { ...title, id: 'clip_right', start: 13, in: 18, length: 12 },
    ]),
  ).toEqual(original);
});

it('paints tracks back to front, excluding hidden tracks', () => {
  const caption: Clip = {
    id: 'clip_text',
    kind: 'caption',
    trackId: base.tracks[3]?.id ?? 'missing',
    start: 0,
    length: 20,
    in: 0,
    values: {},
    keys: {},
    text: 'Foreground',
  };
  expect(render(5, [caption, title])).toMatch(/sample .*Foreground/);
  expect(
    render(5, [caption, title], { tracks: base.tracks.map((t) => ({ ...t, hidden: t.kind === 'caption' })) }),
  ).not.toContain('Foreground');
});

it.each([
  ['fade', 'opacity:0.5'],
  ['slide', 'translateX(50%)'],
  ['wipe', 'inset(0 50% 0 0)'],
] as const)('composites the incoming clip last for %s', (kind, style) => {
  const right = { ...title, id: 'clip_next', start: 20, in: 0 };
  const transitions = { trn_edge: { id: 'trn_edge', left: title.id, right: right.id, frames: 5, kind } };
  const html = render(22, [right, title], { transitions });
  expect(html).toMatch(/sample 27\/60.*sample 2\/60/);
  expect(html).toContain(style);
});
