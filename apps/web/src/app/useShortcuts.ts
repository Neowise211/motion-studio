import { useEffect, useRef } from 'react';

export type ShortcutGroup = {
  title: string;
  items: { keys: string; label: string }[];
};

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Playback & Navigation',
    items: [
      { keys: 'Space', label: 'Play / pause' },
      { keys: 'J / K / L', label: 'Back 15f / pause / play or +15f' },
      { keys: '←  →', label: 'Step 1 frame' },
      { keys: 'Shift + ←  →', label: 'Step 10 frames' },
      { keys: 'Home / End', label: 'Jump to first / last frame' },
    ],
  },
  {
    title: 'Preview & History',
    items: [
      { keys: 'G', label: 'Cycle guide overlay' },
      { keys: '⌘ / Ctrl + Z', label: 'Undo' },
      { keys: 'Shift + ⌘ / Ctrl + Z', label: 'Redo' },
      { keys: 'Ctrl + Y', label: 'Redo' },
      { keys: '?', label: 'Toggle this help' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: 'S', label: 'Split selection at playhead' },
      { keys: 'M', label: 'Add marker' },
      { keys: 'K (paused + clip)', label: 'Add keyframe on selected clip' },
      { keys: 'T', label: 'Toggle transition' },
      { keys: '⌘ / Ctrl + C / V / D', label: 'Copy / paste / duplicate' },
      { keys: 'Delete / Backspace', label: 'Remove selected item' },
    ],
  },
];

export type ShortcutHandlers = {
  onTogglePlay: () => void;
  onPause: () => void;
  onStepFrames: (delta: number) => void;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  onShuttleBack: () => void;
  onShuttleForward: () => void;
  onCycleGuides: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleHelp: () => void;
  onCloseHelp?: () => void;
  isHelpOpen?: () => boolean;
  /** Return true to defer bare `k` to timeline keyframing when paused with a single unlocked clip selected. */
  shouldDeferK?: () => boolean;
  enabled?: boolean;
};

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (
    target.closest(
      'input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])',
    )
  )
    return true;
  return false;
}

function isInDialog(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('dialog'));
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const enabled = handlers.enabled !== false;

  useEffect(() => {
    if (!enabled) return;

    function handleCapture(event: KeyboardEvent) {
      const current = handlersRef.current;
      if (event.isComposing || event.altKey) return;

      // Always allow Escape to close the shortcuts help dialog.
      if (event.key === 'Escape' && current.isHelpOpen?.()) {
        event.preventDefault();
        event.stopPropagation();
        current.onCloseHelp?.();
        return;
      }

      if (isEditableTarget(event.target) || isInDialog(event.target)) return;
      if (event.metaKey || event.ctrlKey) return;

      // Unified help modal takes precedence over the timeline-only popover.
      if (event.key === '?' && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        current.onToggleHelp();
        return;
      }

      // Pause on K unless the timeline has a paused, single unlocked clip selected for keyframing.
      if (event.key.toLowerCase() === 'k' && !event.repeat && !current.shouldDeferK?.()) {
        event.preventDefault();
        event.stopPropagation();
        current.onPause();
      }
    }

    function handleBubble(event: KeyboardEvent) {
      const current = handlersRef.current;
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      if (isEditableTarget(event.target) || isInDialog(event.target)) return;

      const key = event.key.toLowerCase();

      // History shortcuts: Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y.
      if (event.metaKey || event.ctrlKey) {
        if (event.repeat) return;
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) current.onRedo();
          else current.onUndo();
          return;
        }
        if (key === 'y' && !event.shiftKey) {
          event.preventDefault();
          current.onRedo();
          return;
        }
        return;
      }

      if (event.key === ' ') {
        if (event.repeat) return;
        if (event.target instanceof HTMLElement && event.target.closest('button, a[href]')) return;
        event.preventDefault();
        current.onTogglePlay();
        return;
      }

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const magnitude = event.shiftKey ? 10 : 1;
        current.onStepFrames(event.key === 'ArrowLeft' ? -magnitude : magnitude);
        return;
      }

      if (event.key === 'Home' && !event.repeat) {
        event.preventDefault();
        current.onJumpStart();
        return;
      }

      if (event.key === 'End' && !event.repeat) {
        event.preventDefault();
        current.onJumpEnd();
        return;
      }

      if (key === 'j') {
        event.preventDefault();
        current.onShuttleBack();
        return;
      }

      if (key === 'k' && !event.repeat) {
        if (!current.shouldDeferK?.()) {
          event.preventDefault();
          current.onPause();
        }
        return;
      }

      if (key === 'l') {
        event.preventDefault();
        current.onShuttleForward();
        return;
      }

      if (key === 'g' && !event.repeat && !event.shiftKey) {
        event.preventDefault();
        current.onCycleGuides();
        return;
      }

      if (event.key === '?' && !event.repeat) {
        event.preventDefault();
        current.onToggleHelp();
      }
    }

    window.addEventListener('keydown', handleCapture, true);
    window.addEventListener('keydown', handleBubble);
    return () => {
      window.removeEventListener('keydown', handleCapture, true);
      window.removeEventListener('keydown', handleBubble);
    };
  }, [enabled]);
}
