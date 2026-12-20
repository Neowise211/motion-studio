// @vitest-environment jsdom
import { fireEvent, render, within } from '@testing-library/react';
import { type ImgHTMLAttributes, useLayoutEffect, useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { AppWindow } from './AppWindow';
import { Halftone } from './Halftone';
import { ImageCard } from './ImageCard';
import { Pill } from './Pill';

// Remotion's Img needs a composition context; this stand-in keeps its contract: hold the render
// (delayRender) until the image has loaded, then release it.
const barrier = vi.hoisted(() => ({ pending: 0, calls: 0 }));
vi.mock('remotion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('remotion')>();
  return {
    ...actual,
    Img: (props: ImgHTMLAttributes<HTMLImageElement>) => {
      const done = useRef(false);
      useLayoutEffect(() => {
        barrier.pending++;
        barrier.calls++;
        return () => {
          if (!done.current) barrier.pending--;
        };
      }, []);
      return (
        // biome-ignore lint/a11y/useAltText: test stand-in
        <img
          {...props}
          data-remotion-img=""
          onLoad={() => {
            if (!done.current) {
              done.current = true;
              barrier.pending--;
            }
          }}
        />
      );
    },
  };
});

const base = { duration: 90, fps: 30, width: 1280, height: 720 };
const imageProps = { image: 'ast_cover' };

it('renders interface and image templates at first, middle, and last frames', () => {
  for (const frame of [0, 45, 89]) {
    expect(render(<AppWindow {...base} frame={frame} props={{}} />).container.firstElementChild).toBeTruthy();
    expect(render(<ImageCard {...base} frame={frame} props={{}} />).container.firstElementChild).toBeTruthy();
    expect(render(<Halftone {...base} frame={frame} props={{}} />).container.firstElementChild).toBeTruthy();
    expect(render(<Pill {...base} frame={frame} props={{}} />).container.firstElementChild).toBeTruthy();
  }
});

it('resolves image assets and omits the image when unresolved', () => {
  const cardWithout = render(<ImageCard {...base} frame={45} props={imageProps} />);
  expect(cardWithout.container.querySelector('img')).toBeNull();
  const cardWith = render(
    <ImageCard {...base} frame={45} props={imageProps} assetUrls={{ ast_cover: 'blob:cover' }} />,
  );
  expect(cardWith.container.querySelector('img')?.getAttribute('src')).toBe('blob:cover');
  const windowWithout = render(<AppWindow {...base} frame={45} props={imageProps} />);
  expect(windowWithout.container.querySelector('img')).toBeNull();
  const halftoneWithout = render(<Halftone {...base} frame={45} props={imageProps} />);
  expect(halftoneWithout.container.querySelector('img')).toBeNull();
});

it('animates halftone mix and reveal from the frame', () => {
  const first = render(
    <Halftone
      {...base}
      frame={0}
      props={{
        image: 'ast_cover',
        mode: 'uniform',
        mixStart: 0,
        mixFrames: 10,
        revealStart: 0,
        revealFrames: 10,
      }}
      assetUrls={{ ast_cover: 'blob:cover' }}
    />,
  );
  const last = render(
    <Halftone
      {...base}
      frame={20}
      props={{
        image: 'ast_cover',
        mode: 'uniform',
        mixStart: 0,
        mixFrames: 10,
        revealStart: 0,
        revealFrames: 10,
      }}
      assetUrls={{ ast_cover: 'blob:cover' }}
    />,
  );
  expect((first.container.querySelector('svg') as SVGElement).style.opacity).toBe('1');
  const firstReveal = first.container.firstElementChild?.firstElementChild;
  expect(firstReveal).toBeTruthy();
  expect((firstReveal as HTMLElement).style.clipPath).toContain('polygon');
  expect((last.container.querySelector('svg') as SVGElement).style.opacity).toBe('0');
  expect(within(first.container).getByTestId('halftone-image').style.opacity).toBe('0');
  expect(within(last.container).getByTestId('halftone-image').style.opacity).toBe('1');
  const lastReveal = last.container.firstElementChild?.firstElementChild;
  expect(lastReveal).toBeTruthy();
  expect((lastReveal as HTMLElement).style.clipPath).toContain('polygon');
});

it('uses the CSS luminance halftone screen with image-driven cells', () => {
  const view = render(
    <Halftone
      {...base}
      frame={20}
      props={{ image: 'ast_cover', cell: 16, angle: 32 }}
      assetUrls={{ ast_cover: 'blob:cover' }}
    />,
  );
  const wrapper = view.getByTestId('halftone-luminance');
  const source = within(view.container).getByTestId('halftone-source');
  const screen = view.getByTestId('halftone-screen');
  expect(wrapper.style.filter).toBe('contrast(20)');
  expect(wrapper.style.isolation).toBe('isolate');
  expect(wrapper.style.mixBlendMode).toBe('screen');
  expect(source.style.filter).toContain('grayscale(1)');
  expect(source.style.filter).toContain('blur(');
  expect(screen.style.backgroundSize).toBe('16px 16px');
  expect(screen.style.backgroundImage).toContain('radial-gradient(closest-side');
  expect(screen.style.transform).toBe('rotate(32deg)');
  expect(screen.style.mixBlendMode).toBe('multiply');
  expect(view.getByTestId('halftone-ink').style.background).toContain('rgb(17, 17, 17)');
  expect(view.getByTestId('halftone-paper').style.mixBlendMode).toBe('multiply');
  expect(view.getByTestId('halftone-group').style.opacity).toBe('1');
});

it('cross-fades the luminance halftone to the image and clips it with the reveal', () => {
  const props = {
    image: 'ast_cover',
    mixStart: 10,
    mixFrames: 10,
    revealStart: 0,
    revealFrames: 20,
  };
  const at = (frame: number) =>
    render(<Halftone {...base} frame={frame} props={props} assetUrls={{ ast_cover: 'blob:cover' }} />);
  const early = at(5);
  const late = at(25);
  expect(within(early.container).getByTestId('halftone-group').style.opacity).toBe('1');
  expect(within(early.container).getByTestId('halftone-image').style.opacity).toBe('0');
  expect(within(late.container).getByTestId('halftone-group').style.opacity).toBe('0');
  expect(within(late.container).getByTestId('halftone-image').style.opacity).toBe('1');
  const clip = (v: ReturnType<typeof at>) =>
    (v.container.firstElementChild?.firstElementChild as HTMLElement | null)?.style.clipPath ?? '';
  expect(clip(early)).toMatch(/^polygon\(\d/);
  expect(clip(early)).toContain('px, ');
  expect(clip(early)).not.toBe(clip(late));
});

it('switches pill label and dot at switchAt', () => {
  const before = render(
    <Pill {...base} frame={10} props={{ label: 'Off', labelAfter: 'On', switchAt: 20 }} />,
  );
  expect(before.container.textContent).toContain('Off');
  const after = render(
    <Pill {...base} frame={20} props={{ label: 'Off', labelAfter: 'On', switchAt: 20 }} />,
  );
  expect(after.container.textContent).toContain('On');
});

const covers = { ast_cover: 'blob:cover' };

it('holds a cold still until every image layer, including the halftone source, has loaded', () => {
  barrier.pending = 0;
  const layers = [
    render(<AppWindow {...base} frame={0} props={imageProps} assetUrls={covers} />),
    render(<ImageCard {...base} frame={0} props={imageProps} assetUrls={covers} />),
    render(<Halftone {...base} frame={0} props={imageProps} assetUrls={covers} />),
  ];
  const imgs = layers.flatMap((v) => [...v.container.querySelectorAll('img')]);
  // AppWindow 1, ImageCard 1, Halftone luminance source + cross-fade image 2.
  expect(imgs).toHaveLength(4);
  for (const img of imgs) expect(img.hasAttribute('data-remotion-img')).toBe(true);
  expect(barrier.pending).toBe(4);
  for (const img of imgs.slice(0, 3)) fireEvent.load(img);
  expect(barrier.pending).toBe(1);
  fireEvent.load(imgs[3] as HTMLImageElement);
  expect(barrier.pending).toBe(0);
  for (const view of layers) view.unmount();
});

it('filters the halftone through an image element, not a CSS background', () => {
  const view = render(<Halftone {...base} frame={0} props={imageProps} assetUrls={covers} />);
  const source = within(view.container).getByTestId('halftone-source');
  expect(source.tagName).toBe('IMG');
  expect(source.getAttribute('src')).toBe('blob:cover');
  expect(source.style.backgroundImage).toBe('');
  expect(within(view.container).getByTestId('halftone-luminance').contains(source)).toBe(true);
});

it('resolves Pill and AppWindow fonts to the bundled variable faces', () => {
  const stackOf = (name: string) =>
    (
      render(<Pill {...base} frame={0} props={{ fontFamily: name }} />).container
        .firstElementChild as HTMLElement
    ).style.fontFamily;
  expect(stackOf('Inter')).toContain('Inter Variable');
  expect(stackOf('Figtree')).toContain('Figtree Variable');
  expect(stackOf('Plus Jakarta Sans')).toContain('Plus Jakarta Sans Variable');
  expect(stackOf('Lato')).toContain('Lato');
  const win = render(<AppWindow {...base} frame={0} props={{}} />).container.firstElementChild as HTMLElement;
  expect(win.style.fontFamily).toContain('Inter Variable');
});

const wavePoints = (el: HTMLElement) => {
  const inner = el.style.clipPath.match(/^polygon\((.*)\)$/)?.[1] ?? '';
  return inner.split(/px, ?/).map((p) => Number.parseFloat(p.trim().split(/\s+/)[1] ?? 'NaN'));
};

it('reveals nothing before revealStart and everything at the end', () => {
  const props = { ...imageProps, revealStart: 30, revealFrames: 20, waveAmplitude: 40 };
  const at = (frame: number) =>
    render(
      <div style={{ background: 'rgb(255, 0, 0)' }}>
        <Halftone {...base} frame={frame} props={props} assetUrls={covers} />
      </div>,
    );
  const clipOf = (v: ReturnType<typeof at>) =>
    v.container.firstElementChild?.firstElementChild?.firstElementChild as HTMLElement;
  const rootOf = (v: ReturnType<typeof at>) =>
    v.container.firstElementChild?.firstElementChild as HTMLElement;

  const before = at(0);
  const ys = wavePoints(clipOf(before));
  // Wave and bottom corners all sit at or below the bottom edge: the clip shows no pixel.
  expect(ys.length).toBeGreaterThan(20);
  for (const y of ys) expect(y).toBeGreaterThanOrEqual(base.height);
  // The paper is inside the clip, so the red backdrop is not covered either.
  expect(rootOf(before).style.background).toBe('');
  expect(clipOf(before).style.background).toContain('rgb(244, 239, 230)');

  const end = at(50);
  const endYs = wavePoints(clipOf(end)).slice(0, 25);
  for (const y of endYs) expect(y).toBeLessThanOrEqual(0);
});

for (const [Component, duration] of [
  [AppWindow, 90],
  [ImageCard, 90],
  [Pill, 90],
  [Halftone, 120],
] as const) {
  it(`${Component.name} anchors the element centre on the first and last frame`, () => {
    for (const frame of [0, duration - 1]) {
      const view = render(<Component {...base} duration={duration} frame={frame} props={{}} />);
      const node = view.container.firstElementChild as HTMLElement;
      expect(node.style.position).toBe('absolute');
      expect(node.style.translate).toBe('-50% -50%');
      expect([node.style.left, node.style.top]).toEqual(['640px', '360px']);
      view.rerender(
        <Component
          {...base}
          width={1080}
          height={1920}
          duration={duration}
          frame={frame}
          props={{ x: -120, y: 90 }}
        />,
      );
      expect([node.style.left, node.style.top]).toEqual(['420px', '1050px']);
      view.unmount();
    }
  });
}

it('multiplies pill scale by the press dip without scaling the offset', () => {
  for (const [frame, scale] of [
    [0, 2],
    [46, 1.84],
    [89, 2],
  ] as const) {
    const view = render(<Pill {...base} frame={frame} props={{ scale: 2, pressAt: 42, x: 80, y: -40 }} />);
    const node = view.container.firstElementChild as HTMLElement;
    expect(node.style.fontSize).toBe('30px');
    expect(node.style.transform).toBe(`scale(${scale})`);
    expect([node.style.left, node.style.top]).toEqual(['720px', '320px']);
    view.unmount();
  }
});

it('clamps pill width to the frame at large scale and truncates long labels with ellipsis', () => {
  const longLabel = 'Very long status badge text that overflows';
  for (const [width, height, scale] of [
    [1280, 720, 4],
    [1080, 1920, 2.5],
  ] as const) {
    const view = render(
      <Pill
        {...base}
        width={width}
        height={height}
        frame={0}
        props={{ label: longLabel, scale, chevron: true, dot: true }}
      />,
    );
    const pill = view.container.firstElementChild as HTMLElement;
    expect(pill.style.boxSizing).toBe('border-box');
    expect(pill.style.maxWidth).toBe(`${width / scale}px`);
    expect(pill.style.overflow).toBe('hidden');
    expect(pill.style.whiteSpace).toBe('nowrap');
    const [dot, text, chevron] = [...pill.children] as HTMLElement[];
    expect(dot?.style.flexShrink).toBe('0');
    expect(text?.textContent).toBe(longLabel);
    expect(text?.style.minWidth).toBe('0px');
    expect(text?.style.overflow).toBe('hidden');
    expect(text?.style.textOverflow).toBe('ellipsis');
    expect(text?.style.whiteSpace).toBe('nowrap');
    expect(chevron?.style.flexShrink).toBe('0');
    view.unmount();
  }
  const zero = render(<Pill {...base} frame={0} props={{ label: longLabel, scale: 0 }} />);
  const pill = zero.container.firstElementChild as HTMLElement;
  expect(Number.isFinite(Number.parseFloat(pill.style.maxWidth))).toBe(true);
  zero.unmount();
});

it('only uses frame dimensions when the image template explicitly requests them', () => {
  for (const Component of [ImageCard, Halftone]) {
    for (const fit of ['content', 'frame']) {
      const view = render(<Component {...base} frame={45} props={{ fit, width: 420, height: 300 }} />);
      const node = view.container.firstElementChild as HTMLElement;
      expect([node.style.width, node.style.height]).toEqual(
        fit === 'frame' ? ['1280px', '720px'] : ['420px', '300px'],
      );
      view.unmount();
    }
  }
});
