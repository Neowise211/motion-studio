import type { Project } from '@motion-studio/core';
import {
  type KeyboardEvent,
  type PointerEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { playhead, useEditor } from '../state/store';
import { clamp } from './geometry';
import {
  computeMinimapBars,
  formatMinimapTimecode,
  frameFromMinimapX,
  frameToMinimapPct,
} from './minimapMath';
import './timelineMinimap.css';

interface HoverState {
  frame: number;
  xPct: number;
}

const subscribePlayhead = (onStoreChange: () => void) => {
  const unsubscribe = playhead.subscribe(onStoreChange);
  return () => {
    unsubscribe();
  };
};

export function TimelineMinimap({ project }: { project: Project }) {
  const selection = useEditor((s) => s.selection);
  const currentFrame = useSyncExternalStore(
    subscribePlayhead,
    () => playhead.frame,
    () => playhead.frame,
  );
  const layout = useMemo(() => computeMinimapBars(project), [project]);
  const selectedIds = useMemo(() => new Set(selection), [selection]);
  const dragPointer = useRef<number | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);

  const maxFrame = Math.max(0, layout.totalFrames - 1);
  const playheadPct = frameToMinimapPct(currentFrame, layout.totalFrames);

  function readPointer(clientX: number, el: HTMLDivElement): HoverState {
    const rect = el.getBoundingClientRect();
    const xPct = rect.width > 0 ? clamp(((clientX - rect.left) / rect.width) * 100, 0, 100) : 0;
    const frame = frameFromMinimapX(clientX, rect.left, rect.width, layout.totalFrames);
    return { frame, xPct };
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || dragPointer.current !== null) return;
    dragPointer.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const point = readPointer(e.clientX, e.currentTarget);
    setHover(point);
    playhead.seek(point.frame);
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const point = readPointer(e.clientX, e.currentTarget);
    setHover(point);
    if (dragPointer.current === e.pointerId) playhead.seek(point.frame);
  }

  function endDrag(pointerId?: number) {
    if (pointerId === undefined || dragPointer.current === pointerId) dragPointer.current = null;
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = clamp(currentFrame - step, 0, maxFrame);
    else if (e.key === 'ArrowRight') next = clamp(currentFrame + step, 0, maxFrame);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = maxFrame;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    playhead.seek(next);
  }

  return (
    <div
      className="tl-minimap"
      role="slider"
      tabIndex={0}
      aria-label="Timeline overview minimap"
      aria-valuemin={0}
      aria-valuemax={maxFrame}
      aria-valuenow={clamp(currentFrame, 0, maxFrame)}
      aria-valuetext={`${formatMinimapTimecode(currentFrame)} (${currentFrame}f)`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => endDrag(e.pointerId)}
      onPointerCancel={(e) => endDrag(e.pointerId)}
      onLostPointerCapture={() => endDrag()}
      onPointerLeave={() => {
        if (dragPointer.current === null) setHover(null);
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="tl-minimap-lanes" aria-hidden="true">
        {layout.lanes.map((lane) => (
          <div
            key={lane.id}
            className="tl-minimap-lane"
            data-minimap-track={lane.id}
            data-kind={lane.kind}
            data-dim={lane.dimmed || undefined}
          >
            {lane.bars.map((bar) => (
              <div
                key={bar.id}
                className="tl-minimap-bar"
                data-minimap-clip={bar.id}
                data-selected={selectedIds.has(bar.id) || undefined}
                style={{
                  left: `${bar.xPct}%`,
                  width: `${bar.widthPct}%`,
                  backgroundColor: bar.color,
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="tl-minimap-markers" aria-hidden="true">
        {layout.markers.map((marker) => (
          <div
            key={marker.id}
            className="tl-minimap-marker"
            data-minimap-marker={marker.id}
            title={`${marker.label} · ${formatMinimapTimecode(marker.at)} (${marker.at}f)`}
            style={{ left: `${marker.xPct}%` }}
          />
        ))}
      </div>
      <div
        className="tl-minimap-playhead"
        data-minimap-playhead="true"
        aria-hidden="true"
        style={{ left: `${playheadPct}%` }}
      />
      {hover && (
        <div
          className="tl-minimap-tooltip"
          role="tooltip"
          data-align={hover.xPct < 10 ? 'left' : hover.xPct > 90 ? 'right' : 'center'}
          style={{ left: `${hover.xPct}%` }}
        >
          {formatMinimapTimecode(hover.frame)} · {hover.frame}f
        </div>
      )}
    </div>
  );
}
