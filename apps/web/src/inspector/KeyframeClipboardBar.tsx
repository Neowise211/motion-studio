import {
  buildBatchEaseCommands,
  buildPasteKeyframesCommands,
  buildRetimeKeyframesCommands,
  buildReverseKeyframesCommands,
  type Clip,
  type ClipKeyframeSnapshot,
  type Command,
  type Easing,
  extractClipKeyframes,
  type KeyChannel,
} from '@motion-studio/core';
import { useSyncExternalStore } from 'react';
import { useEditor } from '../state/store';
import './keyframeClipboard.css';

let clipboardSnapshot: ClipKeyframeSnapshot | null = null;
const clipboardListeners = new Set<() => void>();

function notifyClipboard() {
  for (const listener of clipboardListeners) listener();
}

function setClipboardSnapshot(next: ClipKeyframeSnapshot | null) {
  clipboardSnapshot = next;
  notifyClipboard();
}

export function clearKeyframeClipboard() {
  setClipboardSnapshot(null);
}

function subscribeClipboard(listener: () => void) {
  clipboardListeners.add(listener);
  return () => clipboardListeners.delete(listener);
}

function getClipboardSnapshot() {
  return clipboardSnapshot;
}

function visibleChannelKeyCounts(clip: Clip): { channels: KeyChannel[]; total: number; hasMulti: boolean } {
  const minAt = clip.in;
  const maxAt = clip.in + clip.length - 1;
  const channels: KeyChannel[] = [];
  let total = 0;
  let hasMulti = false;

  for (const [channel, keys] of Object.entries(clip.keys)) {
    if (!keys?.length) continue;
    const count = keys.filter((k) => k.at >= minAt && k.at <= maxAt).length;
    if (count > 0) {
      channels.push(channel as KeyChannel);
      total += count;
      if (count >= 2) hasMulti = true;
    }
  }

  return { channels, total, hasMulti };
}

export function KeyframeClipboardBar({ clip }: { clip: Clip }) {
  const clipboard = useSyncExternalStore(subscribeClipboard, getClipboardSnapshot);
  const { channels, total, hasMulti } = visibleChannelKeyCounts(clip);

  function dispatchCommands(commands: Command[], label: string) {
    if (!commands.length) return;
    void useEditor.getState().dispatch(commands, label);
  }

  function handleCopy() {
    const snap = extractClipKeyframes(clip);
    if (snap.totalKeys > 0) setClipboardSnapshot(snap);
  }

  function handlePaste() {
    if (!clipboard) return;
    const commands = buildPasteKeyframesCommands(clip, clipboard, { replaceExisting: true });
    dispatchCommands(commands, 'Paste keyframes');
  }

  function handleReverse() {
    const commands = channels.flatMap((ch) => buildReverseKeyframesCommands(clip, ch));
    dispatchCommands(commands, 'Reverse keyframes');
  }

  function handleRetime(scaleFactor: number) {
    const commands = channels.flatMap((ch) => buildRetimeKeyframesCommands(clip, ch, scaleFactor));
    dispatchCommands(commands, `Scale keyframe timing ${scaleFactor}×`);
  }

  function handleBatchEase(ease: Easing, label: string) {
    const commands = channels.flatMap((ch) => buildBatchEaseCommands(clip, ch, ease));
    dispatchCommands(commands, label);
  }

  const pasteTitle = clipboard
    ? `Paste ${clipboard.totalKeys} copied keyframe${clipboard.totalKeys === 1 ? '' : 's'}`
    : 'Copy keyframes from a clip first';

  return (
    <div className="motion-kf-bar" role="toolbar" aria-label="Keyframe tools">
      <div className="motion-kf-row">
        <button
          type="button"
          className="motion-kf-btn"
          disabled={total === 0}
          title={total === 0 ? 'No visible keyframes to copy' : `Copy ${total} keyframe(s)`}
          onClick={handleCopy}
        >
          Copy Keys
        </button>
        <button
          type="button"
          className={`motion-kf-btn${clipboard ? ' motion-kf-accent' : ''}`}
          disabled={!clipboard}
          title={pasteTitle}
          onClick={handlePaste}
        >
          {clipboard ? `Paste Keys (${clipboard.totalKeys})` : 'Paste Keys'}
        </button>
      </div>
      <div className="motion-kf-row">
        <button
          type="button"
          className="motion-kf-btn"
          disabled={!hasMulti}
          title="Reverse keyframe values across time"
          onClick={handleReverse}
        >
          Reverse Keys
        </button>
        <button
          type="button"
          className="motion-kf-btn"
          disabled={!hasMulti}
          title="Compress keyframe timing to 0.5×"
          aria-label="Scale timing 0.5×"
          onClick={() => handleRetime(0.5)}
        >
          0.5×
        </button>
        <button
          type="button"
          className="motion-kf-btn"
          disabled={!hasMulti}
          title="Stretch keyframe timing to 1.5×"
          aria-label="Scale timing 1.5×"
          onClick={() => handleRetime(1.5)}
        >
          1.5×
        </button>
      </div>
      <div className="motion-kf-row">
        <button
          type="button"
          className="motion-kf-btn"
          disabled={total === 0}
          title="Apply easeInOut to all keyframes"
          onClick={() => handleBatchEase('easeInOut', 'Smooth all keyframes')}
        >
          Smooth All
        </button>
        <button
          type="button"
          className="motion-kf-btn"
          disabled={total === 0}
          title="Apply backOut to all keyframes"
          onClick={() => handleBatchEase('backOut', 'Pop all keyframes')}
        >
          Pop All
        </button>
      </div>
    </div>
  );
}
