// @vitest-environment jsdom
import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { render, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CalloutPin } from './CalloutPin';
import { TEMPLATES } from './index';
import { formatMetricValue, MetricTicker } from './MetricTicker';
import { RibbonBanner } from './RibbonBanner';
import { computeSplitPosition, SplitCompare } from './SplitCompare';

vi.mock('remotion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('remotion')>();
  return {
    ...actual,
    // biome-ignore lint/a11y/useAltText: test stand-in
    Img: (props: ImgHTMLAttributes<HTMLImageElement>) => <img {...props} data-remotion-img="" />,
  };
});

const IDS = ['metricTicker', 'calloutPin', 'splitCompare', 'ribbonBanner'] as const;
const FORMATS = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '9:16', width: 1080, height: 1920 },
] as const;

function assertCleanMarkup(container: HTMLElement) {
  const html = container.innerHTML;
  expect(html.length).toBeGreaterThan(0);
  expect(html).not.toMatch(/\bNaN\b/);
  expect(html).not.toMatch(/\bundefined\b/);
  expect(html).not.toMatch(/\bInfinity\b/);
}

describe('agency promo templates contract', () => {
  it('registers all four manifests and components with valid defaults and examples', () => {
    for (const id of IDS) {
      const manifest = TEMPLATE_CATALOG[id];
      const def = TEMPLATES[id];
      expect(manifest, `missing manifest for ${id}`).toBeDefined();
      expect(def, `missing template component for ${id}`).toBeDefined();
      if (!manifest || !def) continue;
      expect(def.id).toBe(id);
      const defaults = materializeProps(manifest.fields);
      expect(schemaFor(manifest.fields).safeParse(defaults).success).toBe(true);
      expect(manifest.examples?.length ?? 0).toBeGreaterThanOrEqual(1);
      for (const example of manifest.examples ?? []) {
        const merged = materializeProps(manifest.fields, example.props);
        expect(schemaFor(manifest.fields).safeParse(merged).success, `${id}: ${example.title}`).toBe(true);
      }
    }
  });

  for (const id of IDS) {
    for (const fmt of FORMATS) {
      it(`renders ${id} deterministically at frame 0, mid, and end in ${fmt.name}`, () => {
        const def = TEMPLATES[id];
        if (!def) throw new Error(`Missing template ${id}`);
        const duration = def.defaultDurationInFrames;
        const defaults = materializeProps(def.fields);
        const frames = [0, Math.floor(duration / 2), duration - 1];
        for (const frame of frames) {
          const first = render(
            <def.component
              frame={frame}
              duration={duration}
              fps={30}
              width={fmt.width}
              height={fmt.height}
              props={defaults}
            />,
          );
          assertCleanMarkup(first.container);
          const second = render(
            <def.component
              frame={frame}
              duration={duration}
              fps={30}
              width={fmt.width}
              height={fmt.height}
              props={defaults}
            />,
          );
          expect(second.container.innerHTML).toBe(first.container.innerHTML);
          first.unmount();
          second.unmount();
        }
      });
    }
  }
});

describe('metricTicker', () => {
  it('formats values with decimals and grouping cleanly', () => {
    expect(formatMetricValue(12480, 0, true)).toBe('12,480');
    expect(formatMetricValue(12480, 0, false)).toBe('12480');
    expect(formatMetricValue(99.5, 2, true)).toBe('99.50');
    expect(formatMetricValue(-42.1, 1, true)).toBe('-42.1');
    expect(formatMetricValue(-0.001, 1, true)).toBe('0.0');
  });

  it('rolls odometer digit drums cleanly from fromValue to toValue', () => {
    const props = {
      fromValue: 0,
      toValue: 12480,
      prefix: '$',
      suffix: 'M',
      label: 'ARR',
      deltaBadge: '+240% YoY',
      startFrame: 0,
      rollFrames: 40,
    };
    const renderAt = (frame: number) =>
      render(<MetricTicker frame={frame} duration={90} fps={30} width={1920} height={1080} props={props} />);

    const start = renderAt(0);
    const mid = renderAt(15);
    const end = renderAt(60);

    const startNode = within(start.container).getByTestId('metric-ticker');
    const midNode = within(mid.container).getByTestId('metric-ticker');
    const endNode = within(end.container).getByTestId('metric-ticker');

    expect(startNode.getAttribute('data-value')).toBe('$0M');
    expect(endNode.getAttribute('data-value')).toBe('$12,480M');
    expect(midNode.getAttribute('data-value')).not.toBe('$0M');
    expect(midNode.getAttribute('data-value')).not.toBe('$12,480M');

    const drumTransform = (root: HTMLElement) =>
      (
        within(root)
          .getByTestId('metric-ticker')
          .querySelector('[data-drum-slot="d_0"] > span') as HTMLElement
      ).style.transform;
    expect(drumTransform(start.container)).toBe('translateY(0em)');
    expect(drumTransform(mid.container)).not.toBe(drumTransform(start.container));
    expect(drumTransform(end.container)).toBe('translateY(0em)');

    const tenTransform = (root: HTMLElement) =>
      (
        within(root)
          .getByTestId('metric-ticker')
          .querySelector('[data-drum-slot="d_1"] > span') as HTMLElement
      ).style.transform;
    expect(tenTransform(end.container)).toBe(`translateY(${-8 * 1.12}em)`);
  });

  it('supports frameless mode and hides empty delta badge', () => {
    const view = render(
      <MetricTicker
        frame={30}
        duration={90}
        fps={30}
        width={1080}
        height={1920}
        props={{ showCard: false, deltaBadge: '', label: '', decimals: 2, fromValue: 0, toValue: 12.5 }}
      />,
    );
    assertCleanMarkup(view.container);
    expect(view.container.querySelector('[data-testid="metric-delta-badge"]')).toBeNull();
  });
});

describe('calloutPin', () => {
  it('draws the elbow SVG leader line smoothly and pulses concentric rings', () => {
    const props = {
      anchorX: -120,
      anchorY: 60,
      cardOffsetX: 240,
      cardOffsetY: -120,
      title: 'Smart Timeline',
      subtitle: 'Frame-accurate snapping',
      pulseRings: 3,
      startFrame: 0,
      drawFrames: 24,
    };
    const at = (frame: number) =>
      render(<CalloutPin frame={frame} duration={90} fps={30} width={1920} height={1080} props={props} />);

    const f0 = at(0);
    const f12 = at(12);
    const f30 = at(30);

    const dashOffset = (v: ReturnType<typeof at>) =>
      Number.parseFloat(
        within(v.container).getByTestId('callout-leader-line').getAttribute('stroke-dashoffset') ?? 'NaN',
      );

    expect(dashOffset(f0)).toBeGreaterThan(0);
    expect(dashOffset(f12)).toBeGreaterThan(0);
    expect(dashOffset(f12)).toBeLessThan(dashOffset(f0));
    expect(dashOffset(f30)).toBe(0);

    const ringRadius = (v: ReturnType<typeof at>) =>
      within(v.container).getAllByTestId('callout-pulse-ring')[0]?.getAttribute('r');
    expect(within(f0.container).getAllByTestId('callout-pulse-ring')).toHaveLength(3);
    expect(ringRadius(f0)).not.toBe(ringRadius(f12));

    expect(within(f30.container).getByTestId('callout-card').style.opacity).toBe('1');
  });

  it('supports vertical and diagonal elbows and left-side cards in 9:16', () => {
    for (const elbowStyle of ['horizontal', 'vertical', 'diagonal'] as const) {
      const view = render(
        <CalloutPin
          frame={40}
          duration={90}
          fps={30}
          width={1080}
          height={1920}
          props={{ elbowStyle, anchorX: 180, cardOffsetX: -240, cardOffsetY: -100 }}
        />,
      );
      assertCleanMarkup(view.container);
      view.unmount();
    }
  });
});

describe('splitCompare', () => {
  it('computes reveal, oscillate, and static divider positions deterministically', () => {
    expect(computeSplitPosition(0, 'static', 0, 60, 0.35)).toBe(0.35);
    expect(computeSplitPosition(0, 'reveal', 0, 60, 0.5)).toBeCloseTo(0.08, 4);
    expect(computeSplitPosition(30, 'reveal', 0, 60, 0.5)).toBeCloseTo(0.5, 4);
    expect(computeSplitPosition(60, 'reveal', 0, 60, 0.5)).toBeCloseTo(0.92, 4);
    expect(computeSplitPosition(0, 'oscillate', 0, 60, 0.5)).toBeCloseTo(0.16, 4);
    expect(computeSplitPosition(30, 'oscillate', 0, 60, 0.5)).toBeCloseTo(0.84, 4);
    expect(computeSplitPosition(60, 'oscillate', 0, 60, 0.5)).toBeCloseTo(0.16, 4);
  });

  it('sweeps the divider and clips angled panels, resolving image assets when provided', () => {
    const props = {
      beforeImageAssetId: 'ast_before',
      afterImageAssetId: 'ast_after',
      sweepMode: 'reveal',
      startFrame: 0,
      sweepFrames: 60,
      angleDeg: 10,
      beforeLabel: 'BEFORE',
      afterLabel: 'AFTER',
    };
    const withoutAssets = render(
      <SplitCompare frame={30} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    expect(withoutAssets.container.querySelectorAll('img')).toHaveLength(0);

    const early = render(
      <SplitCompare
        frame={0}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={props}
        assetUrls={{ ast_before: 'blob:before', ast_after: 'blob:after' }}
      />,
    );
    const late = render(
      <SplitCompare
        frame={60}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={props}
        assetUrls={{ ast_before: 'blob:before', ast_after: 'blob:after' }}
      />,
    );
    assertCleanMarkup(early.container);
    assertCleanMarkup(late.container);
    expect(early.container.querySelectorAll('img')).toHaveLength(2);

    const earlyClip = within(early.container).getByTestId('split-after-panel').style.clipPath;
    const lateClip = within(late.container).getByTestId('split-after-panel').style.clipPath;
    expect(earlyClip).toContain('polygon');
    expect(earlyClip).not.toBe(lateClip);

    const earlyLeft = within(early.container).getByTestId('split-divider').style.left;
    const lateLeft = within(late.container).getByTestId('split-divider').style.left;
    expect(Number.parseFloat(lateLeft)).toBeGreaterThan(Number.parseFloat(earlyLeft));
  });
});

describe('ribbonBanner', () => {
  it('defaults fontSize to 56 and scrolls smoothly with frame', () => {
    expect(TEMPLATE_CATALOG.ribbonBanner?.fields.fontSize).toMatchObject({ default: 56 });

    const at = (frame: number) =>
      render(
        <RibbonBanner
          frame={frame}
          duration={120}
          fps={30}
          width={1920}
          height={1080}
          props={{ text: 'LAUNCHING NOW', separator: '✦', rotateDeg: -6, speed: 5 }}
        />,
      );

    const f0 = at(0);
    const f10 = at(10);
    const f20 = at(20);
    assertCleanMarkup(f0.container);
    assertCleanMarkup(f10.container);

    const offsetOf = (v: ReturnType<typeof at>) =>
      Number.parseFloat(
        within(v.container).getByTestId('ribbon-strip-primary').getAttribute('data-scroll-offset') ?? 'NaN',
      );
    expect(offsetOf(f0)).not.toBe(offsetOf(f10));
    expect(offsetOf(f10)).not.toBe(offsetOf(f20));
    expect(f0.container.querySelector('[data-testid="ribbon-strip-secondary"]')).toBeNull();
  });

  it('renders dual counter-scrolling crossed ribbons with secondary copy', () => {
    const view = render(
      <RibbonBanner
        frame={18}
        duration={120}
        fps={30}
        width={1080}
        height={1920}
        props={{
          text: 'PRIMARY LINE',
          secondaryText: 'SECONDARY LINE',
          dual: true,
          rotateDeg: -8,
          speed: 4,
          separator: '—',
          entrance: 'slide',
        }}
      />,
    );
    assertCleanMarkup(view.container);
    const primary = within(view.container).getByTestId('ribbon-strip-primary');
    const secondary = within(view.container).getByTestId('ribbon-strip-secondary');
    expect(primary.textContent).toContain('PRIMARY LINE');
    expect(secondary.textContent).toContain('SECONDARY LINE');
    expect(primary.style.transform).toContain('rotate(-8deg)');
    expect(secondary.style.transform).toContain('rotate(8deg)');
  });
});
