// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playhead } from '../state/store';
import { WorkAreaBar } from './WorkAreaBar';

const seekSpy = vi.fn();

beforeEach(() => {
  playhead.frame = 0;
  playhead.playing = false;
  playhead.listeners.clear();
  seekSpy.mockReset();
  playhead.seek = seekSpy;
});

afterEach(() => {
  cleanup();
  playhead.listeners.clear();
});

describe('WorkAreaBar', () => {
  it('marks In/Out points, displays the live badge, jumps, and clears', () => {
    render(<WorkAreaBar fps={30} durationInFrames={600} />);

    playhead.frame = 150;
    fireEvent.click(screen.getByRole('button', { name: 'Mark In' }));

    playhead.frame = 285;
    fireEvent.click(screen.getByRole('button', { name: 'Mark Out' }));

    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:05:00 → Out 00:09:15 · 4.5s');

    fireEvent.click(screen.getByRole('button', { name: 'Jump to In' }));
    expect(seekSpy).toHaveBeenLastCalledWith(150);

    fireEvent.click(screen.getByRole('button', { name: 'Jump to Out' }));
    expect(seekSpy).toHaveBeenLastCalledWith(285);

    fireEvent.click(screen.getByRole('button', { name: 'Clear work area' }));
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:00:00 → Out 00:19:29 · 20.0s');
    expect(screen.getByRole('button', { name: 'Clear work area' }).hasAttribute('disabled')).toBe(true);
  });

  it('seeks back to inFrame when playing past outFrame with loop enabled', () => {
    render(<WorkAreaBar fps={30} durationInFrames={600} />);

    playhead.frame = 150;
    fireEvent.click(screen.getByRole('button', { name: 'Mark In' }));
    playhead.frame = 285;
    fireEvent.click(screen.getByRole('button', { name: 'Mark Out' }));

    // Loop off: no seek
    playhead.playing = true;
    act(() => playhead.set(285));
    expect(seekSpy).not.toHaveBeenCalled();

    // Enable loop: paused still does not seek
    const loopButton = screen.getByRole('button', { name: 'Loop work area' });
    fireEvent.click(loopButton);
    expect(loopButton.getAttribute('aria-pressed')).toBe('true');

    playhead.playing = false;
    act(() => playhead.set(290));
    expect(seekSpy).not.toHaveBeenCalled();

    // Playing before outFrame does not seek
    playhead.playing = true;
    act(() => playhead.set(284));
    expect(seekSpy).not.toHaveBeenCalled();

    // Playing at outFrame seeks back to inFrame
    act(() => playhead.set(285));
    expect(seekSpy).toHaveBeenCalledTimes(1);
    expect(seekSpy).toHaveBeenCalledWith(150);
  });

  it('does not loop-seek into the same frame for a zero-length range', () => {
    render(<WorkAreaBar fps={30} durationInFrames={300} />);

    playhead.frame = 100;
    fireEvent.click(screen.getByRole('button', { name: 'Mark In' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Loop work area' }));

    playhead.playing = true;
    act(() => playhead.set(100));
    expect(seekSpy).not.toHaveBeenCalled();
  });

  it('handles i, o, and Alt+x shortcuts while ignoring editable fields', () => {
    render(
      <div>
        <input aria-label="Prompt" />
        <textarea aria-label="Notes" />
        <WorkAreaBar fps={30} durationInFrames={600} />
      </div>,
    );

    playhead.frame = 60;
    fireEvent.keyDown(screen.getByLabelText('Prompt'), { key: 'i' });
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'o' });
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:00:00 → Out 00:19:29 · 20.0s');

    fireEvent.keyDown(window, { key: 'i' });
    playhead.frame = 180;
    fireEvent.keyDown(window, { key: 'o' });
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:02:00 → Out 00:06:00 · 4.0s');

    // Ctrl+I or Meta+O should be ignored
    playhead.frame = 300;
    fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'o', metaKey: true });
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:02:00 → Out 00:06:00 · 4.0s');

    // Alt+X clears (also works with Option+X key code)
    fireEvent.keyDown(window, { key: '≈', code: 'KeyX', altKey: true });
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:00:00 → Out 00:19:29 · 20.0s');
  });

  it('clamps active work-area markers when timeline duration shrinks', () => {
    const { rerender } = render(<WorkAreaBar fps={30} durationInFrames={600} />);
    playhead.frame = 150;
    fireEvent.click(screen.getByRole('button', { name: 'Mark In' }));
    playhead.frame = 285;
    fireEvent.click(screen.getByRole('button', { name: 'Mark Out' }));

    rerender(<WorkAreaBar fps={30} durationInFrames={120} />);
    expect(screen.getByLabelText('Work area range').textContent).toBe('In 00:03:29 → Out 00:03:29 · 0.0s');
  });
});
