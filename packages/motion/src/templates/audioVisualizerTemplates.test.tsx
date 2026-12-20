import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('remotion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('remotion')>()),
  AbsoluteFill: ({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) => (
    <div data-abs-fill="" style={style}>
      {children}
    </div>
  ),
  Img: ({ src, style }: { src: string; style?: React.CSSProperties }) => (
    <img alt="" src={src} style={style} />
  ),
}));

import { beatPulse, formatTimecode, harmonicBandEnergy, parseLyricLines, peakHoldLevel } from './audioMath';
import { CircularAudioRing } from './CircularAudioRing';
import { TEMPLATES } from './index';
import { LyricScroll } from './LyricScroll';
import { PodcastPlayer } from './PodcastPlayer';
import { SpectrumBars } from './SpectrumBars';

const RESOLUTIONS = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '9:16', width: 1080, height: 1920 },
] as const;

const AUDIO_TEMPLATES = [
  { id: 'spectrumBars', Component: SpectrumBars },
  { id: 'circularAudioRing', Component: CircularAudioRing },
  { id: 'lyricScroll', Component: LyricScroll },
  { id: 'podcastPlayer', Component: PodcastPlayer },
] as const;

const defaults = (id: string, patch: Record<string, string | number | boolean> = {}) => {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`Missing manifest ${id}`);
  return materializeProps(manifest.fields, patch);
};

function assertCleanMarkup(html: string, label: string) {
  expect(html.length, `${label} empty`).toBeGreaterThan(20);
  expect(html, `${label} has NaN`).not.toMatch(/\bNaN\b/);
  expect(html, `${label} has undefined`).not.toContain('undefined');
  expect(html, `${label} has Infinity`).not.toContain('Infinity');
}

describe('audio visualizer catalog registration', () => {
  it('registers all four audio templates with matching ids and manifests', () => {
    for (const { id } of AUDIO_TEMPLATES) {
      expect(TEMPLATE_CATALOG[id]).toBeDefined();
      expect(TEMPLATES[id]).toBeDefined();
      expect(TEMPLATES[id]?.id).toBe(id);
      expect(TEMPLATES[id]?.fields).toEqual(TEMPLATE_CATALOG[id]?.fields);
    }
  });
});

describe('audioMath pure helpers', () => {
  it('produces bounded, deterministic, seed-sensitive harmonic energy', () => {
    for (let f = 0; f < 90; f += 6) {
      const pulse = beatPulse(f, 30, 120);
      expect(pulse).toBeGreaterThanOrEqual(0);
      expect(pulse).toBeLessThanOrEqual(1);
      for (let b = 0; b < 16; b++) {
        const e1 = harmonicBandEnergy(f, 30, b, 16, 120, 0.9, 42);
        const e2 = harmonicBandEnergy(f, 30, b, 16, 120, 0.9, 42);
        const eSeed = harmonicBandEnergy(f, 30, b, 16, 120, 0.9, 99);
        expect(e1).toBe(e2);
        expect(e1).toBeGreaterThanOrEqual(0);
        expect(e1).toBeLessThanOrEqual(1);
        expect(peakHoldLevel(f, 30, b, 16, 120, 0.9, 42)).toBeGreaterThanOrEqual(e1);
        if (b === 3 && f === 12) expect(e1).not.toBe(eSeed);
      }
    }
  });

  it('formats timecodes and parses pipe- or newline-separated lyrics', () => {
    expect(formatTimecode(0)).toBe('00:00');
    expect(formatTimecode(65.9)).toBe('01:05');
    expect(formatTimecode(-4)).toBe('00:00');
    expect(formatTimecode(Number.NaN)).toBe('00:00');
    expect(parseLyricLines('One | Two | | Three')).toEqual(['One', 'Two', 'Three']);
    expect(parseLyricLines('Alpha\nBeta\r\n\nGamma')).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});

describe('audio visualizer templates rendering & progression', () => {
  for (const { id, Component } of AUDIO_TEMPLATES) {
    const manifest = TEMPLATE_CATALOG[id];
    const duration = manifest?.defaultDurationInFrames ?? 150;
    const frames = [0, Math.floor(duration / 2), duration - 1];

    it(`renders ${id} deterministically at start, mid, and end frames in 16:9 and 9:16`, () => {
      const p = defaults(id);
      for (const res of RESOLUTIONS) {
        for (const frame of frames) {
          const a = renderToStaticMarkup(
            <Component
              frame={frame}
              duration={duration}
              fps={30}
              width={res.width}
              height={res.height}
              props={p}
            />,
          );
          const b = renderToStaticMarkup(
            <Component
              frame={frame}
              duration={duration}
              fps={30}
              width={res.width}
              height={res.height}
              props={p}
            />,
          );
          expect(a).toBe(b);
          assertCleanMarkup(a, `${id} ${res.name} f=${frame}`);
        }
      }
    });
  }

  it('renders every spectrumBars style with the expected bar count and peak indicators', () => {
    for (const style of ['mirrored', 'bottom', 'roundedPills', 'peakCaps'] as const) {
      const html = renderToStaticMarkup(
        <SpectrumBars
          frame={24}
          duration={150}
          fps={30}
          width={1920}
          height={1080}
          props={defaults('spectrumBars', { style, barCount: 20, showPeaks: true })}
        />,
      );
      assertCleanMarkup(html, `spectrumBars ${style}`);
      expect(html).toContain(`data-style="${style}"`);
      expect(html.match(/data-testid="spectrum-bar"/g)).toHaveLength(20);
      const expectedPeaks = style === 'mirrored' || style === 'roundedPills' ? 40 : 20;
      expect(html.match(/data-testid="spectrum-peak"/g)).toHaveLength(expectedPeaks);
    }

    const f0 = renderToStaticMarkup(
      <SpectrumBars
        frame={0}
        duration={150}
        fps={30}
        width={1920}
        height={1080}
        props={defaults('spectrumBars')}
      />,
    );
    const f15 = renderToStaticMarkup(
      <SpectrumBars
        frame={15}
        duration={150}
        fps={30}
        width={1920}
        height={1080}
        props={defaults('spectrumBars')}
      />,
    );
    expect(f0).not.toBe(f15);
  });

  it('animates circularAudioRing bars radially and swaps cover image cleanly', () => {
    const p = defaults('circularAudioRing', { barCount: 48, centerText: 'PULSE' });
    const f0 = renderToStaticMarkup(
      <CircularAudioRing frame={0} duration={150} fps={30} width={1920} height={1080} props={p} />,
    );
    const f30 = renderToStaticMarkup(
      <CircularAudioRing frame={30} duration={150} fps={30} width={1920} height={1080} props={p} />,
    );
    expect(f0.match(/data-testid="ring-bar"/g)).toHaveLength(48);
    expect(f0).toContain('PULSE');
    expect(f0).not.toBe(f30);

    const withImg = renderToStaticMarkup(
      <CircularAudioRing
        frame={30}
        duration={150}
        fps={30}
        width={1080}
        height={1920}
        props={defaults('circularAudioRing', { imageAssetId: 'ast_disc' })}
        assetUrls={{ ast_disc: 'blob:disc' }}
      />,
    );
    assertCleanMarkup(withImg, 'circularAudioRing image');
    expect(withImg).toContain('blob:disc');
  });

  it('scrolls lyricScroll vertically and moves active line from first to last across duration', () => {
    const p = defaults('lyricScroll', { lines: 'Line One\nLine Two\nLine Three\nLine Four' });
    const extractTranslate = (html: string) => {
      const m = html.match(/translateY\(([-\d.]+)px\)/);
      return m ? Number.parseFloat(m[1] as string) : Number.NaN;
    };
    const start = renderToStaticMarkup(
      <LyricScroll frame={0} duration={120} fps={30} width={1920} height={1080} props={p} />,
    );
    const mid = renderToStaticMarkup(
      <LyricScroll frame={60} duration={120} fps={30} width={1920} height={1080} props={p} />,
    );
    const end = renderToStaticMarkup(
      <LyricScroll frame={119} duration={120} fps={30} width={1920} height={1080} props={p} />,
    );
    expect(start.match(/data-testid="lyric-line"/g)).toHaveLength(4);
    expect(extractTranslate(mid)).toBeLessThan(extractTranslate(start));
    expect(extractTranslate(end)).toBeLessThan(extractTranslate(mid));
    expect(start).toMatch(/data-active="true"[^>]*>.*?Line One/);
    expect(end).toMatch(/data-active="true"[^>]*>.*?Line Four/);
  });

  it('advances podcastPlayer scrubber from 0% to 100%, derives timecode, and animates mini EQ', () => {
    const p = defaults('podcastPlayer', { barCount: 16, startSeconds: 10, imageAssetId: 'ast_cov' });
    const renderAt = (frame: number, assetUrls?: Record<string, string>) =>
      renderToStaticMarkup(
        <PodcastPlayer
          frame={frame}
          duration={181}
          fps={30}
          width={1920}
          height={1080}
          props={p}
          assetUrls={assetUrls}
        />,
      );

    const start = renderAt(0);
    const mid = renderAt(90);
    const end = renderAt(180);

    expect(start).toContain('data-progress="0.00"');
    expect(mid).toContain('data-progress="50.00"');
    expect(end).toContain('data-progress="100.00"');
    expect(start).toContain('>00:10<');
    expect(start).toContain('>-00:06<');
    expect(mid).toContain('>00:13<');
    expect(mid).toContain('>-00:03<');
    expect(end).toContain('>00:16<');
    expect(end).toContain('>-00:00<');
    expect(start.match(/data-testid="podcast-eq-bar"/g)).toHaveLength(16);
    expect(start).not.toBe(mid);

    // Monogram fallback when image URL is absent, Img rendered when resolved.
    expect(start).toContain('>SF<');
    const withImg = renderAt(45, { ast_cov: 'blob:cover' });
    expect(withImg).toContain('blob:cover');
    expect(withImg).not.toContain('>SF<');
  });
});
