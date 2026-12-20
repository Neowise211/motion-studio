import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Ambient3d } from './Ambient3d';
import { TEMPLATES } from './index';
import {
  add3,
  buildGeodesicSphere,
  buildTorusKnotMesh,
  cross3,
  degToRad,
  dot3,
  faceNormal,
  isSafeBgColor,
  length3,
  mixHex,
  mulberry32,
  normalize3,
  normalizeBgColor,
  projectPoint,
  r2,
  rotateX,
  rotateXYZ,
  rotateY,
  rotateZ,
  scale3,
  shadeFace,
  shadeHex,
  sortByDepth,
  sub3,
  vec3,
} from './math3d';

const SCENES = ['wireframeTorus', 'facetedSphere', 'ribbonWave', 'bokehField', 'perspectiveGrid'] as const;
const VIEWPORTS = [
  { label: '16:9', width: 1280, height: 720 },
  { label: '9:16', width: 720, height: 1280 },
] as const;

const propsOf = (patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG.ambient3d?.fields ?? {}, patch);

describe('math3d pure helpers', () => {
  it('computes vector operations and safe normalization', () => {
    const a = vec3(1, 2, 3);
    const b = vec3(4, -1, 2);
    expect(add3(a, b)).toEqual({ x: 5, y: 1, z: 5 });
    expect(sub3(a, b)).toEqual({ x: -3, y: 3, z: 1 });
    expect(scale3(a, 2)).toEqual({ x: 2, y: 4, z: 6 });
    expect(dot3(a, b)).toBe(8);
    expect(cross3(vec3(1, 0, 0), vec3(0, 1, 0))).toEqual({ x: 0, y: 0, z: 1 });
    expect(length3(normalize3(vec3(3, 4, 12)))).toBeCloseTo(1, 6);
    expect(normalize3(vec3(0, 0, 0))).toEqual({ x: 0, y: 0, z: 1 });
    expect(faceNormal(vec3(0, 0, 0), vec3(2, 0, 0), vec3(0, 2, 0))).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('applies exact rotation matrices on principal axes and preserves vector length', () => {
    const rx = rotateX(vec3(0, 1, 0), Math.PI / 2);
    expect(rx.x).toBeCloseTo(0, 6);
    expect(rx.y).toBeCloseTo(0, 6);
    expect(rx.z).toBeCloseTo(1, 6);

    const ry = rotateY(vec3(0, 0, 1), Math.PI / 2);
    expect(ry.x).toBeCloseTo(1, 6);
    expect(ry.y).toBeCloseTo(0, 6);
    expect(ry.z).toBeCloseTo(0, 6);

    const rz = rotateZ(vec3(1, 0, 0), Math.PI / 2);
    expect(rz.x).toBeCloseTo(0, 6);
    expect(rz.y).toBeCloseTo(1, 6);
    expect(rz.z).toBeCloseTo(0, 6);

    const v = vec3(1.25, -0.75, 2.5);
    const rotated = rotateXYZ(v, degToRad(33), degToRad(-47), degToRad(19));
    expect(length3(rotated)).toBeCloseTo(length3(v), 6);
    expect(rotated).toEqual(rotateXYZ(v, degToRad(33), degToRad(-47), degToRad(19)));
  });

  it('projects 3D points with perspective foreshortening and clamps behind the near plane', () => {
    const origin = projectPoint(vec3(0, 0, 0), 1280, 720, 50, 5);
    expect(origin.x).toBeCloseTo(640, 4);
    expect(origin.y).toBeCloseTo(360, 4);
    expect(origin.visible).toBe(true);

    const near = projectPoint(vec3(1, 1, 2), 1280, 720, 50, 5);
    const far = projectPoint(vec3(1, 1, -2), 1280, 720, 50, 5);
    expect(near.x).toBeGreaterThan(far.x);
    expect(near.y).toBeLessThan(far.y);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.depth).toBeLessThan(far.depth);

    const behind = projectPoint(vec3(1, 1, 10), 1280, 720, 50, 5, 0.25);
    expect(behind.visible).toBe(false);
    expect(Number.isFinite(behind.x)).toBe(true);
    expect(Number.isFinite(behind.y)).toBe(true);
    expect(Number.isFinite(behind.scale)).toBe(true);
  });

  it('sorts items farthest-to-nearest with deterministic tie-breaking', () => {
    const input = [
      { id: 'mid-a', depth: 5 },
      { id: 'near', depth: 1.2 },
      { id: 'far', depth: 12.8 },
      { id: 'mid-b', depth: 5 },
    ];
    const sorted = sortByDepth(input);
    expect(sorted.map((item) => item.id)).toEqual(['far', 'mid-a', 'mid-b', 'near']);
    // Does not mutate original array.
    expect(input.map((item) => item.id)).toEqual(['mid-a', 'near', 'far', 'mid-b']);
  });

  it('produces reproducible sequences from mulberry32 and diverges across seeds', () => {
    const seq = (seed: number) => {
      const rng = mulberry32(seed);
      return Array.from({ length: 10 }, () => rng());
    };
    const a = seq(42);
    const b = seq(42);
    const c = seq(43);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const value of a) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(seq(-7)).toEqual(seq(-7));
  });

  it('computes bounded directional diffuse, specular, and rim shading', () => {
    const lit = shadeFace(vec3(0, 0, 1), vec3(0, 0, 1));
    expect(lit.diffuse).toBeCloseTo(1, 6);
    expect(lit.specular).toBeCloseTo(1, 6);
    expect(lit.rim).toBeCloseTo(0, 6);
    expect(lit.facing).toBeCloseTo(1, 6);

    const away = shadeFace(vec3(0, 0, -1), vec3(0, 0, 1));
    expect(away.diffuse).toBe(0);
    expect(away.specular).toBe(0);
    expect(away.facing).toBeCloseTo(-1, 6);

    const grazing = shadeFace(vec3(1, 0, 0), vec3(0, 0, 1));
    expect(grazing.rim).toBeCloseTo(1, 4);
  });

  it('validates colors, mixes hex stops, and builds closed procedural meshes', () => {
    expect(isSafeBgColor('transparent')).toBe(true);
    expect(isSafeBgColor('#0b0f19')).toBe(true);
    expect(isSafeBgColor('#fff')).toBe(true);
    expect(isSafeBgColor('url(javascript:1)')).toBe(false);
    expect(normalizeBgColor('')).toBe('transparent');
    expect(normalizeBgColor('red; background:url(x)')).toBe('transparent');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(shadeHex('#808080', 0)).toBe('#000000');
    expect(r2(Number.NaN)).toBe(0);
    expect(r2(-0)).toBe(0);

    const knot = buildTorusKnotMesh(24, 6);
    expect(knot.vertices.length).toBe(24 * 6);
    expect(knot.faces.length).toBe(24 * 6);
    expect(knot.edges.length).toBe(24 * 6 * 2);

    const ico0 = buildGeodesicSphere(0, 1.5);
    const ico1 = buildGeodesicSphere(1, 1.5);
    expect(ico0.faces.length).toBe(20);
    expect(ico1.faces.length).toBe(80);
    for (const v of ico1.vertices) {
      expect(length3(v)).toBeCloseTo(1.5, 4);
    }
  });
});

describe('Ambient3d template manifest and renderer', () => {
  it('registers ambient3d in both core and motion template catalogs with valid examples', () => {
    const manifest = TEMPLATE_CATALOG.ambient3d;
    expect(manifest).toBeDefined();
    expect(TEMPLATES.ambient3d?.component).toBe(Ambient3d);
    if (!manifest) throw new Error('ambient3d manifest missing');
    const schema = schemaFor(manifest.fields);
    expect(schema.safeParse(materializeProps(manifest.fields)).success).toBe(true);
    for (const example of manifest.examples ?? []) {
      expect(schema.safeParse(materializeProps(manifest.fields, example.props)).success).toBe(true);
    }
  });

  for (const scene of SCENES) {
    it(`renders ${scene} deterministically across frames 0, 30, 60 in 16:9 and 9:16 with no NaN or Infinity`, () => {
      for (const vp of VIEWPORTS) {
        const props = propsOf({ scene, bgColor: '#070914', glow: true, wireframe: false });
        const renders = [0, 30, 60].map((frame) => {
          const html = renderToStaticMarkup(
            <Ambient3d
              frame={frame}
              duration={180}
              fps={30}
              width={vp.width}
              height={vp.height}
              props={props}
            />,
          );
          expect(html, `${scene} ${vp.label} f=${frame}`).toContain(`data-ambient3d-scene="${scene}"`);
          expect(html, `${scene} ${vp.label} f=${frame}`).not.toMatch(/NaN|Infinity|-Infinity/);
          expect(html, `${scene} ${vp.label} f=${frame}`).toContain('<svg');
          // Exact determinism for the same frame input.
          const repeat = renderToStaticMarkup(
            <Ambient3d
              frame={frame}
              duration={180}
              fps={30}
              width={vp.width}
              height={vp.height}
              props={props}
            />,
          );
          expect(repeat, `${scene} ${vp.label} repeat f=${frame}`).toBe(html);
          return html;
        });
        expect(renders[1], `${scene} ${vp.label} advances from 0 to 30`).not.toBe(renders[0]);
        expect(renders[2], `${scene} ${vp.label} advances from 30 to 60`).not.toBe(renders[1]);
      }
    });

    it(`renders ${scene} cleanly in wireframe mode without glow`, () => {
      const props = propsOf({ scene, wireframe: true, glow: false, density: 'low', bgColor: 'transparent' });
      const html = renderToStaticMarkup(
        <Ambient3d frame={30} duration={180} fps={30} width={1280} height={720} props={props} />,
      );
      expect(html).not.toMatch(/NaN|Infinity/);
      expect(html).toContain('background-color:transparent');
    });
  }

  it('freezes output when speed is 0 and respects seed on bokehField and ribbonWave', () => {
    const still = propsOf({ scene: 'wireframeTorus', speed: 0 });
    expect(
      renderToStaticMarkup(
        <Ambient3d frame={0} duration={180} fps={30} width={1280} height={720} props={still} />,
      ),
    ).toBe(
      renderToStaticMarkup(
        <Ambient3d frame={60} duration={180} fps={30} width={1280} height={720} props={still} />,
      ),
    );

    const bokehA = renderToStaticMarkup(
      <Ambient3d
        frame={15}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf({ scene: 'bokehField', seed: 101 })}
      />,
    );
    const bokehB = renderToStaticMarkup(
      <Ambient3d
        frame={15}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf({ scene: 'bokehField', seed: 202 })}
      />,
    );
    expect(bokehA).not.toBe(bokehB);

    const waveA = renderToStaticMarkup(
      <Ambient3d
        frame={15}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf({ scene: 'ribbonWave', seed: 101 })}
      />,
    );
    const waveB = renderToStaticMarkup(
      <Ambient3d
        frame={15}
        duration={180}
        fps={30}
        width={1280}
        height={720}
        props={propsOf({ scene: 'ribbonWave', seed: 202 })}
      />,
    );
    expect(waveA).not.toBe(waveB);
  });

  it('caps element counts across low, medium, and high density settings', () => {
    const countPrimitives = (html: string) =>
      (html.match(/<(?:polygon|line|circle|polyline)\b/g) ?? []).length;
    for (const scene of SCENES) {
      const counts = (['low', 'medium', 'high'] as const).map((density) =>
        countPrimitives(
          renderToStaticMarkup(
            <Ambient3d
              frame={30}
              duration={180}
              fps={30}
              width={1280}
              height={720}
              props={propsOf({ scene, density })}
            />,
          ),
        ),
      );
      expect(counts[0], `${scene} low > 0`).toBeGreaterThan(0);
      expect(counts[2], `${scene} high >= low`).toBeGreaterThanOrEqual(counts[0] ?? 0);
      expect(counts[2], `${scene} high capped under 1200`).toBeLessThan(1200);
    }
  });
});
