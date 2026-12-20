import { expect, it } from 'vitest';
import { validateSceneTree } from './validate';

const div = (style: Record<string, string | number>) => ({ type: 'div', props: { style }, children: [] });

it('keeps numeric spacing valid after the multi-value grammar (regression from #40)', () => {
  for (const key of ['padding', 'margin', 'inset'])
    for (const value of [6, 0, '6px', '4px 14px', '1px 2px 3px 4px'])
      expect(validateSceneTree(div({ position: 'absolute', [key]: value })).ok, `${key}: ${value}`).toBe(
        true,
      );
  for (const value of ['1px 2px 3px 4px 5px', 'calc(1px)', 'url(x)', Number.NaN, 1e9])
    expect(validateSceneTree(div({ padding: value })).ok, `padding: ${value}`).toBe(false);
});

it('allows safe semantic HTML tags and forbids children on void elements', () => {
  for (const tag of [
    'b',
    'strong',
    'em',
    'i',
    'small',
    'mark',
    'p',
    'h1',
    'h2',
    'h3',
    'ul',
    'ol',
    'li',
    'section',
    'header',
    'footer',
    'article',
  ]) {
    expect(
      validateSceneTree({ type: tag, props: { style: { color: 'white' } }, children: ['hello'] }).ok,
      tag,
    ).toBe(true);
    // Semantic HTML tags must not accept SVG presentation attributes.
    expect(validateSceneTree({ type: tag, props: { fill: '#fff' }, children: [] }).ok, `${tag} fill`).toBe(
      false,
    );
  }
  for (const voidTag of ['br', 'hr', 'img']) {
    const props = voidTag === 'img' ? { src: 'asset:ast_1' } : {};
    expect(validateSceneTree({ type: voidTag, props, children: [] }).ok, `${voidTag} empty`).toBe(true);
    const bad = validateSceneTree({ type: voidTag, props, children: ['nope'] });
    expect(bad.ok, `${voidTag} with child`).toBe(false);
    if (!bad.ok) expect(bad.error.message).toContain(`${voidTag} cannot have children`);
  }
});

it('allows complex linear, radial, conic, repeating and layered gradients', () => {
  for (const value of [
    'none',
    'linear-gradient(135deg, #0a0a0f 0%, #1a1a2e 100%)',
    'linear-gradient(to bottom right, rebeccapurple, coral)',
    'linear-gradient(0.25turn, rgba(255, 255, 255, 0.2), transparent 60%)',
    'radial-gradient(circle at 30% 40%, rgba(99, 102, 241, 0.5) 0%, transparent 70%)',
    'radial-gradient(ellipse farthest-corner at center, #fff 0%, #000 100%)',
    'radial-gradient(closest-side at top left, crimson, transparent)',
    'radial-gradient(circle 200px at right 20px bottom 10px, hsla(210, 100%, 60%, 0.4), transparent)',
    'conic-gradient(from 45deg at 50% 50%, #f00, #0f0, #00f, #f00)',
    'conic-gradient(from 0deg, #ff0 0deg 90deg, #0ff 90deg 180deg, transparent 180deg)',
    'conic-gradient(at center, rgba(255,255,255,0.4) 0%, transparent 50%)',
    'repeating-linear-gradient(45deg, rgba(255,255,255,0.05) 0px, rgba(255,255,255,0.05) 1px, transparent 1px, transparent 12px)',
    'repeating-radial-gradient(circle at 50% 50%, #fff 0px, #fff 2px, transparent 2px, transparent 20px)',
    'repeating-conic-gradient(from 0deg, #fff 0deg 15deg, transparent 15deg 30deg)',
    'radial-gradient(circle at 20% 20%, rgba(99,102,241,0.35), transparent 55%), radial-gradient(circle at 80% 80%, rgba(236,72,153,0.28), transparent 50%), linear-gradient(180deg, #09090b, #18181b)',
    'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.15), transparent 60%), #0a0a0f',
  ]) {
    expect(validateSceneTree(div({ background: value })).ok, value).toBe(true);
  }

  // Up to 6 layers allowed on backgroundImage; 7 rejected.
  const layer = 'linear-gradient(0deg, #000, #fff)';
  expect(validateSceneTree(div({ backgroundImage: Array(6).fill(layer).join(', ') })).ok).toBe(true);
  expect(validateSceneTree(div({ backgroundImage: Array(7).fill(layer).join(', ') })).ok).toBe(false);
  // Trailing plain color allowed on background, not on backgroundImage.
  expect(validateSceneTree(div({ backgroundImage: `${layer}, #000` })).ok).toBe(false);
});

it('allows multi-layer shadows, backdropFilter, blur up to 100px, and drop-shadow with rgba', () => {
  expect(
    validateSceneTree(
      div({
        boxShadow:
          'inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 4px 12px rgba(0, 0, 0, 0.3), 0 12px 32px rgba(99, 102, 241, 0.35), 0 0 0 1px rgba(255,255,255,0.08), 0 2px 4px hsla(0,0%,0%,0.2), 0 20px 60px #000',
        textShadow: '0 1px 2px rgba(0,0,0,0.6), 0 4px 16px rgba(99,102,241,0.5), 0 0 32px #fff, 0 2px 0 #000',
      }),
    ).ok,
  ).toBe(true);
  // 7 box shadows rejected; 5 text shadows rejected; textShadow rejects inset and spread.
  const s = '0 2px 4px #000';
  expect(validateSceneTree(div({ boxShadow: Array(7).fill(s).join(', ') })).ok).toBe(false);
  expect(validateSceneTree(div({ textShadow: Array(5).fill(s).join(', ') })).ok).toBe(false);
  expect(validateSceneTree(div({ textShadow: 'inset 0 2px 4px #000' })).ok).toBe(false);
  expect(validateSceneTree(div({ textShadow: '0 2px 4px 2px #000' })).ok).toBe(false);

  for (const prop of ['backdropFilter', 'WebkitBackdropFilter']) {
    expect(
      validateSceneTree(
        div({
          [prop]:
            'blur(24px) saturate(180%) brightness(1.1) contrast(1.05) grayscale(0.1) sepia(10%) invert(0) hue-rotate(15deg)',
        }),
      ).ok,
      prop,
    ).toBe(true);
    expect(validateSceneTree(div({ [prop]: 'blur(100px)' })).ok, `${prop} 100px`).toBe(true);
    expect(validateSceneTree(div({ [prop]: 'blur(101px)' })).ok, `${prop} 101px`).toBe(false);
    expect(validateSceneTree(div({ [prop]: 'url(#x)' })).ok, `${prop} url`).toBe(false);
    expect(validateSceneTree(div({ [prop]: 'drop-shadow(0 2px 4px #000)' })).ok, `${prop} drop-shadow`).toBe(
      false,
    );
  }

  expect(
    validateSceneTree(div({ filter: 'blur(80px) drop-shadow(0 8px 24px rgba(0, 0, 0, 0.45))' })).ok,
  ).toBe(true);
  expect(validateSceneTree(div({ filter: 'url(#glow)' })).ok).toBe(true);
  expect(validateSceneTree(div({ filter: 'blur(101px)' })).ok).toBe(false);
});

it('allows gradient text clipping, masks, blend modes, grid, typography, outline, and 3D transforms', () => {
  const result = validateSceneTree(
    div({
      background: 'linear-gradient(90deg, #a78bfa, #ec4899)',
      backgroundClip: 'text',
      WebkitBackgroundClip: 'text',
      WebkitTextFillColor: 'transparent',
      backgroundSize: '200% auto, cover',
      backgroundPosition: 'top left, center',
      backgroundRepeat: 'no-repeat, repeat-x',
      maskImage: 'linear-gradient(to bottom, #000 60%, transparent 100%)',
      WebkitMaskImage: 'radial-gradient(circle at center, #000, transparent)',
      maskSize: 'contain',
      maskRepeat: 'no-repeat',
      maskPosition: '50% 50%',
      mask: 'url(#fadeMask)',
      clipPath: 'circle(50% at 50% 50%)',
      mixBlendMode: 'color-dodge',
      outline: '2px solid rgba(255, 255, 255, 0.3)',
      outlineOffset: '4px',
      border: '1px solid rgba(255, 255, 255, 0.15)',
      textOverflow: 'ellipsis',
      overflowWrap: 'anywhere',
      wordBreak: 'break-word',
      verticalAlign: 'middle',
      justifySelf: 'center',
      alignContent: 'space-between',
      justifyItems: 'stretch',
      placeItems: 'center stretch',
      placeContent: 'center',
      gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr)) 120px',
      gridTemplateRows: 'auto minmax(100px, 2fr)',
      gridColumn: '1 / span 2',
      gridRow: '2 / 4',
      WebkitFontSmoothing: 'antialiased',
      transform:
        'perspective(900px) translate3d(10px, 2rem, 0) rotate3d(1, 0, 0, 0.25turn) rotate(1.5rad) skewX(5deg) scale3d(1.1, 1.1, 1)',
    }),
  );
  expect(result.ok, result.ok ? '' : result.error.message).toBe(true);
  expect(validateSceneTree(div({ clipPath: 'url(#myClip)' })).ok).toBe(true);
  expect(validateSceneTree(div({ width: '50vw', height: '100vh', fontSize: '2.5rem', gap: '1em' })).ok).toBe(
    true,
  );
  expect(validateSceneTree(div({ mixBlendMode: 'luminosity' })).ok).toBe(true);
  expect(validateSceneTree(div({ mixBlendMode: 'plus-lighter' })).ok).toBe(false);
});

it('allows SVG filter, mask, clipPath, pattern, symbol, and internal use references', () => {
  const tree = {
    type: 'svg',
    props: { width: 400, height: 400, viewBox: '0 0 400 400' },
    children: [
      {
        type: 'defs',
        props: {},
        children: [
          {
            type: 'filter',
            props: {
              id: 'glow',
              x: '-20%',
              y: '-20%',
              width: '140%',
              height: '140%',
              filterUnits: 'objectBoundingBox',
              primitiveUnits: 'userSpaceOnUse',
            },
            children: [
              {
                type: 'feGaussianBlur',
                props: { in: 'SourceGraphic', stdDeviation: '6 3', result: 'blur' },
                children: [],
              },
              {
                type: 'feDropShadow',
                props: { dx: 0, dy: 4, stdDeviation: 8, floodColor: 'rgba(0,0,0,0.4)', floodOpacity: 0.7 },
                children: [],
              },
              {
                type: 'feColorMatrix',
                props: {
                  in: 'blur',
                  type: 'matrix',
                  values: '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 18 -7',
                  result: 'goo',
                },
                children: [],
              },
              { type: 'feOffset', props: { in: 'goo', dx: 2, dy: 2, result: 'off' }, children: [] },
              {
                type: 'feBlend',
                props: { in: 'SourceGraphic', in2: 'off', mode: 'screen', result: 'blended' },
                children: [],
              },
              {
                type: 'feComposite',
                props: {
                  in: 'blended',
                  in2: 'SourceAlpha',
                  operator: 'arithmetic',
                  k1: 0,
                  k2: 1,
                  k3: 1,
                  k4: 0,
                },
                children: [],
              },
              {
                type: 'feTurbulence',
                props: {
                  type: 'fractalNoise',
                  baseFrequency: '0.02 0.05',
                  numOctaves: 3,
                  seed: 7,
                  stitchTiles: 'stitch',
                  result: 'noise',
                },
                children: [],
              },
              {
                type: 'feDisplacementMap',
                props: {
                  in: 'SourceGraphic',
                  in2: 'noise',
                  scale: 12,
                  xChannelSelector: 'R',
                  yChannelSelector: 'G',
                },
                children: [],
              },
              { type: 'feMorphology', props: { operator: 'dilate', radius: '1.5 2' }, children: [] },
              {
                type: 'feFlood',
                props: { floodColor: 'indigo', floodOpacity: 0.5, result: 'flood' },
                children: [],
              },
              {
                type: 'feMerge',
                props: {},
                children: [
                  { type: 'feMergeNode', props: { in: 'flood' }, children: [] },
                  { type: 'feMergeNode', props: { in: 'SourceGraphic' }, children: [] },
                ],
              },
            ],
          },
          {
            type: 'mask',
            props: {
              id: 'm1',
              x: 0,
              y: 0,
              width: 400,
              height: 400,
              maskUnits: 'userSpaceOnUse',
              maskContentUnits: 'userSpaceOnUse',
            },
            children: [
              { type: 'rect', props: { x: 0, y: 0, width: 400, height: 400, fill: 'white' }, children: [] },
            ],
          },
          {
            type: 'clipPath',
            props: { id: 'c1', clipPathUnits: 'userSpaceOnUse' },
            children: [{ type: 'circle', props: { cx: 200, cy: 200, r: 150 }, children: [] }],
          },
          {
            type: 'pattern',
            props: {
              id: 'p1',
              width: 20,
              height: 20,
              patternUnits: 'userSpaceOnUse',
              patternContentUnits: 'userSpaceOnUse',
              patternTransform: 'rotate(45)',
            },
            children: [{ type: 'circle', props: { cx: 10, cy: 10, r: 2, fill: '#fff' }, children: [] }],
          },
          {
            type: 'symbol',
            props: { id: 'star', viewBox: '0 0 24 24' },
            children: [
              {
                type: 'polygon',
                props: { points: '12,2 15,9 22,9 16,14 18,21 12,17 6,21 8,14 2,9 9,9' },
                children: [],
              },
            ],
          },
        ],
      },
      {
        type: 'g',
        props: {
          id: 'layer',
          clipPath: 'url(#c1)',
          mask: 'url(#m1)',
          filter: 'url(#glow)',
          mixBlendMode: 'screen',
        },
        children: [
          { type: 'rect', props: { x: 0, y: 0, width: 400, height: 400, fill: 'url(#p1)' }, children: [] },
          { type: 'use', props: { href: '#star', x: 50, y: 50, width: 48, height: 48 }, children: [] },
          { type: 'use', props: { xlinkHref: '#star', x: 120, y: 50, width: 48, height: 48 }, children: [] },
          {
            type: 'use',
            props: { 'xlink:href': '#star', x: 190, y: 50, width: 48, height: 48 },
            children: [],
          },
        ],
      },
    ],
  };
  expect(validateSceneTree(tree).ok).toBe(true);
});

it('returns helpful error messages with hints on invalid styles and properties', () => {
  const badBg = validateSceneTree(div({ background: 'url(https://example.com/a.png)' }));
  expect(badBg.ok).toBe(false);
  if (!badBg.ok) {
    expect(badBg.error.message).toContain('style.background');
    expect(badBg.error.message).toContain('no url()');
  }
  const badHref = validateSceneTree({
    type: 'use',
    props: { href: 'https://example.com/x.svg#a' },
    children: [],
  });
  expect(badHref.ok).toBe(false);
  if (!badHref.ok) {
    expect(badHref.error.message).toContain('property href');
    expect(badHref.error.message).toContain('#id');
  }
  const badProp = validateSceneTree(div({ bogusProperty: 'x' }));
  expect(badProp.ok).toBe(false);
  if (!badProp.ok) {
    expect(badProp.error.message).toContain('unsupported CSS property');
  }
});
