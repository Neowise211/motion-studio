// @vitest-environment jsdom
import { render, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { AppWindow } from './AppWindow';
import { Halftone } from './Halftone';
import { ImageCard } from './ImageCard';
import { Pill } from './Pill';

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
  expect((first.container.querySelector('img') as HTMLImageElement).style.opacity).toBe('0');
  expect((last.container.querySelector('img') as HTMLImageElement).style.opacity).toBe('1');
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
  const source = view.getByTestId('halftone-source');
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
  const props = { image: 'ast_cover', mixStart: 10, mixFrames: 10, revealStart: 0, revealFrames: 20 };
  const at = (frame: number) =>
    render(<Halftone {...base} frame={frame} props={props} assetUrls={{ ast_cover: 'blob:cover' }} />);
  const early = at(5);
  const late = at(25);
  expect(within(early.container).getByTestId('halftone-group').style.opacity).toBe('1');
  expect((early.container.querySelector('img') as HTMLImageElement).style.opacity).toBe('0');
  expect(within(late.container).getByTestId('halftone-group').style.opacity).toBe('0');
  expect((late.container.querySelector('img') as HTMLImageElement).style.opacity).toBe('1');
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
