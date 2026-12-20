import type { SceneNode } from '@motion-studio/core';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { sceneElement } from './GeneratedClip';

it('scopes local gradients to each instance, including references in styles', () => {
  const tree: SceneNode = {
    type: 'svg',
    props: {},
    children: [
      { type: 'linearGradient', props: { id: 'paint', href: '#base' }, children: [] },
      { type: 'rect', props: { fill: 'url(#paint)', style: { stroke: 'url(#base)' } }, children: [] },
      { type: 'text', props: {}, children: ['<script>'] },
    ],
  };
  for (const namespace of ['left-', 'right-']) {
    const svg = renderToStaticMarkup(sceneElement(tree, {}, namespace));
    expect(svg).toContain(`id="${namespace}paint"`);
    expect(svg).toContain(`href="#${namespace}base"`);
    expect(svg).toContain(`fill="url(#${namespace}paint)"`);
    expect(svg).toContain(`stroke:url(#${namespace}base)`);
    expect(svg).toContain('&lt;script&gt;');
  }
});
it('resolves images only against own project asset entries', () => {
  const tree: SceneNode = { type: 'img', props: { src: 'asset:ast_1' }, children: [] };
  const image = sceneElement(tree, { ast_1: 'blob:example' }, 'clip-');
  expect(isValidElement(image) && image.props).toMatchObject({ src: 'blob:example' });
  expect(() => sceneElement(tree, Object.create({ ast_1: 'blob:other' }), 'clip-')).toThrow();
});
it('scopes SVG filter, mask, clipPath, use and maps mixBlendMode to style', () => {
  const tree: SceneNode = {
    type: 'svg',
    props: { viewBox: '0 0 100 100' },
    children: [
      {
        type: 'defs',
        props: {},
        children: [
          {
            type: 'filter',
            props: { id: 'glow' },
            children: [{ type: 'feGaussianBlur', props: { stdDeviation: '4' }, children: [] }],
          },
          { type: 'mask', props: { id: 'm1' }, children: [] },
          { type: 'clipPath', props: { id: 'c1' }, children: [] },
          { type: 'symbol', props: { id: 'sym' }, children: [] },
        ],
      },
      {
        type: 'g',
        props: { filter: 'url(#glow)', mask: 'url(#m1)', clipPath: 'url(#c1)', mixBlendMode: 'screen' },
        children: [{ type: 'use', props: { href: '#sym' }, children: [] }],
      },
    ],
  };
  const svg = renderToStaticMarkup(sceneElement(tree, {}, 'ns-'));
  expect(svg).toContain('id="ns-glow"');
  expect(svg).toContain('filter="url(#ns-glow)"');
  expect(svg).toContain('mask="url(#ns-m1)"');
  expect(svg).toContain('clip-path="url(#ns-c1)"');
  expect(svg).toContain('mix-blend-mode:screen');
  expect(svg).toContain('href="#ns-sym"');
  // style.mixBlendMode wins over the SVG presentation attribute
  const override = renderToStaticMarkup(
    sceneElement(
      { type: 'g', props: { mixBlendMode: 'screen', style: { mixBlendMode: 'multiply' } }, children: [] },
      {},
      'ns-',
    ),
  );
  expect(override).toContain('mix-blend-mode:multiply');
});
