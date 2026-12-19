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
