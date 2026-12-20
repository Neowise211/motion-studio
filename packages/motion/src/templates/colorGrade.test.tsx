// @vitest-environment jsdom
import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ColorGrade } from './ColorGrade';
import {
  COLOR_GRADE_LOOKS,
  COLOR_GRADE_PRESETS,
  computeColorGrade,
  computeFadeEnvelope,
  computeLetterboxProgress,
  computeLetterboxTargetHeight,
  LETTERBOX_RATIOS,
  resolveLetterbox,
  resolveLook,
} from './colorGradeMath';
import { TEMPLATES } from './index';

const desktop = { duration: 120, fps: 30, width: 1280, height: 720 };
const portrait = { duration: 120, fps: 30, width: 1080, height: 1920 };

const propsOf = (patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG.colorGrade?.fields ?? {}, patch);

function assertNoNaN(state: ReturnType<typeof computeColorGrade>) {
  for (const [key, value] of Object.entries(state)) {
    if (typeof value === 'number') {
      expect(Number.isFinite(value), `${key} must be finite, got ${value}`).toBe(true);
    }
    if (typeof value === 'string') {
      expect(value, `${key} must not contain NaN`).not.toContain('NaN');
      expect(value, `${key} must not contain Infinity`).not.toContain('Infinity');
    }
  }
}

describe('colorGrade manifest registration', () => {
  it('is registered in both core TEMPLATE_CATALOG and motion TEMPLATES', () => {
    const manifest = TEMPLATE_CATALOG.colorGrade;
    if (!manifest) throw new Error('Expected colorGrade manifest');
    expect(TEMPLATES.colorGrade?.component).toBe(ColorGrade);
    const parsed = schemaFor(manifest.fields).safeParse(propsOf());
    expect(parsed.success).toBe(true);
  });
});

describe('colorGradeMath', () => {
  it('supports all eight curated looks with valid finite output at intensity 1', () => {
    expect(COLOR_GRADE_LOOKS).toEqual([
      'neutral',
      'tealOrange',
      'editorialWarm',
      'noirContrast',
      'pastelCream',
      'cyberNeon',
      'mutedFilm',
      'vintageFade',
    ]);

    const filters = new Set<string>();
    for (const look of COLOR_GRADE_LOOKS) {
      const state = computeColorGrade({ ...desktop, frame: 60, look, intensity: 1 });
      assertNoNaN(state);
      expect(state.look).toBe(look);
      expect(state.strength).toBe(1);
      expect(state.brightness).toBe(COLOR_GRADE_PRESETS[look].brightness);
      expect(state.contrast).toBe(COLOR_GRADE_PRESETS[look].contrast);
      expect(state.saturate).toBe(COLOR_GRADE_PRESETS[look].saturate);
      expect(state.sepia).toBe(COLOR_GRADE_PRESETS[look].sepia);
      expect(state.hueRotate).toBe(COLOR_GRADE_PRESETS[look].hueRotate);
      filters.add(state.backdropFilter);
    }
    // Every look produces a distinct CSS filter string.
    expect(filters.size).toBe(COLOR_GRADE_LOOKS.length);
  });

  it('produces exact identity at intensity = 0 regardless of look or manual sliders', () => {
    for (const look of COLOR_GRADE_LOOKS) {
      const state = computeColorGrade({
        ...desktop,
        frame: 60,
        look,
        intensity: 0,
        exposure: 0.45,
        contrast: 1.75,
        saturation: 1.9,
        warmth: 0.9,
        vignette: 0.95,
      });
      assertNoNaN(state);
      expect(state.strength).toBe(0);
      expect(state.brightness).toBe(1);
      expect(state.contrast).toBe(1);
      expect(state.saturate).toBe(1);
      expect(state.sepia).toBe(0);
      expect(state.hueRotate).toBe(0);
      expect(state.backdropFilter).toBe('brightness(1) contrast(1) saturate(1) sepia(0) hue-rotate(0deg)');
      expect(state.overlayOpacity).toBe(0);
      expect(state.warmthOpacity).toBe(0);
      expect(state.vignetteOpacity).toBe(0);
    }
  });

  it('blends smoothly between identity (0), half (0.5), and full (1)', () => {
    const half = computeColorGrade({ ...desktop, frame: 60, look: 'noirContrast', intensity: 0.5 });
    const full = computeColorGrade({ ...desktop, frame: 60, look: 'noirContrast', intensity: 1 });
    assertNoNaN(half);
    assertNoNaN(full);
    expect(half.contrast).toBeCloseTo((1 + full.contrast) / 2, 2);
    expect(half.saturate).toBeCloseTo((1 + full.saturate) / 2, 2);
    expect(half.overlayOpacity).toBeCloseTo(full.overlayOpacity / 2, 2);
    expect(half.vignetteOpacity).toBeCloseTo(full.vignetteOpacity / 2, 2);
  });

  it('applies warm amber and cool slate tint gradients for warmth', () => {
    const warm = computeColorGrade({ ...desktop, frame: 60, look: 'neutral', intensity: 1, warmth: 0.8 });
    const cool = computeColorGrade({ ...desktop, frame: 60, look: 'neutral', intensity: 1, warmth: -0.8 });
    assertNoNaN(warm);
    assertNoNaN(cool);
    expect(warm.sepia).toBeGreaterThan(0);
    expect(warm.hueRotate).toBeLessThan(0);
    expect(warm.warmthBackground).toContain('#f5b971');
    expect(warm.warmthOpacity).toBeGreaterThan(0);

    expect(cool.sepia).toBe(0);
    expect(cool.hueRotate).toBeGreaterThan(0);
    expect(cool.warmthBackground).toContain('#7fb8e8');
    expect(cool.warmthOpacity).toBeGreaterThan(0);
  });

  it('clamps extreme, negative, NaN, and Infinity values safely with zero NaN', () => {
    const extreme = computeColorGrade({
      frame: Number.NaN,
      duration: Number.NEGATIVE_INFINITY,
      width: -100,
      height: Number.POSITIVE_INFINITY,
      look: 'unknownLook',
      intensity: 99,
      exposure: -99,
      contrast: 99,
      saturation: -5,
      warmth: 42,
      vignette: 10,
      letterbox: 'invalid',
      letterboxAnimateFrames: Number.NaN,
      fadeInFrames: -10,
      fadeOutFrames: Number.POSITIVE_INFINITY,
    });
    assertNoNaN(extreme);
    expect(extreme.look).toBe('neutral');
    expect(extreme.letterbox).toBe('none');
    expect(extreme.strength).toBeGreaterThanOrEqual(0);
    expect(extreme.strength).toBeLessThanOrEqual(1);
    expect(extreme.brightness).toBeGreaterThanOrEqual(0.2);
    expect(extreme.brightness).toBeLessThanOrEqual(2.5);
    expect(extreme.contrast).toBeGreaterThanOrEqual(0.3);
    expect(extreme.contrast).toBeLessThanOrEqual(2.5);
    expect(extreme.saturate).toBeGreaterThanOrEqual(0);
    expect(extreme.saturate).toBeLessThanOrEqual(3);
    expect(extreme.vignetteOpacity).toBeLessThanOrEqual(1);
    expect(extreme.letterboxBarHeight).toBe(0);
    expect(resolveLook('toString')).toBe('neutral');
    expect(resolveLetterbox('4:3')).toBe('none');
  });

  it('computes accurate letterbox bar heights for 16:9 and 9:16 with safe portrait cap', () => {
    expect(LETTERBOX_RATIOS).toEqual(['none', '1.85', '2.35', '2.39']);
    expect(computeLetterboxTargetHeight(1280, 720, 'none')).toBe(0);
    expect(computeLetterboxTargetHeight(1280, 720, '1.85')).toBeCloseTo((720 - 1280 / 1.85) / 2, 1);
    expect(computeLetterboxTargetHeight(1280, 720, '2.35')).toBeCloseTo((720 - 1280 / 2.35) / 2, 1);
    expect(computeLetterboxTargetHeight(1280, 720, '2.39')).toBeCloseTo((720 - 1280 / 2.39) / 2, 1);

    // 9:16 portrait produces exact matte height within the 42% cap.
    const portrait239 = computeLetterboxTargetHeight(1080, 1920, '2.39');
    expect(portrait239).toBeCloseTo((1920 - 1080 / 2.39) / 2, 1);
    expect(portrait239).toBeLessThanOrEqual(1920 * 0.42);

    // Extreme vertical aspect ratio hits the 42% safety cap rather than covering the entire frame.
    expect(computeLetterboxTargetHeight(1000, 10000, '2.39')).toBe(4200);
  });

  it('animates letterbox progress smoothly in and out and snaps when animateFrames is 0', () => {
    expect(computeLetterboxProgress(0, 120, '2.39', 18)).toBe(0);
    expect(computeLetterboxProgress(9, 120, '2.39', 18)).toBeGreaterThan(0.5);
    expect(computeLetterboxProgress(9, 120, '2.39', 18)).toBeLessThan(1);
    expect(computeLetterboxProgress(60, 120, '2.39', 18)).toBe(1);
    expect(computeLetterboxProgress(110, 120, '2.39', 18)).toBeGreaterThan(0.5);
    expect(computeLetterboxProgress(110, 120, '2.39', 18)).toBeLessThan(1);
    expect(computeLetterboxProgress(119, 120, '2.39', 18)).toBe(0);

    expect(computeLetterboxProgress(0, 120, '2.39', 0)).toBe(1);
    expect(computeLetterboxProgress(119, 120, '2.39', 0)).toBe(1);
    expect(computeLetterboxProgress(60, 120, 'none', 0)).toBe(0);
  });

  it('computes deterministic fade-in and fade-out envelopes', () => {
    expect(computeFadeEnvelope(0, 120, 0, 0)).toBe(1);
    expect(computeFadeEnvelope(119, 120, 0, 0)).toBe(1);
    expect(computeFadeEnvelope(0, 120, 20, 20)).toBe(0);
    expect(computeFadeEnvelope(10, 120, 20, 20)).toBeCloseTo(0.5, 2);
    expect(computeFadeEnvelope(60, 120, 20, 20)).toBe(1);
    expect(computeFadeEnvelope(109, 120, 20, 20)).toBeCloseTo(0.5, 2);
    expect(computeFadeEnvelope(119, 120, 20, 20)).toBe(0);
    // Overlapping fades on a short clip peak smoothly at the middle.
    expect(computeFadeEnvelope(5, 11, 10, 10)).toBeCloseTo(0.5, 2);
  });
});

describe('ColorGrade component', () => {
  it('renders deterministically in both 16:9 and 9:16 across frame 0, mid-frame, and end-frame', () => {
    const props = propsOf({
      look: 'tealOrange',
      intensity: 0.85,
      warmth: 0.25,
      vignette: 0.35,
      letterbox: '2.39',
      letterboxAnimateFrames: 20,
      fadeInFrames: 15,
      fadeOutFrames: 15,
    });

    for (const dims of [desktop, portrait]) {
      for (const frame of [0, 60, 119]) {
        const first = renderToStaticMarkup(<ColorGrade {...dims} frame={frame} props={props} />);
        const second = renderToStaticMarkup(<ColorGrade {...dims} frame={frame} props={props} />);
        expect(first).toBe(second);
        expect(first).toContain('data-template="colorGrade"');
        expect(first).toContain('pointer-events:none');
        expect(first).not.toContain('NaN');
      }
    }
  });

  it('animates fade-in, color wash, warmth tint, vignette, and letterbox bars over time', () => {
    const props = propsOf({
      look: 'cyberNeon',
      intensity: 0.9,
      warmth: -0.5,
      vignette: 0.4,
      letterbox: '2.39',
      letterboxAnimateFrames: 20,
      fadeInFrames: 10,
      fadeOutFrames: 10,
    });

    const start = render(<ColorGrade {...desktop} frame={0} props={props} />);
    expect(start.container.querySelector('[data-testid="color-grade-wash"]')).toBeNull();
    expect(start.container.querySelector('[data-testid="color-grade-warmth"]')).toBeNull();
    expect(start.container.querySelector('[data-testid="color-grade-vignette"]')).toBeNull();
    expect(start.container.querySelector('[data-testid="color-grade-letterbox-top"]')).toBeNull();
    expect(start.container.querySelector('[data-testid="color-grade-letterbox-bottom"]')).toBeNull();
    start.unmount();

    const mid = render(<ColorGrade {...desktop} frame={60} props={props} />);
    const root = mid.container.querySelector('[data-template="colorGrade"]') as HTMLElement;
    expect(root.style.pointerEvents).toBe('none');
    expect(root.getAttribute('data-look')).toBe('cyberNeon');
    expect(root.getAttribute('data-letterbox')).toBe('2.39');
    expect(within(mid.container).getByTestId('color-grade-wash').style.opacity).not.toBe('0');
    expect(within(mid.container).getByTestId('color-grade-warmth').style.opacity).not.toBe('0');
    expect(within(mid.container).getByTestId('color-grade-vignette').style.opacity).not.toBe('0');

    const topBar = within(mid.container).getByTestId('color-grade-letterbox-top');
    const bottomBar = within(mid.container).getByTestId('color-grade-letterbox-bottom');
    const expectedHeight = `${computeLetterboxTargetHeight(1280, 720, '2.39')}px`;
    expect(topBar.style.height).toBe(expectedHeight);
    expect(bottomBar.style.height).toBe(expectedHeight);
    expect(topBar.style.pointerEvents).toBe('none');
    expect(bottomBar.style.pointerEvents).toBe('none');
    mid.unmount();

    const end = render(<ColorGrade {...desktop} frame={119} props={props} />);
    expect(end.container.querySelector('[data-testid="color-grade-wash"]')).toBeNull();
    expect(end.container.querySelector('[data-testid="color-grade-letterbox-top"]')).toBeNull();
    end.unmount();
  });

  it('scales letterbox bars accurately in 9:16 portrait compositions', () => {
    const props = propsOf({ look: 'editorialWarm', letterbox: '2.35', letterboxAnimateFrames: 0 });
    const view = render(<ColorGrade {...portrait} frame={0} props={props} />);
    const topBar = within(view.container).getByTestId('color-grade-letterbox-top');
    const expected = computeLetterboxTargetHeight(1080, 1920, '2.35');
    expect(topBar.style.height).toBe(`${expected}px`);
    view.unmount();
  });
});
