// @vitest-environment jsdom
import { materializeProps, schemaFor, TEMPLATE_CATALOG } from '@motion-studio/core';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GlitchHeadline } from './GlitchHeadline';
import { TEMPLATES } from './index';
import { MaskedRevealText } from './MaskedRevealText';
import { SplitFlapText } from './SplitFlapText';
import { StampText } from './StampText';

const PACK_IDS = ['splitFlapText', 'glitchHeadline', 'maskedRevealText', 'stampText'] as const;

const COMPONENTS = {
  splitFlapText: SplitFlapText,
  glitchHeadline: GlitchHeadline,
  maskedRevealText: MaskedRevealText,
  stampText: StampText,
} as const;

const ASPECTS = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '9:16', width: 1080, height: 1920 },
] as const;

function propsFor(id: (typeof PACK_IDS)[number], patch: Record<string, string | number | boolean> = {}) {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`Missing manifest ${id}`);
  return materializeProps(manifest.fields, patch);
}

function assertNoBadValues(html: string, label: string) {
  expect(html, `${label} contains NaN`).not.toMatch(/\bNaN\b/);
  expect(html, `${label} contains undefined`).not.toMatch(/\bundefined\b/);
}

describe('N63 kinetic typography pack', () => {
  it('registers all four templates in both core catalog and motion registry', () => {
    for (const id of PACK_IDS) {
      const manifest = TEMPLATE_CATALOG[id];
      expect(manifest).toBeDefined();
      expect(TEMPLATES[id]).toBeDefined();
      expect(TEMPLATES[id]?.id).toBe(id);
      expect(manifest?.category).toBe('Text');
      if (manifest) {
        expect(schemaFor(manifest.fields).safeParse(materializeProps(manifest.fields)).success).toBe(true);
      }
    }
  });

  for (const id of PACK_IDS) {
    const Component = COMPONENTS[id];
    it(`renders ${id} cleanly at frame 0, mid-frame, and end-frame in 16:9 and 9:16`, () => {
      const duration = TEMPLATE_CATALOG[id]?.defaultDurationInFrames ?? 120;
      const frames = [0, Math.floor(duration / 2), duration - 1];
      const props = propsFor(id);
      for (const aspect of ASPECTS) {
        for (const frame of frames) {
          const view = render(
            <Component
              frame={frame}
              duration={duration}
              fps={30}
              width={aspect.width}
              height={aspect.height}
              props={props}
            />,
          );
          expect(view.container.firstElementChild).toBeTruthy();
          assertNoBadValues(view.container.innerHTML, `${id} ${aspect.name} f${frame}`);
          view.unmount();
        }
      }
    });
  }

  it('reproduces identical output for identical seeds and varies for different seeds', () => {
    const cases: Array<{
      id: 'splitFlapText' | 'glitchHeadline' | 'stampText';
      frame: number;
      seedA: number;
      seedB: number;
    }> = [
      { id: 'splitFlapText', frame: 14, seedA: 42, seedB: 99 },
      { id: 'glitchHeadline', frame: 25, seedA: 17, seedB: 83 },
      { id: 'stampText', frame: 16, seedA: 9, seedB: 51 },
    ];

    for (const c of cases) {
      const Component = COMPONENTS[c.id];
      const run = (seed: number) =>
        render(
          <Component
            frame={c.frame}
            duration={120}
            fps={30}
            width={1920}
            height={1080}
            props={propsFor(c.id, { seed })}
          />,
        );
      const a1 = run(c.seedA);
      const htmlA1 = a1.container.innerHTML;
      a1.unmount();

      const a2 = run(c.seedA);
      const htmlA2 = a2.container.innerHTML;
      a2.unmount();

      const b = run(c.seedB);
      const htmlB = b.container.innerHTML;
      b.unmount();

      expect(htmlA1).toBe(htmlA2);
      expect(htmlA1).not.toBe(htmlB);
    }
  });

  it('locks splitFlapText characters left-to-right onto target text', () => {
    const props = propsFor('splitFlapText', {
      text: 'OPEN NOW',
      startFrame: 2,
      staggerFrames: 3,
      cycleFrames: 12,
      stepFrames: 2,
    });
    const early = render(
      <SplitFlapText frame={0} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    expect(early.container.querySelectorAll('[data-locked="true"]').length).toBe(0);
    early.unmount();

    const mid = render(
      <SplitFlapText frame={16} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    const midLocked = mid.container.querySelectorAll('[data-locked="true"]').length;
    expect(midLocked).toBeGreaterThan(0);
    expect(midLocked).toBeLessThan(7);
    mid.unmount();

    const end = render(
      <SplitFlapText frame={90} duration={120} fps={30} width={1920} height={1080} props={props} />,
    );
    expect(end.container.querySelectorAll('[data-locked="true"]').length).toBe(7);
    expect(end.container.textContent).toContain('O');
    expect(end.container.textContent).toContain('W');
    end.unmount();
  });

  it('drives glitchHeadline burst slices deterministically and cleans up at intensity 0', () => {
    const burst = render(
      <GlitchHeadline
        frame={24}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={propsFor('glitchHeadline', { glitchEveryFrames: 24, burstDuration: 6, intensity: 0.9 })}
      />,
    );
    expect(burst.container.firstElementChild?.getAttribute('data-burst')).toBe('true');
    expect(burst.container.textContent).toContain('SIGNAL LOST');
    burst.unmount();

    const clean = render(
      <GlitchHeadline
        frame={24}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={propsFor('glitchHeadline', { intensity: 0 })}
      />,
    );
    expect(clean.container.firstElementChild?.getAttribute('data-burst')).toBe('false');
    expect(clean.container.querySelectorAll('[data-glitch-slice]').length).toBe(0);
    clean.unmount();
  });

  it('supports all maskedRevealText directions, highlightWord tinting, and exit modes', () => {
    for (const direction of ['up', 'down', 'left', 'right'] as const) {
      for (const exitMode of ['none', 'reverse', 'fade'] as const) {
        const view = render(
          <MaskedRevealText
            frame={60}
            duration={120}
            fps={30}
            width={1920}
            height={1080}
            props={propsFor('maskedRevealText', {
              lines: 'First line|Second precision|Third line',
              direction,
              exitMode,
              highlightWord: 'precision',
              accentColor: '#38bdf8',
            })}
          />,
        );
        const masks = view.container.querySelectorAll('[data-line-mask]');
        expect(masks.length).toBe(3);
        expect((masks[0] as HTMLElement).style.overflow).toBe('hidden');
        assertNoBadValues(view.container.innerHTML, `maskedRevealText ${direction} ${exitMode}`);
        view.unmount();
      }
    }

    const endFade = render(
      <MaskedRevealText
        frame={119}
        duration={120}
        fps={30}
        width={1920}
        height={1080}
        props={propsFor('maskedRevealText', { exitMode: 'fade', exitFrames: 18 })}
      />,
    );
    const wrapper = endFade.container.firstElementChild?.firstElementChild as HTMLElement;
    expect(Number.parseFloat(wrapper.style.opacity)).toBeLessThan(0.1);
    endFade.unmount();
  });

  it('animates stampText visibility, impact settle, and border variants', () => {
    const before = render(
      <StampText
        frame={4}
        duration={90}
        fps={30}
        width={1920}
        height={1080}
        props={propsFor('stampText', { slamFrame: 10 })}
      />,
    );
    const beforeInner = before.container.firstElementChild?.firstElementChild as HTMLElement;
    expect(beforeInner.style.opacity).toBe('0');
    before.unmount();

    for (const borderStyle of ['double', 'solid', 'dashed'] as const) {
      const view = render(
        <StampText
          frame={30}
          duration={90}
          fps={30}
          width={1080}
          height={1920}
          props={propsFor('stampText', { slamFrame: 8, borderStyle })}
        />,
      );
      const inner = view.container.firstElementChild?.firstElementChild as HTMLElement;
      expect(inner.style.opacity).toBe('1');
      const hasDouble = view.container.querySelector('[data-stamp-inner-border]') !== null;
      expect(hasDouble).toBe(borderStyle === 'double');
      assertNoBadValues(view.container.innerHTML, `stampText ${borderStyle}`);
      view.unmount();
    }
  });
});
