// @vitest-environment jsdom
import { createProject, type Project, simulate } from '@motion-studio/core';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { TimelineComposition } from './TimelineComposition';

const { state, audio } = vi.hoisted(() => ({
  state: { frame: 0 },
  audio: vi.fn(),
}));
vi.mock('remotion', () => ({
  useCurrentFrame: () => state.frame,
  AbsoluteFill: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Sequence: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Audio: (props: unknown) => {
    audio(props);
    return null;
  },
  Img: () => null,
  OffthreadVideo: () => null,
}));
afterEach(() => {
  cleanup();
  audio.mockClear();
});

function withAudio(muted: boolean): Project {
  const base = createProject({ name: 'Audio', preset: '16:9' });
  const track = { op: 'track.add', id: 'trk_a', kind: 'audio', name: 'Audio' } as const;
  const result = simulate(base, [
    track,
    {
      op: 'asset.register',
      asset: {
        id: 'ast_a',
        name: 'tone.wav',
        sha256: 'a'.repeat(64),
        mime: 'audio/wav',
        kind: 'audio',
        length: 300,
      },
    },
    {
      op: 'clip.add',
      clip: {
        id: 'clip_a',
        kind: 'audio',
        trackId: 'trk_a',
        assetId: 'ast_a',
        start: 0,
        in: 30,
        length: 120,
        values: {},
        keys: {},
      },
    },
    // Source clock: clip.in is 30, so the clip covers source frames 30..149. Fade in 30..60, out 120..149.
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 30, value: 0, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 60, value: 0.8, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 120, value: 0.8, ease: 'linear' } },
    { op: 'key.set', id: 'clip_a', channel: 'volume', key: { at: 149, value: 0, ease: 'linear' } },
    ...(muted ? ([{ op: 'track.update', id: 'trk_a', muted: true }] as const) : []),
  ]);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

function volumeAt(project: Project, frame: number) {
  state.frame = frame;
  audio.mockClear();
  render(<TimelineComposition project={project} assetUrls={{ ast_a: 'http://x.test/a.wav' }} />);
  const props = audio.mock.calls.at(-1)?.[0] as { volume: number; muted: boolean; trimBefore: number };
  cleanup();
  return props;
}

it('applies the volume keys on the source clock inside the fades', () => {
  const project = withAudio(false);
  expect(volumeAt(project, 0).volume).toBeCloseTo(0);
  expect(volumeAt(project, 15).volume).toBeCloseTo(0.4);
  expect(volumeAt(project, 30).volume).toBeCloseTo(0.8);
  expect(volumeAt(project, 60).volume).toBeCloseTo(0.8);
  expect(volumeAt(project, 119).volume).toBeCloseTo(0);
  expect(volumeAt(project, 0).trimBefore).toBe(30);
});

it('passes the muted track flag to the audio element', () => {
  expect(volumeAt(withAudio(true), 20).muted).toBe(true);
  expect(volumeAt(withAudio(false), 20).muted).toBe(false);
});

it('passes interpolated, clamped prop keys to the component at each frame', async () => {
  vi.resetModules();
  const seen = vi.fn();
  vi.doMock('./templates', () => ({
    TEMPLATES: {
      waveform: {
        component: (p: { props: Record<string, unknown> }) => {
          seen(p.props);
          return null;
        },
      },
    },
  }));
  const { TimelineComposition: Composition } = await import('./TimelineComposition');
  const base = createProject({ name: 'Props', preset: '16:9' });
  const track = base.tracks.find((t) => t.kind === 'overlay')?.id ?? '';
  const result = simulate(base, [
    {
      op: 'clip.add',
      clip: {
        id: 'clip_w',
        kind: 'motion',
        trackId: track,
        start: 0,
        in: 0,
        length: 60,
        values: {},
        keys: {},
        component: { type: 'template', id: 'waveform' },
        props: {},
        designDurationInFrames: 60,
      },
    },
    { op: 'key.set', id: 'clip_w', channel: 'prop:amplitude', key: { at: 0, value: 0, ease: 'linear' } },
    { op: 'key.set', id: 'clip_w', channel: 'prop:amplitude', key: { at: 30, value: 1, ease: 'linear' } },
    { op: 'key.set', id: 'clip_w', channel: 'prop:amplitude', key: { at: 59, value: 0, ease: 'linear' } },
  ]);
  if (!result.ok) throw new Error(result.error.message);
  const at = (frame: number) => {
    state.frame = frame;
    seen.mockClear();
    render(<Composition project={result.value.project} assetUrls={{}} />);
    const props = seen.mock.calls.at(-1)?.[0] as { amplitude: number; speed: number };
    cleanup();
    return props;
  };
  expect(at(0).amplitude).toBe(0);
  expect(at(15).amplitude).toBeCloseTo(0.5);
  expect(at(30).amplitude).toBe(1);
  expect(at(59).amplitude).toBe(0);
  expect(at(15).speed).toBe(1);
  vi.doUnmock('./templates');
});
