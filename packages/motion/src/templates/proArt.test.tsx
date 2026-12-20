import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './index';
import { KineticText } from './KineticText';
import { PostFx } from './PostFx';
import { ProceduralArt } from './ProceduralArt';
import { RoughShape } from './RoughShape';

const base = { duration: 120, fps: 30, width: 1920, height: 1080 };
const propsOf = (id: string, patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG[id]?.fields ?? {}, patch);

describe('N5 pro art & postfx templates', () => {
  it('registers all four templates in both core catalog and motion registry with valid examples', () => {
    for (const id of ['postFx', 'proceduralArt', 'kineticText', 'roughShape']) {
      const manifest = TEMPLATE_CATALOG[id];
      expect(manifest).toBeDefined();
      expect(TEMPLATES[id]).toBeDefined();
      expect(manifest?.examples?.length).toBe(3);
      for (const ex of manifest?.examples ?? []) {
        if (!manifest) continue;
        const parsed = schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields, ex.props));
        expect(parsed.success, `${id}: ${ex.title}`).toBe(true);
      }
    }
  });

  it('renders PostFx deterministically across presets and animates grain and light leaks', () => {
    for (const preset of ['none', 'cinema', 'editorial', 'retro', 'halftone', 'glitch', 'dreamy']) {
      const props = propsOf('postFx', { preset });
      const f0 = renderToStaticMarkup(<PostFx {...base} frame={0} props={props} />);
      expect(f0).toBe(renderToStaticMarkup(<PostFx {...base} frame={0} props={props} />));
      expect(f0).toContain('pointer-events:none');
      expect(f0).toContain(`data-postfx="${preset}"`);
    }

    const pureNone = renderToStaticMarkup(
      <PostFx
        {...base}
        frame={12}
        props={propsOf('postFx', { preset: 'none', grain: 0, vignette: 0, letterbox: 0 })}
      />,
    );
    expect(pureNone).not.toContain('data-postfx-layer=');

    const rich = propsOf('postFx', {
      preset: 'cinema',
      grain: 0.25,
      grainAnimated: true,
      vignette: 0.4,
      chromatic: 6,
      scanlines: 0.3,
      halftone: 0.3,
      bloom: 0.4,
      letterbox: 0.08,
      lightLeak: 0.5,
    });
    const a = renderToStaticMarkup(<PostFx {...base} frame={0} props={rich} />);
    const mid = renderToStaticMarkup(<PostFx {...base} frame={45} props={rich} />);
    const end = renderToStaticMarkup(<PostFx {...base} frame={119} props={rich} />);
    expect(mid).not.toBe(a);
    expect(end).not.toBe(mid);
    expect(a).toContain('data-postfx-layer="grain"');
    expect(a).toContain('data-postfx-layer="bloom"');
    expect(a).toContain('data-postfx-layer="lightLeak"');
    expect(a).toContain('data-postfx-layer="chromatic"');
    expect(a).toContain('data-postfx-layer="scanlines"');
    expect(a).toContain('data-postfx-layer="halftone"');
    expect(a).toContain('data-postfx-layer="vignette"');
    expect(a).toContain('data-postfx-layer="letterbox-top"');
    expect(a).toContain('data-grain-seed="1"');
    expect(mid).toContain(`data-grain-seed="${1 + 45 * 13}"`);

    const staticGrain = propsOf('postFx', { preset: 'none', grain: 0.2, grainAnimated: false, seed: 42 });
    expect(renderToStaticMarkup(<PostFx {...base} frame={0} props={staticGrain} />)).toBe(
      renderToStaticMarkup(<PostFx {...base} frame={60} props={staticGrain} />),
    );
  });

  it('uses unique SVG IDs across simultaneous PostFx and ProceduralArt instances', () => {
    const dual = renderToStaticMarkup(
      <div>
        <PostFx {...base} frame={10} props={propsOf('postFx', { halftone: 0.3, grain: 0.2 })} />
        <PostFx {...base} frame={10} props={propsOf('postFx', { halftone: 0.3, grain: 0.2 })} />
        <ProceduralArt {...base} frame={10} props={propsOf('proceduralArt', { pattern: 'spiral' })} />
        <ProceduralArt {...base} frame={10} props={propsOf('proceduralArt', { pattern: 'spiral' })} />
      </div>,
    );
    const ids = Array.from(dual.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('renders every ProceduralArt pattern deterministically and animates over frames', () => {
    for (const pattern of ['spiral', 'aurora', 'blobs', 'particles', 'grid', 'rays']) {
      const props = propsOf('proceduralArt', { pattern, label: 'STUDIO' });
      const f0 = renderToStaticMarkup(<ProceduralArt {...base} frame={0} props={props} />);
      expect(f0).toBe(renderToStaticMarkup(<ProceduralArt {...base} frame={0} props={props} />));
      expect(f0).toContain(`data-procedural-art="${pattern}"`);
      expect(f0).toContain('STUDIO');
      const mid = renderToStaticMarkup(<ProceduralArt {...base} frame={45} props={props} />);
      const end = renderToStaticMarkup(<ProceduralArt {...base} frame={119} props={props} />);
      expect(mid).not.toBe(f0);
      expect(end).not.toBe(mid);
    }

    const frozen = propsOf('proceduralArt', { pattern: 'spiral', speed: 0 });
    expect(renderToStaticMarkup(<ProceduralArt {...base} frame={0} props={frozen} />)).toBe(
      renderToStaticMarkup(<ProceduralArt {...base} frame={100} props={frozen} />),
    );
  });

  it('renders every KineticText reveal, unit, accent, gradient, outline and exit deterministically', () => {
    const reveals = [
      'maskUp',
      'maskDown',
      'popSpring',
      'blurFocus',
      'skewSlide',
      'flip3d',
      'trackingExpand',
      'splitCenter',
    ];
    for (const reveal of reveals) {
      const props = propsOf('kineticText', {
        text: 'MOTION\nTHAT POPS',
        reveal,
        unit: 'word',
        accentWords: 'pops',
        accentColor: '#facc15',
        startFrame: 0,
        stagger: 3,
        duration: 14,
      });
      const f0 = renderToStaticMarkup(<KineticText {...base} frame={0} props={props} />);
      const mid = renderToStaticMarkup(<KineticText {...base} frame={10} props={props} />);
      const end = renderToStaticMarkup(<KineticText {...base} frame={90} props={props} />);
      expect(f0).toBe(renderToStaticMarkup(<KineticText {...base} frame={0} props={props} />));
      expect(mid).not.toBe(f0);
      expect(end).not.toBe(f0);
      expect(end).toContain('opacity:1');
      expect(end).toContain('#facc15');
    }

    for (const unit of ['word', 'letter', 'line']) {
      const markup = renderToStaticMarkup(
        <KineticText {...base} frame={40} props={propsOf('kineticText', { text: 'HI THERE', unit })} />,
      );
      expect(markup).toContain(`data-unit="${unit}"`);
    }

    const grad = renderToStaticMarkup(
      <KineticText
        {...base}
        frame={60}
        props={propsOf('kineticText', { useGradient: true, font: 'Lato', fontWeight: 900 })}
      />,
    );
    expect(grad).toContain('linear-gradient(125deg');
    expect(grad).toContain('font-weight:700');

    const outline = renderToStaticMarkup(
      <KineticText
        {...base}
        frame={60}
        props={propsOf('kineticText', { outlineOnly: true, color: '#e2e8f0' })}
      />,
    );
    expect(outline).toContain('-webkit-text-stroke:');

    for (const exit of ['fade', 'maskUp', 'scatter']) {
      const before = renderToStaticMarkup(
        <KineticText {...base} frame={50} props={propsOf('kineticText', { exit, exitStart: 60 })} />,
      );
      const after = renderToStaticMarkup(
        <KineticText {...base} frame={80} props={propsOf('kineticText', { exit, exitStart: 60 })} />,
      );
      expect(after).not.toBe(before);
    }
  });

  it('renders every RoughShape kind with draw-on, erase, fill and frame boil', () => {
    const kinds = [
      'circle',
      'ellipse',
      'underline',
      'doubleUnderline',
      'arrow',
      'bracket',
      'box',
      'star',
      'checkmark',
      'highlightSwipe',
      'squiggle',
    ];
    for (const kind of kinds) {
      const props = propsOf('roughShape', { kind, drawStart: 0, drawFrames: 20, passes: 2 });
      const f0 = renderToStaticMarkup(<RoughShape {...base} frame={0} props={props} />);
      const mid = renderToStaticMarkup(<RoughShape {...base} frame={10} props={props} />);
      const end = renderToStaticMarkup(<RoughShape {...base} frame={60} props={props} />);
      expect(f0).toBe(renderToStaticMarkup(<RoughShape {...base} frame={0} props={props} />));
      expect(f0).toContain(`data-rough-shape="${kind}"`);
      expect(f0).toContain('stroke-dashoffset="1"');
      expect(mid).not.toBe(f0);
      expect(end).toContain('stroke-dashoffset="0"');
    }

    const boiling = propsOf('roughShape', { kind: 'circle', boilFrames: 4, fillOpacity: 0.3 });
    const b0 = renderToStaticMarkup(<RoughShape {...base} frame={20} props={boiling} />);
    const b1 = renderToStaticMarkup(<RoughShape {...base} frame={21} props={boiling} />);
    const b2 = renderToStaticMarkup(<RoughShape {...base} frame={24} props={boiling} />);
    expect(b0).toBe(b1); // same boil step (floor(20/4) === floor(21/4) === 5)
    expect(b2).not.toBe(b0); // next boil step (floor(24/4) === 6)
    expect(b0).toContain('data-boil-step="5"');
    expect(b2).toContain('data-boil-step="6"');
    expect(b0).toContain('fill-opacity="0.3"');

    const erasing = propsOf('roughShape', {
      kind: 'underline',
      drawStart: 0,
      drawFrames: 10,
      eraseStart: 30,
      eraseFrames: 10,
    });
    expect(renderToStaticMarkup(<RoughShape {...base} frame={20} props={erasing} />)).toContain(
      'stroke-dashoffset="0"',
    );
    expect(renderToStaticMarkup(<RoughShape {...base} frame={50} props={erasing} />)).toContain(
      'opacity="0"',
    );
  });

  it('renders every manifest example cleanly at mid-clip', () => {
    for (const id of ['postFx', 'proceduralArt', 'kineticText', 'roughShape']) {
      const manifest = TEMPLATE_CATALOG[id];
      const Comp = TEMPLATES[id]?.component;
      if (!manifest || !Comp) throw new Error(`Missing ${id}`);
      for (const ex of manifest.examples ?? []) {
        const html = renderToStaticMarkup(
          <Comp {...base} frame={30} props={materializeProps(manifest.fields, ex.props)} />,
        );
        expect(html.length).toBeGreaterThan(20);
      }
    }
  });
});
