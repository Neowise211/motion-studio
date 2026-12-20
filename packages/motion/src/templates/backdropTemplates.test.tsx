import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './index';
import { KineticGrid } from './KineticGrid';
import { LiquidWaves } from './LiquidWaves';
import { MeshGradient } from './MeshGradient';
import { SpotlightStage } from './SpotlightStage';

const VIEWPORTS = [
  { label: '16:9', width: 1920, height: 1080 },
  { label: '9:16', width: 1080, height: 1920 },
] as const;

const FRAMES = [0, 90, 179] as const;

const BACKDROPS = [
  { id: 'meshGradient', Component: MeshGradient },
  { id: 'kineticGrid', Component: KineticGrid },
  { id: 'spotlightStage', Component: SpotlightStage },
  { id: 'liquidWaves', Component: LiquidWaves },
] as const;

const propsOf = (id: string, patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG[id]?.fields ?? {}, patch);

function assertCleanMarkup(markup: string, label: string) {
  expect(markup.length, label).toBeGreaterThan(0);
  expect(markup, `${label}: NaN`).not.toContain('NaN');
  expect(markup, `${label}: Infinity`).not.toContain('Infinity');
  expect(markup, `${label}: undefined`).not.toContain('undefined');
  expect(markup, `${label}: css animation`).not.toMatch(/animation\s*:/i);
  expect(markup, `${label}: css transition`).not.toMatch(/transition\s*:/i);
}

describe('studio animated backdrop templates', () => {
  it('registers all four backdrop templates in core and motion registries', () => {
    for (const { id, Component } of BACKDROPS) {
      expect(TEMPLATE_CATALOG[id]).toBeDefined();
      expect(TEMPLATES[id]?.component).toBe(Component);
      expect(TEMPLATES[id]?.category).toBe('Background');
      expect((TEMPLATES[id]?.examples ?? []).length).toBeGreaterThanOrEqual(1);
    }
  });

  for (const { id, Component } of BACKDROPS) {
    for (const vp of VIEWPORTS) {
      it(`renders ${id} deterministically and cleanly at ${vp.label} across start, mid, and end frames`, () => {
        const props = propsOf(id);
        const snapshots = FRAMES.map((frame) => {
          const base = { frame, duration: 180, fps: 30, width: vp.width, height: vp.height, props };
          const a = renderToStaticMarkup(<Component {...base} />);
          const b = renderToStaticMarkup(<Component {...base} />);
          expect(a, `${id} ${vp.label} frame ${frame} deterministic`).toBe(b);
          assertCleanMarkup(a, `${id} ${vp.label} frame ${frame}`);
          expect(a).toContain(`data-backdrop="${id}"`);
          expect(a).toContain(`viewBox="0 0 ${vp.width} ${vp.height}"`);
          return a;
        });

        expect(snapshots[1], `${id} ${vp.label} moves between frame 0 and mid`).not.toBe(snapshots[0]);
        expect(snapshots[2], `${id} ${vp.label} moves between mid and end`).not.toBe(snapshots[1]);
      });
    }
  }

  it('holds frame output steady when speed is 0', () => {
    for (const { id, Component } of BACKDROPS) {
      const props = propsOf(id, { speed: 0 });
      const first = renderToStaticMarkup(
        <Component frame={0} duration={180} fps={30} width={1280} height={720} props={props} />,
      );
      const later = renderToStaticMarkup(
        <Component frame={120} duration={180} fps={30} width={1280} height={720} props={props} />,
      );
      expect(later, `${id} static when speed=0`).toBe(first);
    }
  });

  it('supports meshGradient grain toggle and vignette variations', () => {
    const withGrain = renderToStaticMarkup(
      <MeshGradient
        frame={30}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf('meshGradient', { grain: 0.4, vignette: 0.5 })}
      />,
    );
    const smooth = renderToStaticMarkup(
      <MeshGradient
        frame={30}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf('meshGradient', { grain: 0, vignette: 0 })}
      />,
    );
    expect(withGrain).toContain('feTurbulence');
    expect(smooth).not.toContain('feTurbulence');
    assertCleanMarkup(withGrain, 'meshGradient with grain');
    assertCleanMarkup(smooth, 'meshGradient smooth');
  });

  it('renders every kineticGrid pattern and sweep mode cleanly', () => {
    for (const pattern of ['dots', 'lines', 'crosshairs', 'isometric'] as const) {
      for (const sweep of ['diagonal', 'orbit', 'horizontal', 'pulse', 'center'] as const) {
        const html = renderToStaticMarkup(
          <KineticGrid
            frame={45}
            duration={180}
            fps={30}
            width={1280}
            height={720}
            props={propsOf('kineticGrid', { pattern, sweep, fadeEdges: 0.4 })}
          />,
        );
        assertCleanMarkup(html, `kineticGrid ${pattern}/${sweep}`);
      }
    }
  });

  it('renders spotlightStage with 1, 2, or 3 beams and deterministic dust motes', () => {
    for (const beamCount of [1, 2, 3]) {
      const html = renderToStaticMarkup(
        <SpotlightStage
          frame={60}
          duration={180}
          fps={30}
          width={1280}
          height={720}
          props={propsOf('spotlightStage', { beamCount, dustCount: 20, seed: 99 })}
        />,
      );
      assertCleanMarkup(html, `spotlightStage beamCount=${beamCount}`);
      expect(html.match(/<ellipse/g)?.length).toBe(beamCount);
      expect(html.match(/<circle/g)?.length).toBe(20);
    }
    const diffSeed = renderToStaticMarkup(
      <SpotlightStage
        frame={60}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf('spotlightStage', { beamCount: 2, dustCount: 20, seed: 100 })}
      />,
    );
    const baseSeed = renderToStaticMarkup(
      <SpotlightStage
        frame={60}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf('spotlightStage', { beamCount: 2, dustCount: 20, seed: 99 })}
      />,
    );
    expect(diffSeed).not.toBe(baseSeed);
  });

  it('renders liquidWaves across layer counts and orientations', () => {
    for (const orientation of ['bottom', 'full', 'diagonal'] as const) {
      for (const layers of [2, 3, 4, 5]) {
        const html = renderToStaticMarkup(
          <LiquidWaves
            frame={75}
            duration={180}
            fps={30}
            width={1280}
            height={720}
            props={propsOf('liquidWaves', { orientation, layers })}
          />,
        );
        assertCleanMarkup(html, `liquidWaves ${orientation} layers=${layers}`);
        // Each wave layer contributes a fill path and a crest highlight path.
        expect(html.match(/<path/g)?.length).toBe(layers * 2);
      }
    }
  });
});
