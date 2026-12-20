import { BUILTIN_CATALOG, type MotionClip, materializeProps } from '@motion-studio/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearKeyframeClipboard, KeyframeClipboardBar } from './KeyframeClipboardBar';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async () => ({ ok: true })) }));
vi.mock('../state/store', () => ({
  useEditor: {
    getState: () => ({ dispatch }),
  },
}));

function makeClip(overrides: Partial<MotionClip> = {}): MotionClip {
  return {
    id: 'clip_a',
    trackId: 'trk_v1',
    kind: 'motion',
    start: 0,
    in: 0,
    length: 60,
    designDurationInFrames: 120,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values: {},
    keys: {},
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  clearKeyframeClipboard();
  dispatch.mockClear();
});

describe('KeyframeClipboardBar', () => {
  it('disables keyframe actions when the clip has no visible keys and clipboard is empty', () => {
    render(<KeyframeClipboardBar clip={makeClip()} />);
    expect((screen.getByRole('button', { name: 'Copy Keys' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Paste Keys/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Reverse Keys' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Scale timing 0.5×' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Scale timing 1.5×' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Smooth All' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Pop All' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('copies keys from one clip and pastes them onto another clip via dispatch', () => {
    const source = makeClip({
      id: 'clip_src',
      in: 10,
      length: 50,
      keys: {
        x: [
          { at: 10, value: -100, ease: 'easeOut' },
          { at: 30, value: 0, ease: 'linear' },
        ],
      },
    });
    const target = makeClip({
      id: 'clip_dst',
      in: 20,
      length: 40,
      keys: {
        x: [{ at: 25, value: 42, ease: 'linear' }],
      },
    });

    const { rerender } = render(<KeyframeClipboardBar clip={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy Keys' }));
    expect(screen.getByRole('button', { name: 'Paste Keys (2)' })).toBeTruthy();

    rerender(<KeyframeClipboardBar clip={target} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paste Keys (2)' }));

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      [
        { op: 'key.remove', id: 'clip_dst', channel: 'x', at: 25 },
        { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 20, value: -100, ease: 'easeOut' } },
        { op: 'key.set', id: 'clip_dst', channel: 'x', key: { at: 40, value: 0, ease: 'linear' } },
      ],
      'Paste keyframes',
    );
  });

  it('dispatches reverse, retime (0.5× / 1.5×), Smooth All, and Pop All commands', () => {
    const clip = makeClip({
      keys: {
        x: [
          { at: 0, value: 0, ease: 'linear' },
          { at: 20, value: 100, ease: 'linear' },
        ],
      },
    });
    render(<KeyframeClipboardBar clip={clip} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reverse Keys' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 0, value: 100, ease: 'linear' } },
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 20, value: 0, ease: 'linear' } },
      ],
      'Reverse keyframes',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Scale timing 0.5×' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.remove', id: 'clip_a', channel: 'x', at: 20 },
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 10, value: 100, ease: 'linear' } },
      ],
      'Scale keyframe timing 0.5×',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Scale timing 1.5×' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.remove', id: 'clip_a', channel: 'x', at: 20 },
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 30, value: 100, ease: 'linear' } },
      ],
      'Scale keyframe timing 1.5×',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Smooth All' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 0, value: 0, ease: 'easeInOut' } },
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 20, value: 100, ease: 'easeInOut' } },
      ],
      'Smooth all keyframes',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pop All' }));
    expect(dispatch).toHaveBeenLastCalledWith(
      [
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 0, value: 0, ease: 'backOut' } },
        { op: 'key.set', id: 'clip_a', channel: 'x', key: { at: 20, value: 100, ease: 'backOut' } },
      ],
      'Pop all keyframes',
    );
  });
});
