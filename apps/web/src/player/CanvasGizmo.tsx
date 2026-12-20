import { type Clip, type Project, sourceFrameAt } from '@motion-studio/core';
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { playhead, useEditor } from '../state/store';
import {
  buildTransformCommands,
  clientDeltaToCompDelta,
  clientPointToCompPoint,
  clipBaseBox,
  computeRotationFromPointer,
  computeScaleFromCorner,
  type FittedRect,
  fittedStageRect,
  formatHudLabel,
  type GizmoMode,
  type GizmoTransform,
  getGizmoTargetClip,
  type Point,
  readClipTransform,
  type SnapGuide,
  snapPosition,
} from './gizmoMath';
import './canvasGizmo.css';

const EMPTY_SELECTION: string[] = [];
const DRAG_LABELS: Record<GizmoMode, string> = {
  move: 'Move clip',
  scale: 'Scale clip',
  rotate: 'Rotate clip',
};

const CORNERS = [
  { id: 'tl', label: 'Scale clip (top-left)', sx: -1, sy: -1, cursor: 'nwse' },
  { id: 'tr', label: 'Scale clip (top-right)', sx: 1, sy: -1, cursor: 'nesw' },
  { id: 'br', label: 'Scale clip (bottom-right)', sx: 1, sy: 1, cursor: 'nwse' },
  { id: 'bl', label: 'Scale clip (bottom-left)', sx: -1, sy: 1, cursor: 'nesw' },
] as const;

type DragState = {
  mode: GizmoMode;
  pointerId: number;
  clip: Clip;
  sourceFrame: number;
  startClient: Point;
  startPointer: Point;
  stageRect: DOMRect;
  before: GizmoTransform;
  draft: GizmoTransform;
  guides: SnapGuide[];
};

const subscribePlayhead = (notify: () => void) => playhead.subscribe(notify);
const getPlayheadFrame = () => playhead.frame;
const getServerPlayheadFrame = () => 0;

function rotateAround(cx: number, cy: number, lx: number, ly: number, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  };
}

export function CanvasGizmo({
  project,
  playing = false,
  disabled = false,
}: {
  project: Project;
  playing?: boolean;
  disabled?: boolean;
}) {
  const selection = useEditor((s) => s.selection) ?? EMPTY_SELECTION;
  const frame = useSyncExternalStore(subscribePlayhead, getPlayheadFrame, getServerPlayheadFrame);
  const overlayRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [enabled, setEnabled] = useState(true);
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  const target = playing || disabled ? null : getGizmoTargetClip(project, selection, frame);
  const hasTarget = target !== null;

  useLayoutEffect(() => {
    if (!hasTarget) return;
    const el = overlayRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setContainer((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasTarget]);

  // Cancel active drag cleanly if the clip stops being eligible or user presses Escape.
  useEffect(() => {
    if (!target && dragRef.current) {
      setDrag(null);
    }
  }, [target]);

  useEffect(() => {
    if (!drag) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrag(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drag]);

  if (!target) return null;

  const sourceFrame = sourceFrameAt(target, frame);
  const baseTransform = readClipTransform(target, sourceFrame);
  const active = drag && drag.clip.id === target.id ? drag.draft : baseTransform;
  const guides = drag && drag.clip.id === target.id ? drag.guides : [];
  const fitted: FittedRect = fittedStageRect(
    container.width,
    container.height,
    project.width,
    project.height,
  );
  const hasStage = fitted.width > 0 && fitted.height > 0;
  // Screen-space pixel ratio expressed in composition pixels so handles stay crisp at any size.
  const unit = hasStage ? project.width / fitted.width : 1;

  const baseBox = clipBaseBox(project, target);
  const halfW = (baseBox.width * active.scale) / 2;
  const halfH = (baseBox.height * active.scale) / 2;
  const cx = project.width / 2 + active.x;
  const cy = project.height / 2 + active.y;
  const corners = CORNERS.map((corner) => ({
    ...corner,
    point: rotateAround(cx, cy, corner.sx * halfW, corner.sy * halfH, active.rotate),
  }));
  const topMid = rotateAround(cx, cy, 0, -halfH, active.rotate);
  const rotHandle = rotateAround(cx, cy, 0, -halfH - 28 * unit, active.rotate);
  const hudAnchor = rotateAround(cx, cy, 0, halfH, active.rotate);
  const polygonPoints = corners.map((c) => `${c.point.x},${c.point.y}`).join(' ');

  function startDrag(mode: GizmoMode, event: ReactPointerEvent<SVGElement>) {
    if (event.button !== 0 || !enabled) return;
    const svg = svgRef.current;
    if (!svg || !target) return;
    event.preventDefault();
    event.stopPropagation();
    const stageRect = svg.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;
    const startPointer = clientPointToCompPoint(
      event.clientX,
      event.clientY,
      stageRect,
      project.width,
      project.height,
    );
    const next: DragState = {
      mode,
      pointerId: event.pointerId,
      clip: target,
      sourceFrame,
      startClient: { x: event.clientX, y: event.clientY },
      startPointer,
      stageRect,
      before: baseTransform,
      draft: baseTransform,
      guides: [],
    };
    dragRef.current = next;
    setDrag(next);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic or canceled pointers may not be active for capture.
    }
  }

  function updateDrag(event: ReactPointerEvent<SVGElement>) {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const center: Point = {
      x: project.width / 2 + current.before.x,
      y: project.height / 2 + current.before.y,
    };
    if (current.mode === 'move') {
      const delta = clientDeltaToCompDelta(
        event.clientX - current.startClient.x,
        event.clientY - current.startClient.y,
        current.stageRect,
        project.width,
        project.height,
      );
      const snapped = snapPosition(
        current.before.x + delta.x,
        current.before.y + delta.y,
        project.width,
        project.height,
        { disabled: event.altKey },
      );
      const next: DragState = {
        ...current,
        draft: { ...current.before, x: snapped.x, y: snapped.y },
        guides: snapped.guides,
      };
      dragRef.current = next;
      setDrag(next);
      return;
    }
    const pointer = clientPointToCompPoint(
      event.clientX,
      event.clientY,
      current.stageRect,
      project.width,
      project.height,
    );
    if (current.mode === 'scale') {
      const scale = computeScaleFromCorner(center, current.startPointer, pointer, current.before.scale, {
        shift: event.shiftKey,
      });
      const next: DragState = {
        ...current,
        draft: { ...current.before, scale },
        guides: [],
      };
      dragRef.current = next;
      setDrag(next);
      return;
    }
    const rotate = computeRotationFromPointer(center, current.startPointer, pointer, current.before.rotate, {
      shift: event.shiftKey,
    });
    const next: DragState = {
      ...current,
      draft: { ...current.before, rotate },
      guides: [],
    };
    dragRef.current = next;
    setDrag(next);
  }

  function finishDrag(event: ReactPointerEvent<SVGElement>, commit: boolean) {
    const current = dragRef.current;
    if (!current || event.pointerId !== current.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }
    } catch {
      // Capture may already have been released.
    }
    dragRef.current = null;
    setDrag(null);
    if (!commit) return;
    const commands = buildTransformCommands(current.clip, current.sourceFrame, current.before, current.draft);
    if (commands.length > 0) {
      void useEditor.getState().dispatch(commands, DRAG_LABELS[current.mode]);
    }
  }

  const strokeW = 1.5 * unit;
  const handleHalf = 5 * unit;
  const handleHit = 10 * unit;
  const cross = 6 * unit;
  const rotRadius = 5.5 * unit;
  const rotHit = 12 * unit;

  const hudLeftPct = Math.min(92, Math.max(8, (hudAnchor.x / project.width) * 100));
  const hudTopPct = Math.min(88, Math.max(6, (hudAnchor.y / project.height) * 100));

  return (
    <section ref={overlayRef} className="ms-gizmo-overlay" aria-label="Transform gizmo">
      <button
        type="button"
        className="ms-gizmo-toggle"
        aria-pressed={enabled}
        aria-label="Toggle canvas transform gizmo"
        onClick={() => setEnabled((prev) => !prev)}
      >
        Gizmo {enabled ? 'On' : 'Off'}
      </button>

      {enabled && hasStage && (
        <div
          className="ms-gizmo-stage"
          data-dragging={drag?.mode ?? undefined}
          style={{
            left: fitted.x,
            top: fitted.y,
            width: fitted.width,
            height: fitted.height,
          }}
        >
          <svg
            ref={svgRef}
            className="ms-gizmo-svg"
            viewBox={`0 0 ${project.width} ${project.height}`}
            aria-label="Canvas transform controls"
          >
            {/* Smart alignment guides */}
            {guides.map((guide) => {
              const isCenter = guide.pos === 0;
              const className = `ms-gizmo-guide ${isCenter ? 'ms-gizmo-guide-center' : 'ms-gizmo-guide-other'}`;
              const dash = isCenter ? undefined : `${6 * unit} ${4 * unit}`;
              if (guide.axis === 'x') {
                const gx = project.width / 2 + guide.pos;
                return (
                  <line
                    key={`x-${guide.label}`}
                    data-testid="gizmo-guide"
                    data-axis="x"
                    data-label={guide.label}
                    className={className}
                    x1={gx}
                    y1={0}
                    x2={gx}
                    y2={project.height}
                    strokeWidth={1.25 * unit}
                    strokeDasharray={dash}
                  />
                );
              }
              const gy = project.height / 2 + guide.pos;
              return (
                <line
                  key={`y-${guide.label}`}
                  data-testid="gizmo-guide"
                  data-axis="y"
                  data-label={guide.label}
                  className={className}
                  x1={0}
                  y1={gy}
                  x2={project.width}
                  y2={gy}
                  strokeWidth={1.25 * unit}
                  strokeDasharray={dash}
                />
              );
            })}

            {/* Move box */}
            {/* biome-ignore lint/a11y/useSemanticElements: SVG polygon drag handle cannot be an HTML button */}
            <polygon
              className="ms-gizmo-outline"
              points={polygonPoints}
              strokeWidth={strokeW}
              role="button"
              tabIndex={-1}
              aria-label="Move clip"
              onPointerDown={(e) => startDrag('move', e)}
              onPointerMove={updateDrag}
              onPointerUp={(e) => finishDrag(e, true)}
              onPointerCancel={(e) => finishDrag(e, false)}
            />

            {/* Center crosshair */}
            <line
              className="ms-gizmo-center-line"
              x1={cx - cross}
              y1={cy}
              x2={cx + cross}
              y2={cy}
              strokeWidth={strokeW}
            />
            <line
              className="ms-gizmo-center-line"
              x1={cx}
              y1={cy - cross}
              x2={cx}
              y2={cy + cross}
              strokeWidth={strokeW}
            />

            {/* Rotation stem & handle */}
            <line
              className="ms-gizmo-stem"
              x1={topMid.x}
              y1={topMid.y}
              x2={rotHandle.x}
              y2={rotHandle.y}
              strokeWidth={strokeW}
            />
            <circle
              className="ms-gizmo-rotate-visual"
              cx={rotHandle.x}
              cy={rotHandle.y}
              r={rotRadius}
              strokeWidth={strokeW}
            />
            {/* biome-ignore lint/a11y/useSemanticElements: SVG circle drag handle cannot be an HTML button */}
            <circle
              className="ms-gizmo-hit ms-gizmo-hit-rotate"
              cx={rotHandle.x}
              cy={rotHandle.y}
              r={rotHit}
              role="button"
              tabIndex={-1}
              aria-label="Rotate clip"
              onPointerDown={(e) => startDrag('rotate', e)}
              onPointerMove={updateDrag}
              onPointerUp={(e) => finishDrag(e, true)}
              onPointerCancel={(e) => finishDrag(e, false)}
            />

            {/* Corner scale handles */}
            {corners.map((corner) => (
              <g key={corner.id}>
                <rect
                  className="ms-gizmo-handle-visual"
                  x={corner.point.x - handleHalf}
                  y={corner.point.y - handleHalf}
                  width={handleHalf * 2}
                  height={handleHalf * 2}
                  strokeWidth={strokeW}
                  transform={`rotate(${active.rotate} ${corner.point.x} ${corner.point.y})`}
                />
                {/* biome-ignore lint/a11y/useSemanticElements: SVG rect drag handle cannot be an HTML button */}
                <rect
                  className={`ms-gizmo-hit ms-gizmo-hit-scale-${corner.cursor}`}
                  x={corner.point.x - handleHit}
                  y={corner.point.y - handleHit}
                  width={handleHit * 2}
                  height={handleHit * 2}
                  transform={`rotate(${active.rotate} ${corner.point.x} ${corner.point.y})`}
                  role="button"
                  tabIndex={-1}
                  aria-label={corner.label}
                  onPointerDown={(e) => startDrag('scale', e)}
                  onPointerMove={updateDrag}
                  onPointerUp={(e) => finishDrag(e, true)}
                  onPointerCancel={(e) => finishDrag(e, false)}
                />
              </g>
            ))}
          </svg>

          {/* Guide pills */}
          {guides.map((guide) => {
            const isCenter = guide.pos === 0;
            const style =
              guide.axis === 'x'
                ? { left: `${((project.width / 2 + guide.pos) / project.width) * 100}%`, top: '12px' }
                : { left: '36px', top: `${((project.height / 2 + guide.pos) / project.height) * 100}%` };
            return (
              <span
                key={`pill-${guide.axis}-${guide.label}`}
                className={`ms-gizmo-guide-label ${isCenter ? 'ms-gizmo-guide-label-center' : 'ms-gizmo-guide-label-other'}`}
                style={style}
              >
                {guide.label}
              </span>
            );
          })}

          {/* Live HUD badge during drag */}
          {drag && (
            <div
              className="ms-gizmo-hud"
              data-testid="gizmo-hud"
              style={{ left: `${hudLeftPct}%`, top: `${hudTopPct}%` }}
            >
              {formatHudLabel(drag.mode, active)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
