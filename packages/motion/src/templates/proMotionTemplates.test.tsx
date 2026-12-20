// @vitest-environment jsdom
import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { render } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DataChart, parseChartData } from './DataChart';
import { DeviceMockup } from './DeviceMockup';
import { TEMPLATES } from './index';
import { Stage3d } from './Stage3d';
import { buildTextPathD, TextOnPath } from './TextOnPath';

vi.mock('remotion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('remotion')>();
  return {
    ...actual,
    Img: (props: ImgHTMLAttributes<HTMLImageElement>) => (
      // biome-ignore lint/a11y/useAltText: test stand-in for Remotion Img
      <img {...props} data-remotion-img="" />
    ),
  };
});

const landscape = { duration: 120, fps: 30, width: 1920, height: 1080 };
const portrait = { duration: 120, fps: 30, width: 1080, height: 1920 };
const propsOf = (id: string, patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG[id]?.fields ?? {}, patch);

function assertCleanMarkup(markup: string, label: string) {
  expect(markup.length, `${label} should render non-empty markup`).toBeGreaterThan(50);
  expect(markup, `${label} must not contain NaN`).not.toMatch(/\bNaN\b/);
  expect(markup, `${label} must not contain undefined`).not.toMatch(/\bundefined\b/);
  expect(markup, `${label} must not use CSS animations`).not.toMatch(/animation\s*:/i);
  expect(markup, `${label} must not use CSS transitions`).not.toMatch(/transition\s*:/i);
}

describe('pro motion templates registration', () => {
  const ids = ['stage3d', 'textOnPath', 'dataChart', 'deviceMockup'] as const;

  it('registers all four templates in both core catalog and motion TEMPLATES', () => {
    for (const id of ids) {
      const manifest = TEMPLATE_CATALOG[id];
      expect(manifest, `missing manifest ${id}`).toBeDefined();
      expect(TEMPLATES[id], `missing component ${id}`).toBeDefined();
      expect(TEMPLATES[id]?.fields).toBe(manifest?.fields);
      if (manifest) {
        expect(schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields)).success).toBe(true);
        expect(manifest.examples?.length ?? 0).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('stage3d', () => {
  it('renders deterministically at frame 0, 60, and 119 in 16:9 and 9:16', () => {
    const props = propsOf('stage3d');
    for (const spec of [landscape, portrait]) {
      const f0 = renderToStaticMarkup(<Stage3d {...spec} frame={0} props={props} />);
      const f0Repeat = renderToStaticMarkup(<Stage3d {...spec} frame={0} props={props} />);
      const f60 = renderToStaticMarkup(<Stage3d {...spec} frame={60} props={props} />);
      const f119 = renderToStaticMarkup(<Stage3d {...spec} frame={119} props={props} />);
      expect(f0).toBe(f0Repeat);
      expect(f0).not.toBe(f60);
      expect(f60).not.toBe(f119);
      assertCleanMarkup(f0, `stage3d ${spec.width}x${spec.height} f0`);
      assertCleanMarkup(f60, `stage3d ${spec.width}x${spec.height} f60`);
      assertCleanMarkup(f119, `stage3d ${spec.width}x${spec.height} f119`);
    }
  });

  it('supports light theme, hidden grid/sheen, static orbit, and optional imageAssetId', () => {
    const light = renderToStaticMarkup(
      <Stage3d
        {...landscape}
        frame={45}
        props={propsOf('stage3d', {
          theme: 'light',
          showGrid: false,
          sheen: 0,
          orbitSpeed: 0,
          headline: 'Studio Card',
        })}
      />,
    );
    assertCleanMarkup(light, 'stage3d light');
    expect(light).toContain('Studio Card');
    expect(light).not.toContain('data-stage3d-sheen');

    const withImg = render(
      <Stage3d
        {...landscape}
        frame={45}
        props={propsOf('stage3d', { imageAssetId: 'ast_hero' })}
        assetUrls={{ ast_hero: 'blob:hero' }}
      />,
    );
    expect(withImg.container.querySelector('img')?.getAttribute('src')).toBe('blob:hero');

    const missingImg = render(
      <Stage3d {...landscape} frame={45} props={propsOf('stage3d', { imageAssetId: 'ast_hero' })} />,
    );
    expect(missingImg.container.querySelector('img')).toBeNull();
  });
});

describe('textOnPath', () => {
  const styles = ['arc', 'circle', 'wave', 'infinity', 'ribbon'] as const;

  it('renders every pathStyle deterministically across frames and aspect ratios', () => {
    for (const pathStyle of styles) {
      for (const spec of [landscape, portrait]) {
        const props = propsOf('textOnPath', { pathStyle, repeat: pathStyle === 'circle' });
        const f0 = renderToStaticMarkup(<TextOnPath {...spec} frame={0} props={props} />);
        const f0Repeat = renderToStaticMarkup(<TextOnPath {...spec} frame={0} props={props} />);
        const f60 = renderToStaticMarkup(<TextOnPath {...spec} frame={60} props={props} />);
        const f119 = renderToStaticMarkup(<TextOnPath {...spec} frame={119} props={props} />);
        expect(f0).toBe(f0Repeat);
        expect(f0).not.toBe(f60);
        expect(f60).not.toBe(f119);
        expect(f0).toContain('<textPath');
        assertCleanMarkup(f0, `textOnPath ${pathStyle} f0`);
        assertCleanMarkup(f60, `textOnPath ${pathStyle} f60`);
        assertCleanMarkup(f119, `textOnPath ${pathStyle} f119`);
      }
    }
  });

  it('toggles guide path and repeating wrapped textPaths cleanly', () => {
    const noGuide = renderToStaticMarkup(
      <TextOnPath {...landscape} frame={30} props={propsOf('textOnPath', { showGuidePath: false })} />,
    );
    expect(noGuide).not.toContain('data-textpath-guide');
    assertCleanMarkup(noGuide, 'textOnPath no guide');

    const repeated = renderToStaticMarkup(
      <TextOnPath
        {...landscape}
        frame={30}
        props={propsOf('textOnPath', { pathStyle: 'circle', repeat: true })}
      />,
    );
    expect(repeated.match(/<textPath/g)).toHaveLength(2);
    expect(repeated).toContain('font-size="');

    for (const style of styles) {
      const d = buildTextPathD(style, 960, 540, 260, 90, 1920, 30, 30);
      expect(d.startsWith('M ')).toBe(true);
      expect(d).not.toContain('NaN');
    }
  });
});

describe('dataChart', () => {
  const types = ['bar', 'line', 'donut', 'kpi'] as const;

  it('parses comma, pipe, unit-suffixed, and empty series safely', () => {
    expect(parseChartData('Q1:42, Q2:68')).toEqual([
      { label: 'Q1', value: 42 },
      { label: 'Q2', value: 68 },
    ]);
    expect(parseChartData('A:10 | B:25 | C:50')).toEqual([
      { label: 'A', value: 10 },
      { label: 'B', value: 25 },
      { label: 'C', value: 50 },
    ]);
    expect(parseChartData('bad:xyz').length).toBe(4);
    expect(parseChartData('').length).toBe(4);
  });

  it('renders all four chart types deterministically in 16:9 and 9:16 with frame-driven progress', () => {
    for (const chartType of types) {
      for (const spec of [landscape, portrait]) {
        const props = propsOf('dataChart', { chartType, highlightIndex: -1 });
        const f0 = renderToStaticMarkup(<DataChart {...spec} frame={0} props={props} />);
        const f0Repeat = renderToStaticMarkup(<DataChart {...spec} frame={0} props={props} />);
        const f25 = renderToStaticMarkup(<DataChart {...spec} frame={25} props={props} />);
        const f119 = renderToStaticMarkup(<DataChart {...spec} frame={119} props={props} />);
        expect(f0).toBe(f0Repeat);
        expect(f0).not.toBe(f25);
        expect(f25).not.toBe(f119);
        assertCleanMarkup(f0, `dataChart ${chartType} f0`);
        assertCleanMarkup(f25, `dataChart ${chartType} f25`);
        assertCleanMarkup(f119, `dataChart ${chartType} f119`);
      }
    }
  });

  it('supports light card background and toggling values/grid', () => {
    const light = renderToStaticMarkup(
      <DataChart
        {...landscape}
        frame={80}
        props={propsOf('dataChart', {
          chartType: 'bar',
          bgColor: '#ffffff',
          textColor: '#0f172a',
          showValues: false,
          showGrid: false,
        })}
      />,
    );
    assertCleanMarkup(light, 'dataChart light');
    expect(light).not.toContain('<line ');
    expect(light).not.toContain('>42K<');
  });
});

describe('deviceMockup', () => {
  const devices = ['laptop', 'phone', 'tablet', 'browser'] as const;
  const entrances = ['none', 'rise', 'tiltIn', 'float'] as const;

  it('renders all four generic devices deterministically in 16:9 and 9:16', () => {
    for (const device of devices) {
      for (const spec of [landscape, portrait]) {
        const props = propsOf('deviceMockup', { device, theme: device === 'phone' ? 'light' : 'dark' });
        const f0 = renderToStaticMarkup(<DeviceMockup {...spec} frame={0} props={props} />);
        const f0Repeat = renderToStaticMarkup(<DeviceMockup {...spec} frame={0} props={props} />);
        const f45 = renderToStaticMarkup(<DeviceMockup {...spec} frame={45} props={props} />);
        const f119 = renderToStaticMarkup(<DeviceMockup {...spec} frame={119} props={props} />);
        expect(f0).toBe(f0Repeat);
        expect(f0).not.toBe(f45);
        expect(f45).not.toBe(f119);
        assertCleanMarkup(f0, `deviceMockup ${device} f0`);
        assertCleanMarkup(f45, `deviceMockup ${device} f45`);
        assertCleanMarkup(f119, `deviceMockup ${device} f119`);
        // Confirm zero real hardware brand names in rendered markup.
        expect(f45).not.toMatch(/apple|macbook|iphone|ipad|safari|chrome|android|samsung/i);
      }
    }
  });

  it('handles every entrance mode and resolves imageAssetId cleanly', () => {
    for (const entrance of entrances) {
      const markup = renderToStaticMarkup(
        <DeviceMockup {...landscape} frame={12} props={propsOf('deviceMockup', { entrance })} />,
      );
      assertCleanMarkup(markup, `deviceMockup ${entrance}`);
    }

    const withImg = render(
      <DeviceMockup
        {...landscape}
        frame={45}
        props={propsOf('deviceMockup', { imageAssetId: 'ast_screen' })}
        assetUrls={{ ast_screen: 'blob:screen' }}
      />,
    );
    expect(withImg.container.querySelector('img')?.getAttribute('src')).toBe('blob:screen');

    const fallback = render(
      <DeviceMockup
        {...landscape}
        frame={45}
        props={propsOf('deviceMockup', { imageAssetId: 'ast_screen', screenTitle: 'My Workspace' })}
      />,
    );
    expect(fallback.container.querySelector('img')).toBeNull();
    expect(fallback.container.textContent).toContain('My Workspace');
  });
});
