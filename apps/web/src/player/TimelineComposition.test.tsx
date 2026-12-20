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

vi.mock('../../../../packages/motion/src/generated/GeneratedClip', () => ({
  GeneratedClip: ({
    compiled,
    clipId,
    frame,
    duration,
    assetUrls,
  }: import('../../../../packages/motion/src/generated/GeneratedClip').GeneratedClipProps) => (
    <span>
      {compiled} {clipId} {frame}/{duration} {assetUrls.ast_sample}
    </span>
  ),
}));

it('passes compiled scenes, source time and scoped assets through the generated renderer', () => {
  const clip: MotionClip = { ...title, component: { type: 'generated', id: 'cmp_art' } };
  const definition = { id: 'cmp_art', name: 'Art', compiled: 'prepared', source: 'uncompiled', fields: {} };
  expect(render(13, [clip], { components: { cmp_art: definition } })).toContain(
    'prepared clip_title 18/60 /sample',
  );
  expect(render(13, [clip])).toContain('Missing component');
});

it.each(['audio', 'video'] as const)(
  'premounts upcoming %s and crossfades keyed gains through the overlap',
  (kind) => {
    const left: Clip = {
      kind,
      id: 'clip_left',
      assetId: 'ast_sample',
      trackId: title.trackId,
      start: 5,
      length: 40,
      in: 10,
      values: {},
      keys: { volume: [{ at: 50, value: 0.8, ease: 'linear' }] },
    };
    const right = { ...left, id: 'clip_right', start: 40, in: 0, keys: {} };
    const transitions = {
      trn_edge: { id: 'trn_edge', left: left.id, right: right.id, frames: 5, kind: 'wipe' as const },
    };
    const html = (frame: number) => render(frame, [left, right], { transitions });
    expect(html(9)).not.toContain('offset=0');
    expect(html(10)).toMatch(/(display:none|opacity:0).*offset=0/);
    expect(html(40)).toMatch(/gain=0.8 .*gain=0 /);
    for (const frame of [41, 42, 43]) {
      const gains = Array.from(html(frame).matchAll(/gain=([\d.]+)/g), (match) => Number(match[1]));
      expect(gains).toHaveLength(2);
      const leftGain = Number(gains[0]) / 0.8;
      const rightGain = Number(gains[1]);
      expect(leftGain ** 2 + rightGain ** 2).toBeCloseTo(1, 10);
      expect(rightGain).toBeCloseTo(Math.sin(((frame - 40) * Math.PI) / 8), 10);
    }
    expect(html(44)).toMatch(/gain=0 .*gain=1 /);
    expect(html(45)).not.toContain('offset=10');
  },
);
