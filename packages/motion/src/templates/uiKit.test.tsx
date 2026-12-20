import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Icon, iconEnter } from './Icon';
import { AVATAR_COLORS, avatarColor, highlightAmount, panelEnter, rowReveal, UiPanel } from './UiPanel';

const base = { duration: 120, fps: 30, width: 1280, height: 720 };

function panelHtml(frame: number, patch: Record<string, string | number | boolean> = {}) {
  const fields = TEMPLATE_CATALOG.uiPanel?.fields ?? {};
  return renderToStaticMarkup(
    <UiPanel
      {...base}
      frame={frame}
      props={materializeProps(fields, patch) as Record<string, string | number | boolean>}
    />,
  );
}

function iconHtml(frame: number, patch: Record<string, string | number | boolean> = {}) {
  const fields = TEMPLATE_CATALOG.icon?.fields ?? {};
  return renderToStaticMarkup(
    <Icon
      {...base}
      frame={frame}
      props={materializeProps(fields, patch) as Record<string, string | number | boolean>}
    />,
  );
}

it('panel enter: rise overshoots then settles, pop scales, fade fades, none is static', () => {
  const start = panelEnter(0, 'rise', 0, 20);
  expect(start.opacity).toBe(0);
  expect(start.translateY).toBeGreaterThan(50);
  let min = Number.POSITIVE_INFINITY;
  for (let f = 0; f <= 20; f++) min = Math.min(min, panelEnter(f, 'rise', 0, 20).translateY);
  expect(min).toBeLessThan(0);
  expect(panelEnter(20, 'rise', 0, 20)).toEqual({ opacity: 1, translateY: 0, scale: 1 });
  expect(panelEnter(0, 'pop', 0, 20).scale).toBeCloseTo(0.8);
  expect(panelEnter(10, 'fade', 0, 20).opacity).toBeCloseTo(0.5);
  expect(panelEnter(0, 'none', 0, 20)).toEqual({ opacity: 1, translateY: 0, scale: 1 });
  expect(panelEnter(5, 'bogus', 0, 20).opacity).toBe(1);
});

it('row reveal staggers rows one by one and highlight turns on at its frame', () => {
  expect(rowReveal(0, 3, 0, 0)).toBe(1);
  expect(rowReveal(6, 0, 0, 8)).toBe(0);
  expect(rowReveal(100, 3, 0, 8)).toBe(1);
  expect(rowReveal(20, 2, 0, 8)).toBeLessThan(rowReveal(20, 1, 0, 8));
  expect(highlightAmount(29, 30)).toBe(0);
  expect(highlightAmount(30 + 5, 30)).toBe(1);
});

it('avatar palette wraps and tolerates 0 and negatives', () => {
  expect(avatarColor(1)).toBe(AVATAR_COLORS[0]);
  expect(avatarColor(9)).toBe(AVATAR_COLORS[0]);
  expect(AVATAR_COLORS).toContain(avatarColor(0));
  expect(AVATAR_COLORS).toContain(avatarColor(-3));
  expect(AVATAR_COLORS).toContain(avatarColor(Number.NaN));
});

it('renders every example at frame 0 and the last frame without throwing', () => {
  const manifest = TEMPLATE_CATALOG.uiPanel;
  for (const example of manifest?.examples ?? []) {
    const last = (example.durationInFrames ?? manifest?.defaultDurationInFrames ?? 120) - 1;
    for (const frame of [0, last]) {
      const html = panelHtml(frame, example.props as Record<string, string | number | boolean>);
      expect(html).toContain('data-testid="ui-panel"');
    }
  }
});

it('renders rows at the last frame: message, mention, buttons, card, divider, task, toolbar', () => {
  const html = panelHtml(110, {
    content: [
      '@avatar:2 **Maya** ~11:42 AM~ | Hi @Sam',
      '--- New',
      '[card :canvas: **Notes** ~Last viewed~]',
      '[x] Done',
      '[ ] Open',
      '{mic | video}',
      '(Cancel) (*Go*) (!Leave!)',
      '[[Call: On v]]',
    ].join('\n'),
  });
  for (const id of [
    'ui-avatar',
    'ui-card',
    'ui-task-checked',
    'ui-task',
    'ui-toolbar',
    'ui-button-default',
    'ui-button-primary',
    'ui-button-danger',
    'ui-pill',
  ]) {
    expect(html).toContain(`data-testid="${id}"`);
  }
  expect(html).toContain('@Sam');
  expect(html).toContain('New');
});

it('highlights the chosen row only from highlightAt, and `>>` rows always', () => {
  const props = { content: '> One\n> Two\n> Three', highlightRow: 2, highlightAt: 30 };
  expect(panelHtml(0, props)).not.toContain('data-testid="ui-highlight"');
  expect(panelHtml(40, props)).toContain('data-testid="ui-highlight"');
  expect(panelHtml(0, { content: '>> One' })).toContain('data-testid="ui-highlight"');
});

it('staggers rows: later rows are hidden early and shown at the end', () => {
  const props = { content: 'one\ntwo\nthree', revealStagger: 10, enter: 'none' };
  const early = panelHtml(0, props);
  expect(early).toMatch(/data-row="3"[^>]*opacity:0[;"]/);
  expect(panelHtml(100, props)).not.toMatch(/data-row="\d"[^>]*opacity:0[;"]/);
});

it('chrome variants draw a title bar or header and unknown syntax stays plain text', () => {
  expect(panelHtml(60, { chrome: 'window', title: 'Notes' })).toContain('data-testid="ui-titlebar"');
  const header = panelHtml(60, { chrome: 'header', title: 'Thread' });
  expect(header).toContain('data-testid="ui-header"');
  expect(header).toContain('data-icon="close"');
  expect(panelHtml(60, { chrome: 'header', closeButton: false })).not.toContain('data-icon="close"');
  expect(panelHtml(60, { chrome: 'none' })).not.toContain('ui-titlebar');
  expect(panelHtml(60, { content: '{mic nope} ??? <b>x</b>' })).toContain('{mic nope}');
});

it('icon: every icon renders, pop enters from small, last frame is full size, unknown name falls back', () => {
  expect(iconEnter(0, 'pop', 0, 14).opacity).toBe(0);
  expect(iconEnter(14, 'pop', 0, 14)).toEqual({ opacity: 1, scale: 1 });
  expect(iconEnter(3, 'none', 10, 14)).toEqual({ opacity: 1, scale: 1 });
  expect(iconEnter(7, 'fade', 0, 14).opacity).toBeCloseTo(0.5);
  expect(iconHtml(0, { enter: 'none', name: 'mic' })).toContain('data-icon="mic"');
  expect(iconHtml(59, { name: 'heart', filled: true, background: 'circle' })).toContain('border-radius:50%');
  expect(iconHtml(0, { enter: 'none', name: 'zzz' })).toContain('data-icon="zzz"');
  expect(iconHtml(0, { enter: 'none', background: 'rounded' })).toContain('background:#2563eb');
});

it('scale zooms the whole panel around its centre and is clamped to 0.25-4', () => {
  expect(panelHtml(110, { enter: 'none' })).toContain('scale(1)');
  expect(panelHtml(110, { enter: 'none', scale: 2 })).toContain('scale(2)');
  expect(panelHtml(0, { enter: 'pop', scale: 2 })).toContain('scale(1.6)');
  expect(TEMPLATE_CATALOG.uiPanel?.fields.scale).toMatchObject({ min: 0.25, max: 4, default: 1 });
  expect(TEMPLATE_CATALOG.uiPanel?.fields.width).toMatchObject({ default: 1100 });
  expect(TEMPLATE_CATALOG.uiPanel?.fields.fontSize).toMatchObject({ default: 30 });
  expect(TEMPLATE_CATALOG.icon?.fields.size).toMatchObject({ default: 64 });
});

it('avatar mounts Img only for image assets: audio, video and unknown ids show the placeholder', async () => {
  const { imageUrls } = await import('../TimelineComposition');
  const asset = (kind: string) => ({
    id: 'x',
    name: 'f',
    sha256: 'a'.repeat(64),
    mime: 'x/y',
    kind,
    length: null,
  });
  const project = {
    assets: { ast_img: asset('image'), ast_aud: asset('audio'), ast_vid: asset('video') },
  } as never;
  const urls = imageUrls(project, {
    ast_img: '/a.png',
    ast_aud: '/a.wav',
    ast_vid: '/a.mp4',
    ast_gone: '/gone',
  });
  expect(urls).toEqual({ ast_img: '/a.png' });
  const render = (id: string) =>
    renderToStaticMarkup(
      <UiPanel
        {...base}
        frame={110}
        assetUrls={urls}
        props={
          materializeProps(TEMPLATE_CATALOG.uiPanel?.fields ?? {}, {
            enter: 'none',
            content: `@img:${id} **Ann** | Hi`,
          }) as Record<string, string | number | boolean>
        }
      />,
    );
  // The image id stays in the map (the valid control); Img itself needs a Remotion context, so it is not rendered here.
  for (const id of ['ast_aud', 'ast_vid', 'ast_gone']) expect(render(id)).not.toContain('<img');
});
