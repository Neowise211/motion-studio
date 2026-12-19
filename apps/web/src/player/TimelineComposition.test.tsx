import { type Clip, createProject, type MotionClip, type Project } from '@motion-studio/core';
import { TimelineComposition, timelineMetadata } from '@motion-studio/motion';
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

// Keep Remotion’s sequence and frame context, replacing only browser media decoders.
vi.mock('remotion', async (importOriginal) => {
  const original = await importOriginal<typeof import('remotion')>();
  function Media({
    src,
    trimBefore,
    volume,
    muted,
  }: {
    src: string;
    trimBefore: number;
    volume: number;
    muted: boolean;
  }) {
    return (
      <span>
        {src} offset={trimBefore} gain={volume} muted={String(muted)}
      </span>
    );
  }
  return { ...original, Audio: Media, OffthreadVideo: Media };
});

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
      inputProps={{ project, assetUrls: { ast_sample: '/sample' } }}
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

it.each(['audio', 'video'] as const)(
  'samples %s volume on the trimmed clock and passes track mute',
  (kind) => {
    const clip: Clip = {
      kind,
      id: 'clip_media',
      assetId: 'ast_sample',
      trackId: base.tracks.find((t) => t.kind === kind)?.id ?? 'missing',
      start: 5,
      in: 10,
      length: 15,
      values: {},
      keys: {
        volume: [
          { at: 10, value: 0, ease: 'linear' },
          { at: 20, value: 1, ease: 'linear' },
        ],
      },
    };
    expect(render(10, [clip])).toContain('/sample offset=10 gain=0.5 muted=false');
    expect(render(10, [clip], { tracks: base.tracks.map((track) => ({ ...track, muted: true })) })).toContain(
      'muted=true',
    );
  },
);

it('uses the same preset and exclusive end for Player and render metadata', () => {
  expect(timelineMetadata(base)).toEqual({ width: 1920, height: 1080, fps: 30, durationInFrames: 1 });
  expect(timelineMetadata({ ...base, clips: { [title.id]: title } }).durationInFrames).toBe(25);
});
