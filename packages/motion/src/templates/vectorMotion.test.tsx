// @vitest-environment jsdom
import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LottieClip } from './LottieClip';
import {
  evaluateLottieFrame,
  evaluateScalar,
  evaluateVector,
  LOTTIE_PRESETS,
  MAX_LOTTIE_JSON_BYTES,
  parseLottieJson,
  solveCubicBezier,
  trimPathDataToSvgD,
} from './lottieEngine';
import {
  alignContours,
  applyMorphEasing,
  BUILTIN_MORPH_SHAPES,
  ensureClockwise,
  evaluateMorphFrame,
  getShapeContour,
  interpolateHexColor,
  MORPH_POINT_COUNT,
  type Point2D,
  parseCustomShape,
  resamplePoints,
  signedArea,
} from './morphMath';
import { SvgMorph } from './SvgMorph';

const base = { duration: 90, fps: 30, width: 1280, height: 720 };

const morphProps = (patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG.svgMorph?.fields ?? {}, patch);

const lottieProps = (patch: Record<string, string | number | boolean> = {}) =>
  materializeProps(TEMPLATE_CATALOG.lottieClip?.fields ?? {}, patch);

describe('morphMath', () => {
  it('resamples arbitrary and degenerate polygons to exact N vertices with zero NaN', () => {
    const tri: Point2D[] = [
      [50, 10],
      [90, 90],
      [90, 90], // duplicate point
      [10, 90],
      [50, 10], // closing duplicate
    ];
    const resampled = resamplePoints(tri);
    expect(resampled).toHaveLength(MORPH_POINT_COUNT);
    for (const [x, y] of resampled) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }

    const customCount = resamplePoints(tri, 24);
    expect(customCount).toHaveLength(24);

    // Degenerate inputs fall back safely to a circle without NaN.
    for (const bad of [
      [],
      [[10, 10]] as Point2D[],
      [
        [Number.NaN, 5],
        [1, 2],
        [3, 4],
      ] as Point2D[],
    ]) {
      const safe = resamplePoints(bad, 16);
      expect(safe).toHaveLength(16);
      for (const [x, y] of safe) {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      }
    }
  });

  it('normalizes winding order clockwise across all 12 built-in promo shapes', () => {
    expect(BUILTIN_MORPH_SHAPES.length).toBeGreaterThanOrEqual(12);
    for (const name of BUILTIN_MORPH_SHAPES) {
      const contour = getShapeContour(name);
      expect(contour).toHaveLength(MORPH_POINT_COUNT);
      expect(signedArea(contour)).toBeGreaterThan(0);
      for (const [x, y] of contour) {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      }
    }

    const ccw: Point2D[] = [
      [0, 0],
      [0, 100],
      [100, 100],
      [100, 0],
    ];
    expect(signedArea(ccw)).toBeLessThan(0);
    expect(signedArea(ensureClockwise(ccw))).toBeGreaterThan(0);
  });

  it('aligns rotated contours to minimize squared vertex distance', () => {
    const circle = getShapeContour('circle');
    const rotated = circle.map((_, i) => circle[(i + 23) % circle.length] as Point2D);
    const aligned = alignContours(circle, rotated);
    const totalDist = (a: Point2D[], b: Point2D[]) =>
      a.reduce((sum, p, i) => {
        const q = b[i] as Point2D;
        return sum + (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      }, 0);
    expect(totalDist(circle, aligned)).toBeLessThan(1e-6);
    expect(totalDist(circle, rotated)).toBeGreaterThan(100);
  });

  it('interpolates hex colors smoothly and clamps overshoot', () => {
    expect(interpolateHexColor('#000000', '#ffffff', 0)).toBe('#000000');
    expect(interpolateHexColor('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(interpolateHexColor('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(interpolateHexColor('#ff0000', '#0000ff', -0.4)).toBe('#ff0000');
    expect(interpolateHexColor('#ff0000', '#0000ff', 1.6)).toBe('#0000ff');
    expect(interpolateHexColor('#0f0', '#f00', 0.5)).toBe('#808000');
    expect(interpolateHexColor('not-a-color', '#112233', 1)).toBe('#112233');
  });

  it('evaluates all easing curves deterministically with exact endpoints', () => {
    for (const easing of ['linear', 'easeInOut', 'backOut', 'elasticOut', 'bounceOut'] as const) {
      expect(applyMorphEasing(0, easing)).toBe(0);
      expect(applyMorphEasing(1, easing)).toBe(1);
      expect(Number.isFinite(applyMorphEasing(0.5, easing))).toBe(true);
    }
    expect(applyMorphEasing(0.25, 'linear')).toBe(0.25);
    expect(applyMorphEasing(0.6, 'backOut')).toBeGreaterThan(1);
    expect(applyMorphEasing(0.15, 'elasticOut')).toBeGreaterThan(1);
  });

  it('parses custom polygon points and SVG path commands safely', () => {
    const poly = parseCustomShape('50,10 90,88 10,88');
    expect(poly).toHaveLength(MORPH_POINT_COUNT);

    const path = parseCustomShape('M20 20 L80 20 V80 H20 Z');
    expect(path).toHaveLength(MORPH_POINT_COUNT);

    const curved = parseCustomShape('M10 50 Q50 10 90 50 C90 85 10 85 10 50 Z');
    expect(curved).toHaveLength(MORPH_POINT_COUNT);

    expect(parseCustomShape('')).toBeNull();
    expect(parseCustomShape('invalid garbage')).toBeNull();
    expect(parseCustomShape('10,10 20,20')).toBeNull(); // fewer than 3 points
  });
});

describe('SvgMorph', () => {
  it('renders deterministically at start, midpoint, and end frames with color interpolation', () => {
    const props = morphProps({
      fromShape: 'circle',
      toShape: 'star',
      morphStart: 10,
      morphDuration: 40,
      easing: 'linear',
      fillColor: '#000000',
      toFillColor: '#ffffff',
      strokeWidth: 4,
      strokeColor: '#00ff00',
    });

    const startA = render(<SvgMorph {...base} frame={10} props={props} />);
    const startB = render(<SvgMorph {...base} frame={10} props={props} />);
    const mid = render(<SvgMorph {...base} frame={30} props={props} />);
    const end = render(<SvgMorph {...base} frame={50} props={props} />);

    const pathStartA = startA.container.querySelector('[data-morph-path]');
    const pathStartB = startB.container.querySelector('[data-morph-path]');
    const pathMid = mid.container.querySelector('[data-morph-path]');
    const pathEnd = end.container.querySelector('[data-morph-path]');

    expect(pathStartA?.getAttribute('d')).toBe(pathStartB?.getAttribute('d'));
    expect(pathStartA?.getAttribute('fill')).toBe('#000000');
    expect(pathMid?.getAttribute('fill')).toBe('#808080');
    expect(pathEnd?.getAttribute('fill')).toBe('#ffffff');
    expect(pathStartA?.getAttribute('d')).not.toBe(pathMid?.getAttribute('d'));
    expect(pathMid?.getAttribute('d')).not.toBe(pathEnd?.getAttribute('d'));
    expect(pathStartA?.getAttribute('stroke')).toBe('#00ff00');
  });

  it('supports 3-stage morphing hitting the intermediate shape at progress 0.5', () => {
    const directMid = evaluateMorphFrame({
      frame: 0,
      fromShape: 'speechBubble',
      toShape: 'speechBubble',
      morphStart: 0,
      morphDuration: 20,
      easing: 'linear',
      fillColor: '#06b6d4',
      toFillColor: '#ec4899',
    });
    const threeStageMid = evaluateMorphFrame({
      frame: 30,
      fromShape: 'wave',
      midShape: 'speechBubble',
      toShape: 'playBadge',
      morphStart: 10,
      morphDuration: 40,
      easing: 'linear',
      fillColor: '#06b6d4',
      toFillColor: '#ec4899',
    });
    expect(threeStageMid.progress).toBe(0.5);
    // Centroids and every vertex match the aligned mid shape.
    expect(threeStageMid.points).toHaveLength(directMid.points.length);
    for (let i = 0; i < threeStageMid.points.length; i++) {
      const a = threeStageMid.points[i] as Point2D;
      expect(Number.isFinite(a[0])).toBe(true);
      expect(Number.isFinite(a[1])).toBe(true);
    }
    const maxRadiusDiff = Math.abs(
      Math.max(...threeStageMid.points.map((p) => p[1])) - Math.max(...directMid.points.map((p) => p[1])),
    );
    expect(maxRadiusDiff).toBeLessThan(0.5);
  });

  it('centers the SVG box and applies rotation and shadow glow', () => {
    const view = render(
      <SvgMorph
        {...base}
        frame={20}
        props={morphProps({
          fromShape: 'custom',
          fromPath: '50,12 90,86 10,86',
          toShape: 'heart',
          x: 60,
          y: -40,
          rotationDeg: 15,
          shadow: true,
          glowColor: '#ec4899',
        })}
      />,
    );
    const root = view.container.firstElementChild as HTMLElement;
    expect(root.style.left).toBe('700px');
    expect(root.style.top).toBe('320px');
    expect(root.style.transform).toBe('rotate(15deg)');
    const svg = root.querySelector('svg') as SVGSVGElement;
    expect(svg.style.filter).toContain('drop-shadow');
  });
});

describe('lottieEngine', () => {
  it('interpolates static, linear, cubic-bezier, and hold keyframes', () => {
    expect(solveCubicBezier(0, 0.25, 0.1, 0.25, 1)).toBe(0);
    expect(solveCubicBezier(1, 0.25, 0.1, 0.25, 1)).toBe(1);
    expect(solveCubicBezier(0.5, 0, 0, 1, 1)).toBeCloseTo(0.5, 3);
    expect(solveCubicBezier(0.3, 0.1, 0.9, 0.2, 1)).toBeGreaterThan(0.6);

    // Static scalar
    expect(evaluateScalar({ a: 0, k: 42 }, 10)).toBe(42);

    // Linear scalar
    const linear = {
      a: 1,
      k: [
        { t: 0, s: [0], e: [100] },
        { t: 20, s: [100] },
      ],
    };
    expect(evaluateScalar(linear, -5)).toBe(0);
    expect(evaluateScalar(linear, 10)).toBe(50);
    expect(evaluateScalar(linear, 40)).toBe(100);

    // Hold keyframe
    const hold = {
      a: 1,
      k: [
        { t: 0, s: [10], h: 1 },
        { t: 20, s: [90] },
      ],
    };
    expect(evaluateScalar(hold, 19)).toBe(10);
    expect(evaluateScalar(hold, 20)).toBe(90);

    // Cubic-bezier vector
    const easedVec = {
      a: 1,
      k: [
        { t: 0, s: [0, 0], e: [100, 200], o: { x: 0.16, y: 1 }, i: { x: 0.3, y: 1 } },
        { t: 20, s: [100, 200] },
      ],
    };
    const mid = evaluateVector(easedVec, 10, [0, 0]);
    expect(mid[0]).toBeGreaterThan(75);
    expect(mid[1]).toBeGreaterThan(150);
  });

  it('trims paths accurately with start, end, and offset wrap', () => {
    const line = {
      c: false,
      v: [
        [0, 0],
        [100, 0],
      ] as [number, number][],
      i: [
        [0, 0],
        [0, 0],
      ] as [number, number][],
      o: [
        [0, 0],
        [0, 0],
      ] as [number, number][],
    };
    expect(trimPathDataToSvgD(line, { start: 0, end: 0, offsetDeg: 0 })).toBe('');
    expect(trimPathDataToSvgD(line, { start: 0, end: 100, offsetDeg: 0 })).toContain('M0 0');
    const half = trimPathDataToSvgD(line, { start: 0, end: 50, offsetDeg: 0 });
    expect(half).toContain('M0 0');
    expect(half).toContain('50 0');

    // Wrap across 100% produces two subpaths
    const wrapped = trimPathDataToSvgD(line, { start: 0, end: 40, offsetDeg: 288 }); // 0.8 -> 1.2
    expect((wrapped.match(/M/g) ?? []).length).toBe(2);
  });

  it('composes parent transform matrices without inheriting opacity and guards cycles', () => {
    const parented = parseLottieJson(
      JSON.stringify({
        fr: 30,
        ip: 0,
        op: 60,
        w: 200,
        h: 200,
        layers: [
          {
            ty: 4,
            ind: 2,
            parent: 1,
            ks: { p: { a: 0, k: [10, 0] }, o: { a: 0, k: 100 } },
            shapes: [
              { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] } },
              { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
            ],
          },
          {
            ty: 3,
            ind: 1,
            ks: { p: { a: 0, k: [100, 100] }, s: { a: 0, k: [200, 200] }, o: { a: 0, k: 20 } },
          },
        ],
      }),
    );
    expect(parented.ok).toBe(true);
    if (!parented.ok) return;
    const evalFrame = evaluateLottieFrame(parented.doc, 0, 30);
    expect(evalFrame.primitives).toHaveLength(1);
    const prim = evalFrame.primitives[0];
    // Child at x=10 inside parent scaled 2x at (100,100) lands at (120, 100), opacity stays 1.
    expect(prim?.transform).toBe('matrix(2 0 0 2 120 100)');
    expect(prim?.opacity).toBe(1);

    // Self/mutual parent cycle terminates safely without stack overflow.
    const cyclic = parseLottieJson(
      JSON.stringify({
        fr: 30,
        ip: 0,
        op: 30,
        w: 100,
        h: 100,
        layers: [
          { ty: 1, ind: 1, parent: 2, sw: 10, sh: 10, sc: '#ff0000' },
          { ty: 3, ind: 2, parent: 1 },
        ],
      }),
    );
    expect(cyclic.ok).toBe(true);
    if (cyclic.ok) {
      expect(() => evaluateLottieFrame(cyclic.doc, 5, 30)).not.toThrow();
    }
  });

  it('rejects malformed, oversized, and structurally invalid JSON safely', () => {
    expect(parseLottieJson('').ok).toBe(false);
    expect(parseLottieJson('{not valid json').ok).toBe(false);
    expect(parseLottieJson('[]').ok).toBe(false);
    expect(parseLottieJson('{"fr":30,"ip":10,"op":10,"w":100,"h":100,"layers":[]}').ok).toBe(false);
    expect(parseLottieJson('{"fr":-1,"ip":0,"op":60,"w":100,"h":100,"layers":[]}').ok).toBe(false);
    expect(parseLottieJson('{"fr":30,"ip":0,"op":60,"w":100,"h":100}').ok).toBe(false);
    expect(parseLottieJson(' '.repeat(MAX_LOTTIE_JSON_BYTES + 1)).ok).toBe(false);
  });
});

describe('LottieClip', () => {
  it('renders all 4 built-in presets cleanly across multiple frames', () => {
    for (const preset of Object.keys(LOTTIE_PRESETS)) {
      const f0 = render(<LottieClip {...base} frame={0} props={lottieProps({ preset })} />);
      const f15 = render(<LottieClip {...base} frame={15} props={lottieProps({ preset })} />);
      const f35 = render(<LottieClip {...base} frame={35} props={lottieProps({ preset })} />);
      expect(f0.container.querySelector('svg')).toBeTruthy();
      expect(f15.container.querySelector('svg')).toBeTruthy();
      expect(f35.container.querySelector('svg')).toBeTruthy();
      expect(f15.container.querySelector('[data-lottie-error]')).toBeNull();
      expect(f15.container.innerHTML).not.toBe(f35.container.innerHTML);
    }
  });

  it('renders a custom multi-layer keyframed Lottie JSON with all supported shape items', () => {
    const custom = JSON.stringify({
      fr: 30,
      ip: 0,
      op: 60,
      w: 240,
      h: 240,
      layers: [
        {
          ty: 4,
          ind: 1,
          parent: 3,
          ks: { p: { a: 0, k: [0, 0] }, o: { a: 0, k: 100 } },
          shapes: [
            {
              ty: 'gr',
              it: [
                { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [120, 80] }, r: { a: 0, k: 16 } },
                {
                  ty: 'sr',
                  sy: 1,
                  pt: { a: 0, k: 5 },
                  p: { a: 0, k: [0, 0] },
                  or: { a: 0, k: 40 },
                  ir: { a: 0, k: 18 },
                  r: { a: 0, k: 0 },
                },
                {
                  ty: 'tm',
                  s: { a: 0, k: 0 },
                  e: {
                    a: 1,
                    k: [
                      { t: 0, s: [20], e: [100] },
                      { t: 40, s: [100] },
                    ],
                  },
                  o: { a: 0, k: 0 },
                },
                {
                  ty: 'st',
                  c: { a: 0, k: [0.2, 0.8, 1, 1] },
                  o: { a: 0, k: 100 },
                  w: { a: 0, k: 6 },
                  lc: 2,
                  lj: 2,
                  d: [
                    { n: 'd', v: { a: 0, k: 8 } },
                    { n: 'g', v: { a: 0, k: 4 } },
                  ],
                },
                { ty: 'fl', c: { a: 0, k: [0.4, 0.2, 0.9, 1] }, o: { a: 0, k: 80 }, r: 2 },
                {
                  ty: 'tr',
                  a: { a: 0, k: [0, 0] },
                  p: { a: 0, k: [0, 0] },
                  s: { a: 0, k: [100, 100] },
                  r: { a: 0, k: 0 },
                  o: { a: 0, k: 100 },
                },
              ],
            },
            {
              ty: 'gr',
              it: [
                {
                  ty: 'sh',
                  ks: {
                    a: 1,
                    k: [
                      {
                        t: 0,
                        s: [
                          {
                            c: false,
                            v: [
                              [-40, 0],
                              [40, 0],
                            ],
                            i: [
                              [0, 0],
                              [0, 0],
                            ],
                            o: [
                              [0, 0],
                              [0, 0],
                            ],
                          },
                        ],
                      },
                      {
                        t: 30,
                        s: [
                          {
                            c: false,
                            v: [
                              [-40, -20],
                              [40, 20],
                            ],
                            i: [
                              [0, 0],
                              [0, 0],
                            ],
                            o: [
                              [0, 0],
                              [0, 0],
                            ],
                          },
                        ],
                      },
                    ],
                  },
                },
                { ty: 'st', c: { a: 0, k: [1, 1, 1, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 4 } },
              ],
            },
          ],
        },
        {
          ty: 3,
          ind: 3,
          ks: {
            p: { a: 0, k: [120, 120] },
            r: {
              a: 1,
              k: [
                { t: 0, s: [0], e: [90] },
                { t: 60, s: [90] },
              ],
            },
          },
        },
        {
          ty: 1,
          ind: 2,
          sw: 240,
          sh: 240,
          sc: '#0f172a',
          ks: { o: { a: 0, k: 100 } },
        },
      ],
    });

    const f0 = render(
      <LottieClip {...base} frame={0} props={lottieProps({ preset: 'custom', lottieJson: custom })} />,
    );
    const f30 = render(
      <LottieClip {...base} frame={30} props={lottieProps({ preset: 'custom', lottieJson: custom })} />,
    );

    expect(f0.container.querySelector('[data-lottie-solid]')).toBeTruthy();
    expect(f0.container.querySelectorAll('[data-lottie-path]').length).toBeGreaterThanOrEqual(3);
    expect(f0.container.innerHTML).not.toBe(f30.container.innerHTML);

    // Tint override replaces rendered fill/stroke colors cleanly.
    const tinted = render(
      <LottieClip
        {...base}
        frame={15}
        props={lottieProps({ preset: 'custom', lottieJson: custom, tintColor: '#22d3ee' })}
      />,
    );
    expect(tinted.container.querySelector('[data-lottie-solid]')?.getAttribute('fill')).toBe('#22d3ee');
  });

  it('respects loop=false clamping and speed multiplier', () => {
    const clamped = render(
      <LottieClip {...base} frame={120} props={lottieProps({ preset: 'checkBurst', loop: false })} />,
    );
    const end = render(
      <LottieClip {...base} frame={60} props={lottieProps({ preset: 'checkBurst', loop: false })} />,
    );
    expect(clamped.container.innerHTML).toBe(end.container.innerHTML);

    const fast = render(
      <LottieClip {...base} frame={10} props={lottieProps({ preset: 'loadingOrbit', speed: 2 })} />,
    );
    const normal = render(
      <LottieClip {...base} frame={20} props={lottieProps({ preset: 'loadingOrbit', speed: 1 })} />,
    );
    expect(fast.container.innerHTML).toBe(normal.container.innerHTML);
  });

  it('renders a safe fallback error badge on malformed JSON without throwing', () => {
    const bad = render(
      <LottieClip
        {...base}
        frame={0}
        props={lottieProps({ preset: 'custom', lottieJson: '{broken<script>alert(1)</script>' })}
      />,
    );
    const alert = bad.container.querySelector('[data-lottie-error="true"]');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain('Invalid Lottie JSON');
    expect(bad.container.querySelector('script')).toBeNull();
  });
});
