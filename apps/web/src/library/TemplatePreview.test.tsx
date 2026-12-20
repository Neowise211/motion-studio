import { BUILTIN_CATALOG } from '@motion-studio/core';
import { BUILTINS } from '@motion-studio/motion';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { heroFrameFor } from './skimmerMath';
import { TemplatePreview } from './TemplatePreview';

const thumbnailSpy = vi.fn();

vi.mock('@remotion/player', () => ({
  Thumbnail: (props: {
    frameToDisplay: number;
    durationInFrames: number;
    inputProps: { frame: number; duration: number };
  }) => {
    thumbnailSpy(props);
    return (
      <div
        data-frame-to-display={props.frameToDisplay}
        data-input-frame={props.inputProps.frame}
        className="mock-thumbnail"
      />
    );
  },
}));

function makeAnchor(rect: Partial<DOMRect> = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.getBoundingClientRect = () =>
    ({
      left: 20,
      top: 100,
      width: 200,
      height: 40,
      right: 220,
      bottom: 140,
      x: 20,
      y: 100,
      toJSON: () => ({}),
      ...rect,
    }) as DOMRect;
  document.body.appendChild(button);
  return button;
}

afterEach(() => {
  cleanup();
  thumbnailSpy.mockClear();
  document.body.innerHTML = '';
});

describe('TemplatePreview skimmer', () => {
  const manifest = BUILTIN_CATALOG.title;
  const duration = BUILTINS.title.defaultDurationInFrames;
  const hero = heroFrameFor(duration);

  it('starts on the hero poster frame with skimmer overlay hidden', () => {
    const anchor = makeAnchor();
    render(<TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />);

    const card = document.body.querySelector('.template-preview');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-skimming')).toBe('false');
    expect(card?.getAttribute('data-frame')).toBe(String(hero));
    expect(document.body.querySelector('.template-preview-skimmer-line')).toBeNull();
    expect(document.body.querySelector('.template-preview-skimmer-pill')).toBeNull();

    const lastCall = thumbnailSpy.mock.calls.at(-1)?.[0];
    expect(lastCall.frameToDisplay).toBe(hero);
    expect(lastCall.inputProps.frame).toBe(hero);
  });

  it('scrubs frame, hairline, and live pill on anchor pointermove and resets on pointerleave', () => {
    const anchor = makeAnchor({ left: 20, width: 200 });
    render(<TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />);

    fireEvent.pointerMove(anchor, { clientX: 20 });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-skimming')).toBe('true');
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe('0');
    expect(document.body.querySelector('.template-preview-skimmer-pill')?.textContent).toBe(
      `f0 / ${duration}`,
    );
    expect((document.body.querySelector('.template-preview-skimmer-line') as HTMLElement)?.style.left).toBe(
      '0%',
    );

    fireEvent.pointerMove(anchor, { clientX: 120 });
    const midFrame = Math.round(0.5 * (duration - 1));
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(midFrame),
    );
    expect(document.body.querySelector('.template-preview-skimmer-pill')?.textContent).toBe(
      `f${midFrame} / ${duration}`,
    );
    expect((document.body.querySelector('.template-preview-skimmer-line') as HTMLElement)?.style.left).toBe(
      '50%',
    );
    expect(thumbnailSpy.mock.calls.at(-1)?.[0].frameToDisplay).toBe(midFrame);
    expect(thumbnailSpy.mock.calls.at(-1)?.[0].inputProps.frame).toBe(midFrame);

    fireEvent.pointerMove(anchor, { clientX: 220 });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(duration - 1),
    );
    expect(document.body.querySelector('.template-preview-skimmer-pill')?.textContent).toBe(
      `f${duration - 1} / ${duration}`,
    );

    fireEvent.pointerLeave(anchor);
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-skimming')).toBe('false');
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(String(hero));
    expect(document.body.querySelector('.template-preview-skimmer-line')).toBeNull();
    expect(document.body.querySelector('.template-preview-skimmer-pill')).toBeNull();
    expect(thumbnailSpy.mock.calls.at(-1)?.[0].frameToDisplay).toBe(hero);
  });

  it('scrubs directly on the preview stage element as well', () => {
    const anchor = makeAnchor();
    render(<TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />);

    const stage = document.body.querySelector('.template-preview-skimmer-stage') as HTMLElement;
    stage.getBoundingClientRect = () =>
      ({
        left: 100,
        top: 50,
        width: 160,
        height: 90,
        right: 260,
        bottom: 140,
        x: 100,
        y: 50,
        toJSON: () => ({}),
      }) as DOMRect;

    fireEvent.pointerMove(stage, { clientX: 140 });
    const expected = Math.round(0.25 * (duration - 1));
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(expected),
    );
    expect(document.body.querySelector('.template-preview-skimmer-pill')?.textContent).toBe(
      `f${expected} / ${duration}`,
    );

    fireEvent.pointerLeave(stage);
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(String(hero));
  });

  it('supports keyboard ArrowLeft/ArrowRight, Shift stepping, and Home/End scrubbing on focus', () => {
    const anchor = makeAnchor();
    render(<TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />);

    fireEvent.keyDown(anchor, { key: 'ArrowRight' });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-skimming')).toBe('true');
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(hero + 1),
    );

    fireEvent.keyDown(anchor, { key: 'ArrowLeft', shiftKey: true });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(hero - 9),
    );

    fireEvent.keyDown(anchor, { key: 'Home' });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe('0');

    fireEvent.keyDown(anchor, { key: 'End' });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(duration - 1),
    );
  });

  it('resets scrub state when switching to a different template source', () => {
    const anchor = makeAnchor({ left: 0, width: 100 });
    const { rerender } = render(
      <TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />,
    );

    fireEvent.pointerMove(anchor, { clientX: 0 });
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-skimming')).toBe('true');
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe('0');

    const nextHero = heroFrameFor(BUILTINS.lowerThird.defaultDurationInFrames);
    rerender(
      <TemplatePreview
        source={{ type: 'builtin', id: 'lowerThird' }}
        anchor={anchor}
        manifest={BUILTIN_CATALOG.lowerThird}
      />,
    );

    expect(document.body.querySelector('.template-preview')?.getAttribute('data-skimming')).toBe('false');
    expect(document.body.querySelector('.template-preview')?.getAttribute('data-frame')).toBe(
      String(nextHero),
    );
  });

  it('schedules zero timers or requestAnimationFrame calls while idle or scrubbing', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    const timeoutSpy = vi.spyOn(window, 'setTimeout');
    const intervalSpy = vi.spyOn(window, 'setInterval');
    try {
      const anchor = makeAnchor({ left: 0, width: 200 });
      render(
        <TemplatePreview source={{ type: 'builtin', id: 'title' }} anchor={anchor} manifest={manifest} />,
      );
      fireEvent.pointerMove(anchor, { clientX: 50 });
      fireEvent.pointerLeave(anchor);
      expect(rafSpy).not.toHaveBeenCalled();
      expect(timeoutSpy).not.toHaveBeenCalled();
      expect(intervalSpy).not.toHaveBeenCalled();
    } finally {
      rafSpy.mockRestore();
      timeoutSpy.mockRestore();
      intervalSpy.mockRestore();
    }
  });
});
