import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ShortcutHandlers, useShortcuts } from './useShortcuts';

function createHandlers(overrides: Partial<ShortcutHandlers> = {}): ShortcutHandlers {
  return {
    onTogglePlay: vi.fn(),
    onPause: vi.fn(),
    onStepFrames: vi.fn(),
    onJumpStart: vi.fn(),
    onJumpEnd: vi.fn(),
    onShuttleBack: vi.fn(),
    onShuttleForward: vi.fn(),
    onCycleGuides: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onToggleHelp: vi.fn(),
    onCloseHelp: vi.fn(),
    isHelpOpen: vi.fn(() => false),
    shouldDeferK: vi.fn(() => false),
    ...overrides,
  };
}

describe('useShortcuts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fires playback, navigation, guide, help, and history shortcuts', () => {
    const handlers = createHandlers();
    renderHook(() => useShortcuts(handlers));

    fireEvent.keyDown(window, { key: ' ' });
    expect(handlers.onTogglePlay).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(window, { key: 'ArrowRight', shiftKey: true });
    expect(handlers.onStepFrames).toHaveBeenNthCalledWith(1, -1);
    expect(handlers.onStepFrames).toHaveBeenNthCalledWith(2, 1);
    expect(handlers.onStepFrames).toHaveBeenNthCalledWith(3, -10);
    expect(handlers.onStepFrames).toHaveBeenNthCalledWith(4, 10);

    fireEvent.keyDown(window, { key: 'Home' });
    fireEvent.keyDown(window, { key: 'End' });
    expect(handlers.onJumpStart).toHaveBeenCalledTimes(1);
    expect(handlers.onJumpEnd).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'j' });
    fireEvent.keyDown(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'l' });
    expect(handlers.onShuttleBack).toHaveBeenCalledTimes(1);
    expect(handlers.onPause).toHaveBeenCalledTimes(1);
    expect(handlers.onShuttleForward).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'g' });
    expect(handlers.onCycleGuides).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(handlers.onUndo).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(handlers.onRedo).toHaveBeenCalledTimes(3);

    fireEvent.keyDown(window, { key: '?' });
    expect(handlers.onToggleHelp).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts while focused in inputs, textareas, selects, contentEditable, or dialogs', () => {
    const handlers = createHandlers();
    renderHook(() => useShortcuts(handlers));

    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const dialog = document.createElement('dialog');
    dialog.open = true;
    const dialogButton = document.createElement('button');
    dialog.appendChild(dialogButton);
    document.body.append(input, textarea, select, editable, dialog);

    for (const target of [input, textarea, select, editable, dialogButton]) {
      fireEvent.keyDown(target, { key: ' ' });
      fireEvent.keyDown(target, { key: 'ArrowRight' });
      fireEvent.keyDown(target, { key: 'Home' });
      fireEvent.keyDown(target, { key: 'End' });
      fireEvent.keyDown(target, { key: 'g' });
      fireEvent.keyDown(target, { key: 'j' });
      fireEvent.keyDown(target, { key: 'k' });
      fireEvent.keyDown(target, { key: 'l' });
      fireEvent.keyDown(target, { key: 'z', ctrlKey: true });
      fireEvent.keyDown(target, { key: 'z', metaKey: true, shiftKey: true });
      fireEvent.keyDown(target, { key: '?' });
    }

    expect(handlers.onTogglePlay).not.toHaveBeenCalled();
    expect(handlers.onStepFrames).not.toHaveBeenCalled();
    expect(handlers.onJumpStart).not.toHaveBeenCalled();
    expect(handlers.onJumpEnd).not.toHaveBeenCalled();
    expect(handlers.onCycleGuides).not.toHaveBeenCalled();
    expect(handlers.onShuttleBack).not.toHaveBeenCalled();
    expect(handlers.onPause).not.toHaveBeenCalled();
    expect(handlers.onShuttleForward).not.toHaveBeenCalled();
    expect(handlers.onUndo).not.toHaveBeenCalled();
    expect(handlers.onRedo).not.toHaveBeenCalled();
    expect(handlers.onToggleHelp).not.toHaveBeenCalled();
  });

  it('does not hijack Space on buttons and defers K when requested', () => {
    const handlers = createHandlers({ shouldDeferK: () => true });
    renderHook(() => useShortcuts(handlers));

    const button = document.createElement('button');
    document.body.appendChild(button);
    fireEvent.keyDown(button, { key: ' ' });
    expect(handlers.onTogglePlay).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'k' });
    expect(handlers.onPause).not.toHaveBeenCalled();
  });

  it('closes help dialog on Escape when open', () => {
    const handlers = createHandlers({ isHelpOpen: () => true });
    renderHook(() => useShortcuts(handlers));

    const dialog = document.createElement('dialog');
    dialog.open = true;
    const dialogButton = document.createElement('button');
    dialog.appendChild(dialogButton);
    document.body.appendChild(dialog);

    fireEvent.keyDown(dialogButton, { key: 'Escape' });
    expect(handlers.onCloseHelp).toHaveBeenCalledTimes(1);
  });
});
