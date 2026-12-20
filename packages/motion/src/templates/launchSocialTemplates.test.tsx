import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CountdownTimer, countdownState, formatCountdownUnits, parseTargetCountdown } from './CountdownTimer';
import { activeSpotlightIndex, FeatureGrid, parseFeatureItems, resolveGridColumns } from './FeatureGrid';
import { TEMPLATES } from './index';
import { PricingCard, parsePricingTiers } from './PricingCard';
import { equalizerLevels, findEmphasisIndices, QuoteReel } from './QuoteReel';

const TEMPLATE_IDS = ['featureGrid', 'pricingCard', 'countdownTimer', 'quoteReel'] as const;

const SIZES = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '9:16', width: 1080, height: 1920 },
] as const;

function renderTemplate(
  id: (typeof TEMPLATE_IDS)[number],
  frame: number,
  size: { width: number; height: number },
  patch: Record<string, string | number | boolean> = {},
) {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`Missing manifest: ${id}`);
  const entry = TEMPLATES[id];
  if (!entry) throw new Error(`Missing component: ${id}`);
  const Component = entry.component;
  const props = materializeProps(manifest.fields, patch) as Record<string, string | number | boolean>;
  return renderToStaticMarkup(
    <Component
      frame={frame}
      duration={manifest.defaultDurationInFrames}
      fps={30}
      width={size.width}
      height={size.height}
      props={props}
    />,
  );
}

function assertCleanMarkup(html: string, context: string) {
  expect(html.length, context).toBeGreaterThan(0);
  expect(html, `${context}: NaN`).not.toMatch(/\bNaN\b/);
  expect(html, `${context}: undefined`).not.toMatch(/\bundefined\b/);
  expect(html, `${context}: Infinity`).not.toMatch(/\bInfinity\b/);
  expect(html, `${context}: CSS animation`).not.toMatch(/animation:/i);
  expect(html, `${context}: CSS transition`).not.toMatch(/transition:/i);
}

describe('launch & social templates pack', () => {
  it('registers all 4 templates with matching manifests and fields', () => {
    for (const id of TEMPLATE_IDS) {
      const manifest = TEMPLATE_CATALOG[id];
      const def = TEMPLATES[id];
      expect(manifest, `manifest ${id}`).toBeDefined();
      expect(def, `component ${id}`).toBeDefined();
      expect(def?.id).toBe(id);
      expect(def?.fields).toEqual(manifest?.fields);
    }
  });

  it.each(TEMPLATE_IDS)(
    'renders %s deterministically at frame 0, mid-frame, and end-frame in 16:9 and 9:16',
    (id) => {
      const manifest = TEMPLATE_CATALOG[id];
      if (!manifest) throw new Error(id);
      const last = manifest.defaultDurationInFrames - 1;
      const frames = [0, Math.floor(last / 2), last];

      for (const size of SIZES) {
        for (const frame of frames) {
          const first = renderTemplate(id, frame, size);
          const second = renderTemplate(id, frame, size);
          expect(second).toBe(first);
          assertCleanMarkup(first, `${id} ${size.name} f=${frame}`);
        }
      }
    },
  );

  it.each(TEMPLATE_IDS)('renders every manifest example cleanly in 16:9 and 9:16 for %s', (id) => {
    const manifest = TEMPLATE_CATALOG[id];
    if (!manifest) throw new Error(id);
    for (const example of manifest.examples ?? []) {
      const last = (example.durationInFrames ?? manifest.defaultDurationInFrames) - 1;
      for (const size of SIZES) {
        for (const frame of [0, Math.floor(last / 2), last]) {
          const html = renderTemplate(
            id,
            frame,
            size,
            example.props as Record<string, string | number | boolean>,
          );
          assertCleanMarkup(html, `${id}/${example.title} ${size.name} f=${frame}`);
        }
      }
    }
  });

  describe('featureGrid', () => {
    it('parses pipe-separated feature items and caps at 6 cards', () => {
      const items = parseFeatureItems(
        'star :: Fast :: Very fast | check :: Safe :: Type safe | bell :: Loud :: Clear alerts',
      );
      expect(items).toEqual([
        { icon: 'star', title: 'Fast', description: 'Very fast' },
        { icon: 'check', title: 'Safe', description: 'Type safe' },
        { icon: 'bell', title: 'Loud', description: 'Clear alerts' },
      ]);
      const capped = parseFeatureItems(
        Array.from({ length: 8 }, (_, i) => `star :: Item ${i} :: Desc ${i}`).join(' | '),
      );
      expect(capped).toHaveLength(6);
    });

    it('adapts column layout between landscape and portrait 9:16', () => {
      expect(resolveGridColumns(4, 'auto', false)).toBe(2);
      expect(resolveGridColumns(3, 'auto', false)).toBe(3);
      expect(resolveGridColumns(6, 'auto', false)).toBe(3);
      expect(resolveGridColumns(4, '3', false)).toBe(3);
      expect(resolveGridColumns(3, 'auto', true)).toBe(1);
      expect(resolveGridColumns(4, 'auto', true)).toBe(2);

      const portrait = renderTemplate('featureGrid', 60, { width: 1080, height: 1920 });
      expect(portrait).toContain('data-layout="portrait"');
      expect(portrait).toContain('data-columns="2"');

      const portraitThree = renderTemplate(
        'featureGrid',
        60,
        { width: 1080, height: 1920 },
        { items: 'star :: One :: A | check :: Two :: B | bell :: Three :: C' },
      );
      expect(portraitThree).toContain('data-columns="1"');
    });

    it('cycles spotlight highlight cleanly across cards by frame', () => {
      expect(activeSpotlightIndex(0, 4, true, 30, 30)).toBe(-1);
      expect(activeSpotlightIndex(30, 4, true, 30, 30)).toBe(0);
      expect(activeSpotlightIndex(60, 4, true, 30, 30)).toBe(1);
      expect(activeSpotlightIndex(120, 4, true, 30, 30)).toBe(3);
      expect(activeSpotlightIndex(150, 4, true, 30, 30)).toBe(0);
      expect(activeSpotlightIndex(60, 4, false, 30, 30)).toBe(-1);

      const htmlA = renderTemplate('featureGrid', 50, SIZES[0], {
        spotlight: true,
        spotlightInterval: 20,
      });
      const htmlB = renderTemplate('featureGrid', 70, SIZES[0], {
        spotlight: true,
        spotlightInterval: 20,
      });
      expect(htmlA).not.toBe(htmlB);
      expect(htmlA).toContain('data-active="true"');
      expect(htmlB).toContain('data-active="true"');
    });

    it('handles fallback defaults when rendered with empty props', () => {
      const html = renderToStaticMarkup(
        <FeatureGrid frame={30} duration={150} fps={30} width={1920} height={1080} props={{}} />,
      );
      assertCleanMarkup(html, 'featureGrid empty props');
    });
  });

  describe('pricingCard', () => {
    it('parses up to 3 pipe-separated tiers with comma-separated features', () => {
      const tiers = parsePricingTiers(
        'Basic :: $9 :: /mo :: :: Feature A, Feature B | Pro :: $29 :: /mo :: Best :: X, Y, Z | Team :: $99 :: /mo :: :: All features | Extra :: $199 :: /mo :: :: Ignored',
      );
      expect(tiers).toHaveLength(3);
      expect(tiers[1]).toEqual({
        name: 'Pro',
        price: '$29',
        period: '/mo',
        badge: 'Best',
        features: ['X', 'Y', 'Z'],
      });
    });

    it('highlights the recommended tier and reveals checkmarks across frames', () => {
      const early = renderTemplate('pricingCard', 0, SIZES[0]);
      const late = renderTemplate('pricingCard', 100, SIZES[0]);
      expect(late).toContain('data-highlighted="true"');
      expect(late).toContain('Recommended');
      expect(late).toContain('data-testid="pricing-feature"');
      expect(early).not.toBe(late);

      const noHighlight = renderTemplate('pricingCard', 80, SIZES[0], { highlightIndex: -1 });
      expect(noHighlight).not.toContain('data-highlighted="true"');
    });

    it('handles fallback defaults when rendered with empty props', () => {
      const html = renderToStaticMarkup(
        <PricingCard frame={45} duration={150} fps={30} width={1080} height={1920} props={{}} />,
      );
      assertCleanMarkup(html, 'pricingCard empty props');
    });
  });

  describe('countdownTimer', () => {
    it('parses DD:HH:MM:SS target strings safely without system clocks', () => {
      expect(parseTargetCountdown('01:02:03:04')).toBe(86400 + 7200 + 180 + 4);
      expect(parseTargetCountdown('00:00:01:30')).toBe(90);
      expect(parseTargetCountdown('05:10')).toBe(310);
      expect(parseTargetCountdown('invalid:xx:yy:zz')).toBe(0);
    });

    it('counts down frame-accurately at 30fps and clamps cleanly at zero', () => {
      const f0 = countdownState(0, 30, { mode: 'seconds', fromSeconds: 10, targetCountdown: '00:00:00:10' });
      const f29 = countdownState(29, 30, {
        mode: 'seconds',
        fromSeconds: 10,
        targetCountdown: '00:00:00:10',
      });
      const f30 = countdownState(30, 30, {
        mode: 'seconds',
        fromSeconds: 10,
        targetCountdown: '00:00:00:10',
      });
      const f60 = countdownState(60, 30, {
        mode: 'seconds',
        fromSeconds: 10,
        targetCountdown: '00:00:00:10',
      });
      const f360 = countdownState(360, 30, {
        mode: 'seconds',
        fromSeconds: 10,
        targetCountdown: '00:00:00:10',
      });

      expect(f0.remainingSeconds).toBe(10);
      expect(f0.displayText).toBe('10');
      expect(f29.remainingSeconds).toBe(10);
      expect(f30.remainingSeconds).toBe(9);
      expect(f30.prevSeconds).toBe(10);
      expect(f30.displayText).toBe('09');
      expect(f60.remainingSeconds).toBe(8);
      expect(f360.remainingSeconds).toBe(0);
      expect(f360.isComplete).toBe(true);
      expect(f360.ringProgress).toBe(1);
    });

    it('formats DD:HH:MM:SS target countdown units and ticks by frame', () => {
      const units = formatCountdownUnits(3 * 86400 + 14 * 3600 + 25 * 60 + 9, 'target');
      expect(units).toEqual([
        { value: '03', label: 'DAYS' },
        { value: '14', label: 'HRS' },
        { value: '25', label: 'MIN' },
        { value: '09', label: 'SEC' },
      ]);
      const at0 = renderTemplate('countdownTimer', 0, SIZES[0], {
        mode: 'target',
        targetCountdown: '03:14:25:09',
      });
      const at30 = renderTemplate('countdownTimer', 30, SIZES[0], {
        mode: 'target',
        targetCountdown: '03:14:25:09',
      });
      expect(at0).toContain('data-display="03:14:25:09"');
      expect(at30).toContain('data-display="03:14:25:08"');
    });

    it('renders all 3 styles cleanly in both 16:9 and 9:16', () => {
      for (const style of ['flipCard', 'radialRing', 'minimalBold'] as const) {
        for (const size of SIZES) {
          const f0 = renderTemplate('countdownTimer', 0, size, { style, fromSeconds: 5 });
          const f32 = renderTemplate('countdownTimer', 32, size, { style, fromSeconds: 5 });
          const f150 = renderTemplate('countdownTimer', 150, size, { style, fromSeconds: 5 });
          assertCleanMarkup(f0, `${style} ${size.name} f=0`);
          assertCleanMarkup(f32, `${style} ${size.name} f=32`);
          assertCleanMarkup(f150, `${style} ${size.name} f=150`);
          expect(f0).toContain(`data-style="${style}"`);
          expect(f0).toContain('data-remaining="5"');
          expect(f32).toContain('data-remaining="4"');
          expect(f150).toContain('data-remaining="0"');
          expect(f150).toContain('WE ARE LIVE');
        }
      }
    });

    it('handles fallback defaults when rendered with empty props', () => {
      const html = renderToStaticMarkup(
        <CountdownTimer frame={34} duration={150} fps={30} width={1920} height={1080} props={{}} />,
      );
      assertCleanMarkup(html, 'countdownTimer empty props');
    });
  });

  describe('quoteReel', () => {
    it('matches contiguous emphasized phrase words case-insensitively', () => {
      const words = ['Great', 'design', 'serves', 'every', 'single', 'frame.'];
      const indices = findEmphasisIndices(words, 'EVERY SINGLE FRAME');
      expect([...indices]).toEqual([3, 4, 5]);
      expect(findEmphasisIndices(words, '').size).toBe(0);
    });

    it('computes deterministic equalizer levels bounded between 0.18 and 1', () => {
      const a = equalizerLevels(42, 12);
      const b = equalizerLevels(42, 12);
      const c = equalizerLevels(60, 12);
      expect(a).toEqual(b);
      expect(a).not.toEqual(c);
      expect(a).toHaveLength(12);
      for (const lv of a) {
        expect(lv).toBeGreaterThanOrEqual(0.18);
        expect(lv).toBeLessThanOrEqual(1);
      }
    });

    it('reveals words progressively and renders emphasized phrase, accent bar, and equalizer', () => {
      const f0 = renderTemplate('quoteReel', 0, SIZES[1]);
      const f120 = renderTemplate('quoteReel', 120, SIZES[1]);
      expect(f0).toContain('data-testid="quote-accent-bar"');
      expect(f0).toContain('data-testid="quote-equalizer"');
      expect(f0).toContain('data-emphasized="true"');
      expect(f120).toContain('Alex Rivera');
      expect(f0).not.toBe(f120);

      const noEq = renderTemplate('quoteReel', 60, SIZES[0], { showEqualizer: false });
      expect(noEq).not.toContain('data-testid="quote-equalizer"');

      const fadeUp = renderTemplate('quoteReel', 60, SIZES[0], { revealMode: 'fadeUp' });
      assertCleanMarkup(fadeUp, 'quoteReel fadeUp');
    });

    it('handles fallback defaults when rendered with empty props', () => {
      const html = renderToStaticMarkup(
        <QuoteReel frame={60} duration={150} fps={30} width={1080} height={1920} props={{}} />,
      );
      assertCleanMarkup(html, 'quoteReel empty props');
    });
  });
});
