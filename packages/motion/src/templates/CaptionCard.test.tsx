// @vitest-environment jsdom
import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CaptionCard } from './CaptionCard';

afterEach(cleanup);

const base = { duration: 100, fps: 30, width: 1920, height: 1080 };

describe('CaptionCard', () => {
  it('registers a valid captionCard manifest and satisfies every example', () => {
    const manifest = TEMPLATE_CATALOG.captionCard;
    expect(manifest).toBeDefined();
    if (!manifest) return;
    const schema = schemaFor(manifest.fields);
    expect(schema.safeParse(materializeProps(manifest.fields)).success).toBe(true);
    for (const example of manifest.examples ?? []) {
      expect(schema.safeParse(materializeProps(manifest.fields, example.props)).success).toBe(true);
    }
  });

  it('renders all four presets cleanly at start, middle, and end frames', () => {
    for (const style of ['karaoke', 'pill', 'editorial', 'kineticPop'] as const) {
      for (const frame of [0, 50, 99]) {
        const view = render(
          <CaptionCard
            {...base}
            frame={frame}
            props={{
              text: 'Ship crisp motion fast',
              style,
              fontSize: 64,
              wordsPerLine: 4,
            }}
          />,
        );
        const root = view.container.querySelector('[data-caption-card]') as HTMLElement | null;
        expect(root).toBeTruthy();
        expect(root?.getAttribute('data-style')).toBe(style);
        expect(root?.textContent).toContain('Ship');
        expect(root?.textContent).toContain('fast');
        view.unmount();
      }
    }
  });

  it('progressively highlights words deterministically from frame in karaoke mode', () => {
    const props = {
      text: 'One two three four',
      style: 'karaoke',
      highlightColor: '#facc15',
      activeTextColor: '#0f172a',
    };
    const renderAt = (frame: number) => render(<CaptionCard {...base} frame={frame} props={props} />);

    const f0 = renderAt(0);
    const f50 = renderAt(50);
    const f95 = renderAt(95);
    const f50Repeat = renderAt(50);

    const activeOf = (view: ReturnType<typeof renderAt>) =>
      view.container.querySelector('[data-active="true"]')?.textContent;

    expect(activeOf(f0)).toBe('One');
    expect(activeOf(f50)).toBe('three');
    expect(activeOf(f95)).toBe('four');
    // Pure function of frame (R2): rendering the same frame twice yields identical markup.
    expect(f50.container.innerHTML).toBe(f50Repeat.container.innerHTML);
  });

  it('reveals words progressively in kineticPop mode', () => {
    const props = { text: 'Alpha Beta Gamma Delta', style: 'kineticPop', bgColor: '#0f172a' };
    const early = render(<CaptionCard {...base} frame={0} props={props} />);
    const late = render(<CaptionCard {...base} frame={90} props={props} />);

    const earlyWords = [...early.container.querySelectorAll('[data-word-index]')] as HTMLElement[];
    const lateWords = [...late.container.querySelectorAll('[data-word-index]')] as HTMLElement[];

    expect(Number(earlyWords[0]?.style.opacity)).toBeGreaterThan(0);
    expect(Number(earlyWords[3]?.style.opacity)).toBe(0);
    expect(Number(lateWords[3]?.style.opacity)).toBeGreaterThan(0.5);
  });

  it('applies vertical 9:16 safe-area margins and respects position/wordsPerLine props', () => {
    const view = render(
      <CaptionCard
        duration={90}
        fps={30}
        width={1080}
        height={1920}
        frame={30}
        props={{
          text: 'One two three four five six',
          style: 'pill',
          position: 'bottom',
          align: 'left',
          wordsPerLine: 3,
        }}
      />,
    );
    const root = view.container.querySelector('[data-caption-card]') as HTMLElement;
    expect(root.getAttribute('data-position')).toBe('bottom');
    expect(root.style.alignItems).toBe('flex-start');
    expect(root.style.padding).toContain('16%');
    expect(root.style.padding).toContain('7%');

    const topView = render(
      <CaptionCard
        duration={90}
        fps={30}
        width={1080}
        height={1920}
        frame={30}
        props={{ text: 'Top safe area', style: 'editorial', position: 'top' }}
      />,
    );
    const topRoot = topView.container.querySelector('[data-caption-card]') as HTMLElement;
    expect(topRoot.style.justifyContent).toBe('flex-start');
    expect(topRoot.style.padding).toContain('11%');
  });

  it('handles empty text gracefully', () => {
    const view = render(<CaptionCard {...base} frame={10} props={{ text: '   ' }} />);
    const root = view.container.querySelector('[data-caption-card]') as HTMLElement;
    expect(root.getAttribute('data-active-word')).toBe('-1');
  });
});
