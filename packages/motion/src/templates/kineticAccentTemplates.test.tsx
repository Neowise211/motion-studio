import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './index';
import { ParticleBurst } from './ParticleBurst';
import { ProgressSteps } from './ProgressSteps';
import { SpeedLines } from './SpeedLines';
import { SpotlightMask } from './SpotlightMask';

const VIEWPORTS = [
  { name: '16:9', width: 1280, height: 720 },
  { name: '9:16', width: 720, height: 1280 },
] as const;

const propsOf = (id: string, patch: Record<string, string | number | boolean> = {}) => {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`Missing manifest for ${id}`);
  return materializeProps(manifest.fields, patch);
};

function assertCleanMarkup(html: string, label: string) {
  expect(html.length, `${label}: empty markup`).toBeGreaterThan(0);
  expect(html, `${label}: NaN found`).not.toContain('NaN');
  expect(html, `${label}: undefined found`).not.toContain('undefined');
  expect(html, `${label}: Infinity found`).not.toContain('Infinity');
  expect(html, `${label}: CSS transition found`).not.toMatch(/transition\s*:/i);
  expect(html, `${label}: CSS animation found`).not.toMatch(/animation\s*:/i);
}

describe('N50 kinetic accent templates', () => {
  it('registers all four templates with valid manifests and matching component entries', () => {
    for (const id of ['particleBurst', 'speedLines', 'spotlightMask', 'progressSteps']) {
      const manifest = TEMPLATE_CATALOG[id];
      const def = TEMPLATES[id];
      expect(manifest, id).toBeDefined();
      expect(def, id).toBeDefined();
      expect(def?.id).toBe(id);
      expect(def?.fields).toEqual(manifest?.fields);
      expect(schemaFor(manifest?.fields ?? {}).safeParse(propsOf(id)).success).toBe(true);
    }
  });

  it('renders every template deterministically at frame 0, mid, and end in 16:9 and 9:16', () => {
    const entries = [
      { id: 'particleBurst', Component: ParticleBurst },
      { id: 'speedLines', Component: SpeedLines },
      { id: 'spotlightMask', Component: SpotlightMask },
      { id: 'progressSteps', Component: ProgressSteps },
    ] as const;

    for (const { id, Component } of entries) {
      const duration = TEMPLATE_CATALOG[id]?.defaultDurationInFrames ?? 90;
      const frames = [0, Math.floor((duration - 1) / 2), duration - 1];
      const props = propsOf(id);

      for (const vp of VIEWPORTS) {
        for (const frame of frames) {
          const input = { frame, duration, fps: 30, width: vp.width, height: vp.height, props };
          const first = renderToStaticMarkup(<Component {...input} />);
          const second = renderToStaticMarkup(<Component {...input} />);
          expect(second, `${id} ${vp.name} f${frame}`).toBe(first);
          assertCleanMarkup(first, `${id} ${vp.name} f${frame}`);
        }
      }
    }
  });

  it('particleBurst supports all styles, respects burstFrame, and is seeded deterministically', () => {
    for (const style of ['confetti', 'sparkles', 'rings', 'fireworks'] as const) {
      const props = propsOf('particleBurst', { style, burstFrame: 10, seed: 42 });
      const before = renderToStaticMarkup(
        <ParticleBurst frame={5} duration={90} fps={30} width={1280} height={720} props={props} />,
      );
      expect(before).not.toMatch(/<(circle|rect|polygon|path|line)/);

      const mid = renderToStaticMarkup(
        <ParticleBurst frame={24} duration={90} fps={30} width={1280} height={720} props={props} />,
      );
      assertCleanMarkup(mid, `particleBurst ${style}`);
      expect(mid).toMatch(/<(circle|rect|polygon|path|line)/);
      expect(mid).toBe(
        renderToStaticMarkup(
          <ParticleBurst frame={24} duration={90} fps={30} width={1280} height={720} props={props} />,
        ),
      );

      const otherSeed = renderToStaticMarkup(
        <ParticleBurst
          frame={24}
          duration={90}
          fps={30}
          width={1280}
          height={720}
          props={propsOf('particleBurst', { style, burstFrame: 10, seed: 99 })}
        />,
      );
      expect(otherSeed).not.toBe(mid);
    }
  });

  it('speedLines supports radial, horizontal, and diagonal styles with seed and speed controls', () => {
    for (const style of ['radial', 'horizontal', 'diagonal'] as const) {
      const moving = propsOf('speedLines', { style, speed: 1.5, seed: 31, density: 40 });
      const f0 = renderToStaticMarkup(
        <SpeedLines frame={0} duration={60} fps={30} width={1280} height={720} props={moving} />,
      );
      const f15 = renderToStaticMarkup(
        <SpeedLines frame={15} duration={60} fps={30} width={1280} height={720} props={moving} />,
      );
      assertCleanMarkup(f0, `speedLines ${style} f0`);
      assertCleanMarkup(f15, `speedLines ${style} f15`);
      expect(f15).not.toBe(f0);

      const otherSeed = renderToStaticMarkup(
        <SpeedLines
          frame={15}
          duration={60}
          fps={30}
          width={1280}
          height={720}
          props={propsOf('speedLines', { style, speed: 1.5, seed: 77, density: 40 })}
        />,
      );
      expect(otherSeed).not.toBe(f15);

      const frozen = propsOf('speedLines', { style, speed: 0, seed: 31, density: 40 });
      expect(
        renderToStaticMarkup(
          <SpeedLines frame={0} duration={60} fps={30} width={720} height={1280} props={frozen} />,
        ),
      ).toBe(
        renderToStaticMarkup(
          <SpeedLines frame={40} duration={60} fps={30} width={720} height={1280} props={frozen} />,
        ),
      );
    }
  });

  it('spotlightMask renders ellipse and roundedRect cutouts with frame-driven focus tightening', () => {
    for (const shape of ['ellipse', 'roundedRect'] as const) {
      const props = propsOf('spotlightMask', {
        shape,
        targetX: 0.35,
        targetY: 0.42,
        radiusX: 0.18,
        radiusY: 0.14,
        dimOpacity: 0.8,
        enterFrames: 16,
      });
      const start = renderToStaticMarkup(
        <SpotlightMask frame={0} duration={90} fps={30} width={1280} height={720} props={props} />,
      );
      const settled = renderToStaticMarkup(
        <SpotlightMask frame={30} duration={90} fps={30} width={1280} height={720} props={props} />,
      );
      assertCleanMarkup(start, `spotlightMask ${shape} f0`);
      assertCleanMarkup(settled, `spotlightMask ${shape} f30`);
      expect(settled).toContain('<mask ');
      expect(settled).toContain(`data-shape="${shape}"`);
      expect(settled).not.toBe(start);
      expect(settled).toContain('opacity="0.8"');
    }
  });

  it('progressSteps animates active/completed states and connector fill across all positions', () => {
    const props = propsOf('progressSteps', {
      steps: 'Connect | Analyze | Polish | Export',
      activeStep: 1,
      animateToStep: 4,
      transitionStart: 10,
      transitionFrames: 40,
    });
    const early = renderToStaticMarkup(
      <ProgressSteps frame={0} duration={90} fps={30} width={1280} height={720} props={props} />,
    );
    const late = renderToStaticMarkup(
      <ProgressSteps frame={60} duration={90} fps={30} width={1280} height={720} props={props} />,
    );
    assertCleanMarkup(early, 'progressSteps early');
    assertCleanMarkup(late, 'progressSteps late');
    expect(early).toContain('Connect');
    expect(early).toContain('Export');
    expect(early).toContain('width:0%');
    expect(late).toContain('width:100%');
    expect(late).toContain('data-step-state="done"');

    const tops = new Set<string>();
    for (const position of ['top', 'center', 'bottom'] as const) {
      const html = renderToStaticMarkup(
        <ProgressSteps
          frame={30}
          duration={90}
          fps={30}
          width={720}
          height={1280}
          props={propsOf('progressSteps', { position })}
        />,
      );
      assertCleanMarkup(html, `progressSteps ${position} 9:16`);
      const match = html.match(/top:(\d+)px/);
      expect(match?.[1]).toBeTruthy();
      tops.add(match?.[1] ?? '');
    }
    expect(tops.size).toBe(3);

    const empty = renderToStaticMarkup(
      <ProgressSteps
        frame={20}
        duration={90}
        fps={30}
        width={1280}
        height={720}
        props={propsOf('progressSteps', { steps: '  |  ' })}
      />,
    );
    assertCleanMarkup(empty, 'progressSteps empty fallback');
    expect(empty).toContain('Step 1');
  });
});
