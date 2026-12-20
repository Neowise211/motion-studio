// @vitest-environment jsdom
import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { cleanup, render, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { ComparisonTable, classifyCellValue, parseComparisonRows } from './ComparisonTable';
import { TEMPLATES } from './index';
import { MapRoute, quadPoint, quadTangentAngle, routeBezierControl } from './MapRoute';
import { ProcessFlow, parseProcessSteps } from './ProcessFlow';
import { formatStatValue, StatHighlight } from './StatHighlight';

afterEach(cleanup);

const ASPECTS = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '9:16', width: 1080, height: 1920 },
] as const;

const INFOGRAPHIC_IDS = ['comparisonTable', 'processFlow', 'statHighlight', 'mapRoute'] as const;

function propsOf(id: string, patch: Record<string, string | number | boolean> = {}) {
  return materializeProps(TEMPLATE_CATALOG[id]?.fields ?? {}, patch);
}

describe('infographic template registration and determinism', () => {
  it('registers all four infographic templates matching their core manifests', () => {
    for (const id of INFOGRAPHIC_IDS) {
      const manifest = TEMPLATE_CATALOG[id];
      const def = TEMPLATES[id];
      expect(manifest, `manifest for ${id}`).toBeDefined();
      expect(def, `component for ${id}`).toBeDefined();
      expect(manifest?.category).toBe('Infographic');
      expect(def?.id).toBe(id);
      expect(def?.fields).toEqual(manifest?.fields);
    }
  });

  it('renders every template deterministically at start, mid, and end frames in 16:9 and 9:16 with zero NaN or undefined', () => {
    for (const id of INFOGRAPHIC_IDS) {
      const def = TEMPLATES[id];
      if (!def) throw new Error(`Missing template ${id}`);
      const Component = def.component;
      const duration = def.defaultDurationInFrames;
      const frames = [0, Math.floor((duration - 1) / 2), duration - 1];
      const props = propsOf(id);

      for (const aspect of ASPECTS) {
        for (const frame of frames) {
          const el = (
            <Component
              frame={frame}
              duration={duration}
              fps={30}
              width={aspect.width}
              height={aspect.height}
              props={props}
            />
          );
          const first = renderToStaticMarkup(el);
          const second = renderToStaticMarkup(el);
          expect(first, `${id} ${aspect.name} frame ${frame}`).toBe(second);
          expect(first, `${id} ${aspect.name} frame ${frame} NaN`).not.toMatch(/\bNaN\b/);
          expect(first, `${id} ${aspect.name} frame ${frame} undefined`).not.toContain('undefined');
          expect(first.length).toBeGreaterThan(200);
        }
      }
    }
  });
});

describe('comparisonTable', () => {
  it('parses rows and classifies check/cross/text cells cleanly', () => {
    expect(classifyCellValue('yes')).toBe('yes');
    expect(classifyCellValue('TRUE')).toBe('yes');
    expect(classifyCellValue('✓')).toBe('yes');
    expect(classifyCellValue('no')).toBe('no');
    expect(classifyCellValue('Cross')).toBe('no');
    expect(classifyCellValue('✗')).toBe('no');
    expect(classifyCellValue('Unlimited')).toBe('text');

    const rows = parseComparisonRows('Speed :: yes :: no | Price :: Free :: $19');
    expect(rows).toEqual([
      { feature: 'Speed', left: 'yes', leftKind: 'yes', right: 'no', rightKind: 'no' },
      { feature: 'Price', left: 'Free', leftKind: 'text', right: '$19', rightKind: 'text' },
    ]);
  });

  it('staggers rows and animates check/cross glyphs while highlighting the winner column', () => {
    const props = propsOf('comparisonTable', {
      winner: 'right',
      winnerBadge: 'Best',
      startFrame: 0,
      staggerFrames: 10,
    });
    const early = render(
      <ComparisonTable frame={0} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const mid = render(
      <ComparisonTable frame={30} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const late = render(
      <ComparisonTable frame={119} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );

    expect(within(early.container).getByTestId('comparison-winner-glow')).toBeTruthy();
    expect(within(early.container).getByTestId('comparison-winner-badge').textContent).toBe('Best');

    const earlyRows = within(early.container).getAllByTestId('comparison-row');
    const midRows = within(mid.container).getAllByTestId('comparison-row');
    const lateRows = within(late.container).getAllByTestId('comparison-row');

    expect(Number(earlyRows[0]?.style.opacity)).toBe(0);
    expect(Number(midRows[0]?.style.opacity)).toBe(1);
    expect(Number(midRows[4]?.style.opacity)).toBe(0);
    expect(Number(lateRows[4]?.style.opacity)).toBe(1);

    const earlyTick = early.container.querySelector('[data-testid="comparison-glyph-yes"] path');
    const lateTick = late.container.querySelector('[data-testid="comparison-glyph-yes"] path');
    expect(earlyTick?.getAttribute('stroke-dashoffset')).toBe('1');
    expect(lateTick?.getAttribute('stroke-dashoffset')).toBe('0');

    const noWinner = render(
      <ComparisonTable
        frame={60}
        duration={120}
        fps={30}
        width={1080}
        height={1920}
        props={propsOf('comparisonTable', { winner: 'none' })}
      />,
    );
    expect(within(noWinner.container).queryByTestId('comparison-winner-glow')).toBeNull();
    expect(within(noWinner.container).queryByTestId('comparison-winner-badge')).toBeNull();
  });

  it('handles empty rows gracefully', () => {
    const view = render(
      <ComparisonTable
        frame={60}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={propsOf('comparisonTable', { rows: '' })}
      />,
    );
    expect(view.queryAllByTestId('comparison-row')).toHaveLength(0);
    expect(view.container.textContent).toContain('Feature :: yes :: no');
  });
});

describe('processFlow', () => {
  it('parses up to five steps from pipe-separated text', () => {
    const steps = parseProcessSteps(
      'One :: First | Two :: Second | Three :: Third | Four :: Fourth | Five :: Fifth | Six :: Ignored',
    );
    expect(steps).toHaveLength(5);
    expect(steps[0]).toEqual({ title: 'One', caption: 'First' });
    expect(steps[4]).toEqual({ title: 'Five', caption: 'Fifth' });
  });

  it('uses horizontal layout on 16:9 and vertical layout on 9:16', () => {
    const props = propsOf('processFlow');
    const wide = render(
      <ProcessFlow frame={60} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const tall = render(
      <ProcessFlow frame={60} duration={150} fps={30} width={1080} height={1920} props={props} />,
    );
    expect(within(wide.container).getByTestId('process-flow').getAttribute('data-orientation')).toBe(
      'horizontal',
    );
    expect(within(tall.container).getByTestId('process-flow').getAttribute('data-orientation')).toBe(
      'vertical',
    );
  });

  it('draws SVG connector arrows progressively and pulses steps sequentially', () => {
    const props = propsOf('processFlow', { startFrame: 0, stepFrames: 20 });
    const start = render(
      <ProcessFlow frame={0} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const mid = render(
      <ProcessFlow frame={35} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const end = render(
      <ProcessFlow frame={149} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );

    const startArrows = within(start.container).getAllByTestId('process-arrow-path');
    const endArrows = within(end.container).getAllByTestId('process-arrow-path');
    expect(startArrows).toHaveLength(3);
    expect(Number(startArrows[0]?.getAttribute('stroke-dashoffset'))).toBe(1);
    expect(Number(endArrows[0]?.getAttribute('stroke-dashoffset'))).toBe(0);
    expect(Number(endArrows[2]?.getAttribute('stroke-dashoffset'))).toBe(0);

    const midSteps = within(mid.container).getAllByTestId('process-step');
    expect(Number(midSteps[0]?.style.opacity)).toBeGreaterThan(0.9);
    expect(Number(midSteps[3]?.style.opacity)).toBe(0);

    const pulses = within(end.container)
      .getAllByTestId('process-step')
      .map((el) => Number(el.getAttribute('data-pulse')));
    expect(pulses.every((p) => Number.isFinite(p) && p >= 0 && p <= 1)).toBe(true);
    expect(Math.max(...pulses)).toBeGreaterThan(0.1);
  });
});

describe('statHighlight', () => {
  it('formats numbers with grouping, decimals, prefix, and suffix', () => {
    expect(formatStatValue(98.4, 1, '', '%')).toBe('98.4%');
    expect(formatStatValue(1240, 0, '+', 'k')).toBe('+1,240k');
    expect(formatStatValue(-12.5, 2, '$', '')).toBe('$-12.50');
  });

  it('counts up and fills the SVG circular progress ring with frame', () => {
    const props = propsOf('statHighlight', {
      targetValue: 96,
      decimals: 0,
      suffix: '%',
      ringPercent: 80,
      startFrame: 0,
      animateFrames: 40,
    });
    const atStart = render(
      <StatHighlight frame={0} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const atMid = render(
      <StatHighlight frame={20} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const atEnd = render(
      <StatHighlight frame={60} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );

    expect(within(atStart.container).getByTestId('stat-value').textContent).toBe('0%');
    expect(within(atEnd.container).getByTestId('stat-value').textContent).toBe('96%');
    expect(within(atStart.container).queryByTestId('stat-ring-tip')).toBeNull();
    expect(within(atEnd.container).getByTestId('stat-ring-tip')).toBeTruthy();

    const offsetOf = (view: ReturnType<typeof render>) =>
      Number(within(view.container).getByTestId('stat-ring-progress').getAttribute('stroke-dashoffset'));
    expect(offsetOf(atStart)).toBeGreaterThan(offsetOf(atMid));
    expect(offsetOf(atMid)).toBeGreaterThan(offsetOf(atEnd));
    expect(offsetOf(atEnd)).toBeCloseTo(2 * Math.PI * 166 * 0.2, 0);
  });
});

describe('mapRoute', () => {
  it('computes bezier arc points and tangent angles accurately', () => {
    const p0 = { x: 100, y: 200 };
    const p2 = { x: 500, y: 200 };
    const p1 = routeBezierControl(p0, p2, 120);
    expect(p1).toEqual({ x: 300, y: 80 });
    expect(quadPoint(p0, p1, p2, 0)).toEqual(p0);
    expect(quadPoint(p0, p1, p2, 1)).toEqual(p2);
    expect(quadPoint(p0, p1, p2, 0.5).y).toBeLessThan(200);
    expect(quadTangentAngle(p0, p1, p2, 0.5)).toBe(0);
    expect(quadTangentAngle(p0, p1, p2, 0)).toBeLessThan(0);
    expect(quadTangentAngle(p0, p1, p2, 1)).toBeGreaterThan(0);
  });

  it('draws the curved arc, moves plane/pulse markers, and expands arrival radar rings', () => {
    const props = propsOf('mapRoute', {
      startFrame: 0,
      travelFrames: 50,
      marker: 'plane',
    });
    const early = render(
      <MapRoute frame={0} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const mid = render(
      <MapRoute frame={35} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const arrivedA = render(
      <MapRoute frame={80} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const arrivedB = render(
      <MapRoute frame={92} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );

    expect(within(early.container).getByTestId('map-dots').querySelectorAll('circle').length).toBeGreaterThan(
      500,
    );
    expect(
      Number(within(early.container).getByTestId('map-route-arc').getAttribute('stroke-dashoffset')),
    ).toBe(1);
    expect(
      Number(within(arrivedA.container).getByTestId('map-route-arc').getAttribute('stroke-dashoffset')),
    ).toBe(0);

    expect(within(mid.container).getByTestId('map-marker').getAttribute('data-marker')).toBe('plane');
    expect(within(mid.container).getByTestId('map-marker').getAttribute('transform')).not.toBe(
      within(arrivedA.container).getByTestId('map-marker').getAttribute('transform'),
    );

    expect(within(early.container).queryAllByTestId('map-radar-ring')).toHaveLength(0);
    const ringsA = within(arrivedA.container).getAllByTestId('map-radar-ring');
    const ringsB = within(arrivedB.container).getAllByTestId('map-radar-ring');
    expect(ringsA.length).toBeGreaterThanOrEqual(1);
    expect(ringsB.length).toBeGreaterThanOrEqual(2);
    expect(ringsA[0]?.getAttribute('r')).not.toBe(ringsB[0]?.getAttribute('r'));

    const pulseView = render(
      <MapRoute
        frame={45}
        duration={150}
        fps={30}
        width={1080}
        height={1920}
        props={propsOf('mapRoute', { marker: 'pulse' })}
      />,
    );
    expect(within(pulseView.container).getByTestId('map-marker').getAttribute('data-marker')).toBe('pulse');
    expect(within(pulseView.container).getByTestId('map-route').getAttribute('data-orientation')).toBe(
      'vertical',
    );
  });
});
