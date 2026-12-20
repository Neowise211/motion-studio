// @vitest-environment jsdom
import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TEMPLATES } from './index';

afterEach(cleanup);

const PACKAGING_IDS = ['chapterCard', 'lowerThirdPro', 'testimonialCard', 'endCardPro'] as const;
const VIEWPORTS = [
  { label: '16:9', width: 1920, height: 1080 },
  { label: '9:16', width: 1080, height: 1920 },
] as const;

function propsFor(id: string, patch: Record<string, string | number | boolean> = {}) {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`Missing manifest for ${id}`);
  return materializeProps(manifest.fields, patch);
}

function assertCleanDom(container: HTMLElement, context: string) {
  const html = container.innerHTML;
  expect(html.length, `${context} rendered empty HTML`).toBeGreaterThan(0);
  expect(html, `${context} contains NaN`).not.toMatch(/\bNaN\b/);
  expect(html, `${context} contains Infinity`).not.toMatch(/\bInfinity\b/);
  expect(html, `${context} contains undefined`).not.toMatch(/\bundefined\b/);
  for (const el of Array.from(container.querySelectorAll('svg *'))) {
    for (const attr of Array.from(el.attributes)) {
      expect(attr.value, `${context} SVG ${el.tagName}[${attr.name}]`).not.toMatch(/NaN|Infinity|undefined/);
    }
  }
}

function componentFor(id: string) {
  const def = TEMPLATES[id];
  if (!def) throw new Error(`Missing template ${id}`);
  return def.component;
}

describe('packaging templates', () => {
  it('registers all four packaging templates in both core and motion catalogs', () => {
    for (const id of PACKAGING_IDS) {
      expect(TEMPLATE_CATALOG[id]).toBeDefined();
      expect(TEMPLATES[id]).toBeDefined();
      expect(TEMPLATES[id]?.id).toBe(id);
    }
  });

  for (const id of PACKAGING_IDS) {
    for (const vp of VIEWPORTS) {
      it(`renders ${id} cleanly and deterministically at frame 0, mid, and end in ${vp.label}`, () => {
        const def = TEMPLATES[id];
        if (!def) throw new Error(`Missing template ${id}`);
        const Comp = def.component;
        const duration = def.defaultDurationInFrames;
        const frames = [0, Math.floor(duration / 2), duration - 1];
        const props = propsFor(id);

        for (const frame of frames) {
          const first = render(
            <Comp
              frame={frame}
              duration={duration}
              fps={30}
              width={vp.width}
              height={vp.height}
              props={props}
            />,
          );
          assertCleanDom(first.container, `${id} ${vp.label} frame ${frame}`);
          const htmlA = first.container.innerHTML;
          first.unmount();

          // Re-render identically to confirm frame-pure determinism (normalizing React mount-scoped useId suffixes)
          const normalizeIds = (html: string) =>
            html.replace(/tp-star-[a-zA-Z0-9_-]+-(\d+)/g, 'tp-star-ID-$1');
          const second = render(
            <Comp
              frame={frame}
              duration={duration}
              fps={30}
              width={vp.width}
              height={vp.height}
              props={props}
            />,
          );
          expect(normalizeIds(second.container.innerHTML)).toBe(normalizeIds(htmlA));
          second.unmount();
        }
      });
    }
  }

  it('animates chapterCard numeral, accent rule wipe, and masked clip-path reveals', () => {
    const Comp = componentFor('chapterCard');
    const props = propsFor('chapterCard', { chapterNumber: '04', title: 'New Horizon' });
    const start = render(<Comp frame={0} duration={120} fps={30} width={1920} height={1080} props={props} />);
    const mid = render(<Comp frame={60} duration={120} fps={30} width={1920} height={1080} props={props} />);

    expect(within(start.container).getByTestId('chapter-numeral').textContent).toBe('04');
    const ruleStart = within(start.container).getByTestId('chapter-rule').firstElementChild as HTMLElement;
    const ruleMid = within(mid.container).getByTestId('chapter-rule').firstElementChild as HTMLElement;
    expect(ruleStart.style.transform).toBe('scaleX(0)');
    expect(ruleMid.style.transform).toBe('scaleX(1)');

    const titleMaskStart = within(start.container).getByTestId('chapter-title-mask') as HTMLElement;
    const titleMaskMid = within(mid.container).getByTestId('chapter-title-mask') as HTMLElement;
    expect(titleMaskStart.style.clipPath).toContain('100%');
    expect(titleMaskMid.style.clipPath).toContain('0%');

    const titleElMid = titleMaskMid.querySelector('h1') as HTMLElement;
    expect(Number.parseFloat(titleElMid.style.fontSize)).toBe(92);
  });

  it('renders all three lowerThirdPro styles and executes exit tuck-out during exitFrames', () => {
    const Comp = componentFor('lowerThirdPro');
    const styles = ['glassPill', 'editorialBar', 'minimalTag'] as const;
    for (const style of styles) {
      const props = propsFor('lowerThirdPro', {
        style,
        name: 'Jordan Lee',
        role: 'Lead Producer',
        badge: 'HOST',
        exitFrames: 16,
      });

      const held = render(
        <Comp frame={60} duration={120} fps={30} width={1920} height={1080} props={props} />,
      );
      assertCleanDom(held.container, `lowerThirdPro ${style} held`);
      const heldRoot = held.container.querySelector('[data-template="lowerThirdPro"]') as HTMLElement;
      expect(heldRoot.dataset.style).toBe(style);
      expect(Number(heldRoot.dataset.exitProgress)).toBe(0);
      const barHeld = within(held.container).getByTestId('lower-third-bar') as HTMLElement;
      expect(barHeld.style.transform).toBe('scaleY(1)');

      // Halfway through exitFrames (duration 120, exitFrames 16 -> starts at frame 104)
      const exiting = render(
        <Comp frame={112} duration={120} fps={30} width={1920} height={1080} props={props} />,
      );
      assertCleanDom(exiting.container, `lowerThirdPro ${style} exiting`);
      const exitRoot = exiting.container.querySelector('[data-template="lowerThirdPro"]') as HTMLElement;
      const exitProgress = Number(exitRoot.dataset.exitProgress);
      expect(exitProgress).toBeGreaterThan(0);
      expect(exitProgress).toBeLessThan(1);

      // Final frame: fully tucked out
      const ended = render(
        <Comp frame={119} duration={120} fps={30} width={1920} height={1080} props={props} />,
      );
      assertCleanDom(ended.container, `lowerThirdPro ${style} ended`);
      const endRoot = ended.container.querySelector('[data-template="lowerThirdPro"]') as HTMLElement;
      expect(Number(endRoot.dataset.exitProgress)).toBe(1);
      const barEnd = within(ended.container).getByTestId('lower-third-bar') as HTMLElement;
      expect(barEnd.style.transform).toBe('scaleY(0)');
      const nameMaskEnd = within(ended.container).getByTestId('lower-third-name-mask') as HTMLElement;
      expect(nameMaskEnd.style.clipPath).toContain('100%');
      held.unmount();
      exiting.unmount();
      ended.unmount();
    }
  });

  it('disables lowerThirdPro exit tuck-out when exitFrames is 0', () => {
    const Comp = componentFor('lowerThirdPro');
    const props = propsFor('lowerThirdPro', { exitFrames: 0 });
    const ended = render(
      <Comp frame={119} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const endRoot = ended.container.querySelector('[data-template="lowerThirdPro"]') as HTMLElement;
    expect(Number(endRoot.dataset.exitProgress)).toBe(0);
    expect((ended.getByTestId('lower-third-bar') as HTMLElement).style.transform).toBe('scaleY(1)');
  });

  it('animates testimonialCard stars (including half star) and derives author monogram', () => {
    const Comp = componentFor('testimonialCard');
    const props = propsFor('testimonialCard', {
      authorName: 'Morgan Patel',
      rating: 3.5,
      initials: '',
    });

    const start = render(<Comp frame={0} duration={150} fps={30} width={1920} height={1080} props={props} />);
    const mid = render(<Comp frame={75} duration={150} fps={30} width={1920} height={1080} props={props} />);

    expect(within(mid.container).getByTestId('testimonial-avatar').textContent).toBe('MP');
    expect(within(mid.container).getByTestId('testimonial-quote-mark')).toBeTruthy();

    expect(Number(within(start.container).getByTestId('testimonial-star-0').getAttribute('data-fill'))).toBe(
      0,
    );
    expect(
      Number(within(mid.container).getByTestId('testimonial-star-0').getAttribute('data-fill')),
    ).toBeCloseTo(1, 2);
    expect(
      Number(within(mid.container).getByTestId('testimonial-star-2').getAttribute('data-fill')),
    ).toBeCloseTo(1, 2);
    expect(
      Number(within(mid.container).getByTestId('testimonial-star-3').getAttribute('data-fill')),
    ).toBeCloseTo(0.5, 2);
    expect(Number(within(mid.container).getByTestId('testimonial-star-4').getAttribute('data-fill'))).toBe(0);
  });

  it('renders endCardPro headline at 96px default, specular sheen sweep, and adapts to 9:16', () => {
    const Comp = componentFor('endCardPro');
    const props = propsFor('endCardPro', {
      monogram: 'MS',
      headline: 'Ready to ship faster?',
      tagline: 'Turn raw ideas into stories.',
      ctaText: 'Start Building',
      ctaUrl: 'example.com/start',
      sheenStart: 32,
    });

    const landscape = render(
      <Comp frame={44} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const portrait = render(
      <Comp frame={44} duration={150} fps={30} width={1080} height={1920} props={props} />,
    );

    const landscapeRoot = landscape.container.querySelector('[data-template="endCardPro"]') as HTMLElement;
    const portraitRoot = portrait.container.querySelector('[data-template="endCardPro"]') as HTMLElement;
    expect(landscapeRoot.dataset.orientation).toBe('landscape');
    expect(portraitRoot.dataset.orientation).toBe('portrait');

    expect(Number.parseFloat((landscape.container.querySelector('h1') as HTMLElement).style.fontSize)).toBe(
      96,
    );
    expect(within(landscape.container).getByTestId('endcard-badge').textContent).toBe('MS');
    expect(within(landscape.container).getByTestId('endcard-url').textContent).toBe('example.com/start');

    const beforeSheen = render(
      <Comp frame={10} duration={150} fps={30} width={1920} height={1080} props={props} />,
    );
    const sheenBefore = Number(
      within(beforeSheen.container).getByTestId('endcard-sheen').getAttribute('data-sheen-progress'),
    );
    const sheenDuring = Number(
      within(landscape.container).getByTestId('endcard-sheen').getAttribute('data-sheen-progress'),
    );
    expect(sheenBefore).toBe(-1);
    expect(sheenDuring).toBeGreaterThan(-1);
    expect(sheenDuring).toBeLessThan(2);
  });

  it('keeps zero CSS animations/transitions and safe defaults on empty props', () => {
    for (const id of PACKAGING_IDS) {
      const Comp = componentFor(id);
      const view = render(<Comp frame={40} duration={120} fps={30} width={1280} height={720} props={{}} />);
      assertCleanDom(view.container, `${id} empty props`);
      expect(view.container.innerHTML).not.toMatch(/transition\s*:|animation\s*:/i);
    }
  });
});
