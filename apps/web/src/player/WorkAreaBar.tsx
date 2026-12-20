import { useEffect, useMemo, useRef, useState } from 'react';
import { playhead } from '../state/store';
import {
  clampWorkArea,
  clearWorkArea,
  DEFAULT_WORK_AREA,
  formatWorkAreaDuration,
  formatWorkAreaTimecode,
  nextLoopFrame,
  setMarkIn,
  setMarkOut,
  type WorkAreaRange,
  workAreaDuration,
} from './workArea';
import './workAreaBar.css';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.isContentEditable ||
      target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role="textbox"]'),
  );
}

export function WorkAreaBar({ fps, durationInFrames }: { fps: number; durationInFrames: number }) {
  const [rawRange, setRawRange] = useState<WorkAreaRange>(DEFAULT_WORK_AREA);
  const range = useMemo(() => clampWorkArea(rawRange, durationInFrames), [rawRange, durationInFrames]);
  const rangeRef = useRef(range);
  const durationRef = useRef(durationInFrames);

  rangeRef.current = range;
  durationRef.current = durationInFrames;

  const markIn = (frame = playhead.frame) => {
    setRawRange((current) => setMarkIn(current, frame, durationRef.current));
  };

  const markOut = (frame = playhead.frame) => {
    setRawRange((current) => setMarkOut(current, frame, durationRef.current));
  };

  const clear = () => {
    setRawRange(clearWorkArea());
  };

  const toggleLoop = () => {
    setRawRange((current) => ({ ...current, loopEnabled: !current.loopEnabled }));
  };

  const jumpIn = () => {
    playhead.seek(range.inFrame ?? 0);
  };

  const jumpOut = () => {
    const fallback = Math.max(0, durationInFrames - 1);
    playhead.seek(range.outFrame ?? fallback);
  };

  useEffect(() => {
    const unsubscribe = playhead.subscribe((frame) => {
      if (!playhead.playing) return;
      const current = rangeRef.current;
      if (!current.loopEnabled || current.outFrame === null) return;
      const target = nextLoopFrame(frame, current, durationRef.current);
      if (target !== null && target !== frame) {
        playhead.seek(target);
      }
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey) {
        return;
      }
      if (isEditableTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (event.altKey) {
        if (!event.shiftKey && (key === 'x' || event.code === 'KeyX')) {
          event.preventDefault();
          setRawRange(clearWorkArea());
        }
        return;
      }
      if (event.shiftKey) return;
      if (key === 'i') {
        event.preventDefault();
        setRawRange((current) => setMarkIn(current, playhead.frame, durationRef.current));
      } else if (key === 'o') {
        event.preventDefault();
        setRawRange((current) => setMarkOut(current, playhead.frame, durationRef.current));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const hasRange = range.inFrame !== null || range.outFrame !== null;
  const effectiveIn = range.inFrame ?? 0;
  const effectiveOut = range.outFrame ?? Math.max(0, durationInFrames - 1);
  const spanFrames = workAreaDuration(range, durationInFrames);
  const badgeText = `In ${formatWorkAreaTimecode(effectiveIn, fps)} → Out ${formatWorkAreaTimecode(effectiveOut, fps)} · ${formatWorkAreaDuration(spanFrames, fps)}`;

  return (
    <div className="ms-work-area" role="toolbar" aria-label="Work area controls">
      <div className="ms-work-area-controls">
        <button
          type="button"
          aria-label="Jump to In"
          title="Jump to In point"
          disabled={durationInFrames <= 0}
          onClick={jumpIn}
        >
          ↦I
        </button>
        <button
          type="button"
          aria-label="Mark In"
          title="Mark In (I)"
          data-active={range.inFrame !== null ? 'true' : 'false'}
          disabled={durationInFrames <= 0}
          onClick={() => markIn()}
        >
          I
        </button>
        <button
          type="button"
          aria-label="Mark Out"
          title="Mark Out (O)"
          data-active={range.outFrame !== null ? 'true' : 'false'}
          disabled={durationInFrames <= 0}
          onClick={() => markOut()}
        >
          O
        </button>
        <button
          type="button"
          aria-label="Jump to Out"
          title="Jump to Out point"
          disabled={durationInFrames <= 0}
          onClick={jumpOut}
        >
          O↦
        </button>
        <button
          type="button"
          aria-label="Clear work area"
          title="Clear work area (Alt+X)"
          disabled={!hasRange && !range.loopEnabled}
          onClick={clear}
        >
          X
        </button>
        <button
          type="button"
          aria-label="Loop work area"
          aria-pressed={range.loopEnabled}
          title="Loop work area range"
          onClick={toggleLoop}
        >
          Loop
        </button>
      </div>
      <output
        className="ms-work-area-badge"
        data-custom={hasRange ? 'true' : 'false'}
        aria-label="Work area range"
      >
        {badgeText}
      </output>
    </div>
  );
}
