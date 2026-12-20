import type { Easing } from '@motion-studio/core';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BEZIER_X_MAX,
  BEZIER_X_MIN,
  BEZIER_Y_MAX,
  BEZIER_Y_MIN,
  clampBezier,
  EASING_PRESETS,
  type EasingPreset,
  easingLabel,
  easingsEqual,
  easingToBezier,
  evalEasing,
  isOvershootEasing,
  type MutableBezierTuple,
  sampleEasingBounds,
  sampleEasingPath,
} from './easingPresets';

const CANVAS_W = 220;
const CANVAS_H = 148;
const PAD_X = 18;
const PAD_Y = 10;
const PLOT_W = CANVAS_W - PAD_X * 2;
const PLOT_H = CANVAS_H - PAD_Y * 2;
const Y_SPAN = BEZIER_Y_MAX - BEZIER_Y_MIN;

const toSvgX = (x: number): number => PAD_X + x * PLOT_W;
const toSvgY = (y: number): number => PAD_Y + (1 - (y - BEZIER_Y_MIN) / Y_SPAN) * PLOT_H;
const fromSvgX = (sx: number): number => (sx - PAD_X) / PLOT_W;
const fromSvgY = (sy: number): number => BEZIER_Y_MAX - ((sy - PAD_Y) / PLOT_H) * Y_SPAN;

const railPercent = (v: number): number => {
  const clamped = Math.min(BEZIER_Y_MAX, Math.max(BEZIER_Y_MIN, v));
  return ((clamped - BEZIER_Y_MIN) / Y_SPAN) * 100;
};

const round2 = (n: number): number => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};

function PresetThumb({
  preset,
  active,
  disabled,
  onSelect,
}: {
  preset: EasingPreset;
  active: boolean;
  disabled: boolean;
  onSelect: (easing: Easing) => void;
}) {
  const { d, y0, y1 } = useMemo(() => {
    const bounds = sampleEasingBounds(preset.easing, 40);
    const pad = Math.max(0.08, (bounds.max - bounds.min) * 0.08);
    const minY = bounds.min - (bounds.min < 0 ? pad * 0.5 : 0);
    const maxY = bounds.max + (bounds.max > 1 ? pad * 0.5 : 0);
    const w = 48;
    const h = 28;
    const py = 4;
    const px = 4;
    const toY = (v: number) => py + (1 - (v - minY) / Math.max(1e-6, maxY - minY)) * (h - py * 2);
    return {
      d: sampleEasingPath(preset.easing, {
        width: w,
        height: h,
        padX: px,
        padY: py,
        minY,
        maxY,
        samples: 40,
      }),
      y0: toY(0),
      y1: toY(1),
    };
  }, [preset.easing]);

  return (
    <button
      type="button"
      className="ms-curve-preset"
      aria-pressed={active}
      title={preset.description}
      disabled={disabled}
      onClick={() => onSelect(preset.easing)}
    >
      <svg viewBox="0 0 48 28" aria-hidden="true">
        <line x1="4" y1={y0} x2="44" y2={y0} className="ms-curve-preset-base" />
        <line x1="4" y1={y1} x2="44" y2={y1} className="ms-curve-preset-base" />
        <path d={d} className="ms-curve-preset-path" />
      </svg>
      <span>{preset.label}</span>
    </button>
  );
}

function BezierCoordInput({
  label,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? String(round2(value));
  const commit = (raw: string) => {
    setDraft(null);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(max, Math.max(min, parsed));
    if (Math.abs(clamped - value) > 0.0005) onCommit(clamped);
  };
  return (
    <label className="ms-curve-coord">
      <span>{label}</span>
      <input
        type="number"
        step="0.01"
        min={min}
        max={max}
        aria-label={`Bezier ${label}`}
        disabled={disabled}
        value={display}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(e.currentTarget.value);
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

export interface CurveEditorProps {
  value: Easing;
  /** Optional live preview callback invoked while dragging P1/P2 handles. */
  onPreview?: (ease: Easing) => void;
  /** Commit callback invoked on pointer-up, preset click, or numeric/keyboard edit. */
  onChange: (ease: Easing) => void;
  disabled?: boolean;
}

type HandleId = 1 | 2;

export function CurveEditor({ value, onPreview, onChange, disabled = false }: CurveEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<HandleId | null>(null);
  const [dragBezier, setDragBezier] = useState<MutableBezierTuple | null>(null);
  const dragBezierRef = useRef<MutableBezierTuple | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [scrubT, setScrubT] = useState<number>(0.5);
  const [scrubActive, setScrubActive] = useState(false);

  const activeEase: Easing = dragBezier ? { bezier: dragBezier } : value;
  const coords = dragBezier ?? easingToBezier(value);
  const [x1, y1, x2, y2] = coords;
  const isNamedNonBezier = typeof activeEase === 'string' && activeEase !== 'linear';
  const overshoot = isOvershootEasing(activeEase);

  const curvePath = useMemo(
    () =>
      sampleEasingPath(activeEase, {
        width: CANVAS_W,
        height: CANVAS_H,
        padX: PAD_X,
        padY: PAD_Y,
        minY: BEZIER_Y_MIN,
        maxY: BEZIER_Y_MAX,
        samples: 72,
      }),
    [activeEase],
  );

  const previewT = hoverT ?? scrubT;
  const previewVal = evalEasing(activeEase, previewT);
  const showGuide = hoverT !== null || scrubActive;

  const clientToBezierPoint = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = ((clientX - rect.left) / rect.width) * CANVAS_W;
    const sy = ((clientY - rect.top) / rect.height) * CANVAS_H;
    return [fromSvgX(sx), fromSvgY(sy)];
  };

  const updateHandleFromPoint = (handle: HandleId, clientX: number, clientY: number) => {
    const pt = clientToBezierPoint(clientX, clientY);
    if (!pt) return;
    const base = dragBezierRef.current ?? easingToBezier(value);
    const next: MutableBezierTuple =
      handle === 1
        ? clampBezier([pt[0], pt[1], base[2], base[3]], 2)
        : clampBezier([base[0], base[1], pt[0], pt[1]], 2);
    dragBezierRef.current = next;
    setDragBezier(next);
    onPreview?.({ bezier: next });
  };

  const finishDrag = () => {
    const final = dragBezierRef.current;
    dragBezierRef.current = null;
    setDragging(null);
    setDragBezier(null);
    if (final) onChange({ bezier: final });
  };

  const onHandlePointerDown = (handle: HandleId) => (e: ReactPointerEvent<SVGGElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.preventDefault();
    const initial = clampBezier(easingToBezier(value), 2);
    dragBezierRef.current = initial;
    setDragging(handle);
    setDragBezier(initial);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without an active browser pointer.
    }
  };

  const onHandlePointerMove = (handle: HandleId) => (e: ReactPointerEvent<SVGGElement>) => {
    if (dragging !== handle) return;
    e.stopPropagation();
    updateHandleFromPoint(handle, e.clientX, e.clientY);
  };

  const onHandlePointerUp = (handle: HandleId) => (e: ReactPointerEvent<SVGGElement>) => {
    if (dragging !== handle) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer events without an active browser pointer.
    }
    finishDrag();
  };

  const onHandleKeyDown = (handle: HandleId) => (e: ReactKeyboardEvent<SVGGElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = step;
    else if (e.key === 'ArrowDown') dy = -step;
    else return;
    e.preventDefault();
    const base = easingToBezier(value);
    const next: MutableBezierTuple =
      handle === 1
        ? clampBezier([base[0] + dx, base[1] + dy, base[2], base[3]], 2)
        : clampBezier([base[0], base[1], base[2] + dx, base[3] + dy], 2);
    onChange({ bezier: next });
  };

  const onSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragging !== null) return;
    const pt = clientToBezierPoint(e.clientX, e.clientY);
    if (!pt) return;
    setHoverT(Math.min(1, Math.max(0, round2(pt[0]))));
  };

  const commitCoord = (index: 0 | 1 | 2 | 3, nextValue: number) => {
    const next: MutableBezierTuple = [...easingToBezier(value)] as MutableBezierTuple;
    next[index] = nextValue;
    onChange({ bezier: clampBezier(next, 3) });
  };

  const yTop = toSvgY(1);
  const yBot = toSvgY(0);
  const xStart = toSvgX(0);
  const xEnd = toSvgX(1);
  const p1x = toSvgX(x1);
  const p1y = toSvgY(y1);
  const p2x = toSvgX(x2);
  const p2y = toSvgY(y2);
  const scrubX = toSvgX(previewT);
  const scrubY = toSvgY(previewVal);

  return (
    <div className="ms-curve-editor">
      <div className="ms-curve-head">
        <span className="ms-curve-title">{easingLabel(activeEase)}</span>
        <span className="ms-curve-tag">
          {activeEase === 'hold' ? 'Step' : overshoot ? 'Overshoot' : isNamedNonBezier ? 'Preset' : 'Bezier'}
        </span>
      </div>

      <div className="ms-curve-canvas-wrap">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
          className="ms-curve-svg"
          role="img"
          aria-label={`Easing curve editor: ${easingLabel(activeEase)}`}
          onPointerMove={onSvgPointerMove}
          onPointerLeave={() => setHoverT(null)}
        >
          {/* Overshoot zones above y=1 and below y=0 */}
          <rect
            x={xStart}
            y={PAD_Y}
            width={PLOT_W}
            height={yTop - PAD_Y}
            className="ms-curve-overshoot-band"
          />
          <rect
            x={xStart}
            y={yBot}
            width={PLOT_W}
            height={PAD_Y + PLOT_H - yBot}
            className="ms-curve-overshoot-band"
          />

          {/* Vertical grid */}
          {[0.25, 0.5, 0.75].map((t) => (
            <line
              key={t}
              x1={toSvgX(t)}
              y1={PAD_Y}
              x2={toSvgX(t)}
              y2={PAD_Y + PLOT_H}
              className="ms-curve-grid-line"
            />
          ))}

          {/* Safe range boundaries y=0 and y=1 */}
          <line x1={xStart} y1={yTop} x2={xEnd} y2={yTop} className="ms-curve-baseline" />
          <line x1={xStart} y1={yBot} x2={xEnd} y2={yBot} className="ms-curve-baseline" />

          {/* Linear diagonal reference */}
          <line x1={xStart} y1={yBot} x2={xEnd} y2={yTop} className="ms-curve-linear-ref" />

          {/* Handle tangent arms */}
          <line x1={xStart} y1={yBot} x2={p1x} y2={p1y} className="ms-curve-tangent" />
          <line x1={xEnd} y1={yTop} x2={p2x} y2={p2y} className="ms-curve-tangent" />

          {/* Sampled curve */}
          <path d={curvePath} className="ms-curve-path" />

          {/* Anchors */}
          <circle cx={xStart} cy={yBot} r="2.6" className="ms-curve-anchor" />
          <circle cx={xEnd} cy={yTop} r="2.6" className="ms-curve-anchor" />

          {/* Hover / scrub indicator */}
          {showGuide && (
            <>
              <line x1={scrubX} y1={PAD_Y} x2={scrubX} y2={PAD_Y + PLOT_H} className="ms-curve-scrub-line" />
              <circle cx={scrubX} cy={scrubY} r="3.6" className="ms-curve-scrub-dot" />
            </>
          )}

          {/* Draggable P1 and P2 handles */}
          <g
            className="ms-curve-handle"
            data-dragging={dragging === 1}
            data-muted={isNamedNonBezier && dragging === null}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Control point P1"
            aria-valuemin={BEZIER_X_MIN}
            aria-valuemax={BEZIER_X_MAX}
            aria-valuenow={round2(x1)}
            aria-valuetext={`x ${round2(x1)}, y ${round2(y1)}`}
            onPointerDown={onHandlePointerDown(1)}
            onPointerMove={onHandlePointerMove(1)}
            onPointerUp={onHandlePointerUp(1)}
            onPointerCancel={onHandlePointerUp(1)}
            onKeyDown={onHandleKeyDown(1)}
          >
            <circle cx={p1x} cy={p1y} r="12" className="ms-curve-handle-hit" />
            <circle cx={p1x} cy={p1y} r="4.8" className="ms-curve-handle-ring" />
          </g>

          <g
            className="ms-curve-handle"
            data-dragging={dragging === 2}
            data-muted={isNamedNonBezier && dragging === null}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Control point P2"
            aria-valuemin={BEZIER_X_MIN}
            aria-valuemax={BEZIER_X_MAX}
            aria-valuenow={round2(x2)}
            aria-valuetext={`x ${round2(x2)}, y ${round2(y2)}`}
            onPointerDown={onHandlePointerDown(2)}
            onPointerMove={onHandlePointerMove(2)}
            onPointerUp={onHandlePointerUp(2)}
            onPointerCancel={onHandlePointerUp(2)}
            onKeyDown={onHandleKeyDown(2)}
          >
            <circle cx={p2x} cy={p2y} r="12" className="ms-curve-handle-hit" />
            <circle cx={p2x} cy={p2y} r="4.8" className="ms-curve-handle-ring" />
          </g>
        </svg>
      </div>

      {/* Deterministic hover/scrub motion preview (UI chrome only, R2 safe) */}
      <div className="ms-curve-preview">
        <div className="ms-curve-preview-row">
          <span>Preview</span>
          <span>
            t={round2(previewT).toFixed(2)} → {round2(previewVal).toFixed(2)}
          </span>
        </div>
        <div className="ms-curve-rail" aria-hidden="true">
          <div
            className="ms-curve-rail-safe"
            style={{
              left: `${railPercent(0)}%`,
              right: `${100 - railPercent(1)}%`,
            }}
          />
          <div className="ms-curve-rail-dot" style={{ left: `${railPercent(previewVal)}%` }} />
        </div>
        <input
          type="range"
          className="ms-curve-scrub-input"
          min="0"
          max="1"
          step="0.01"
          aria-label="Preview curve progress"
          value={previewT}
          onPointerDown={() => setScrubActive(true)}
          onPointerUp={() => setScrubActive(false)}
          onBlur={() => setScrubActive(false)}
          onChange={(e) => {
            setScrubActive(true);
            setHoverT(null);
            setScrubT(Number(e.target.value));
          }}
        />
      </div>

      {/* Direct numeric bezier controls */}
      <div className="ms-curve-coords">
        <BezierCoordInput
          label="x1"
          value={x1}
          min={BEZIER_X_MIN}
          max={BEZIER_X_MAX}
          disabled={disabled}
          onCommit={(v) => commitCoord(0, v)}
        />
        <BezierCoordInput
          label="y1"
          value={y1}
          min={BEZIER_Y_MIN}
          max={BEZIER_Y_MAX}
          disabled={disabled}
          onCommit={(v) => commitCoord(1, v)}
        />
        <BezierCoordInput
          label="x2"
          value={x2}
          min={BEZIER_X_MIN}
          max={BEZIER_X_MAX}
          disabled={disabled}
          onCommit={(v) => commitCoord(2, v)}
        />
        <BezierCoordInput
          label="y2"
          value={y2}
          min={BEZIER_Y_MIN}
          max={BEZIER_Y_MAX}
          disabled={disabled}
          onCommit={(v) => commitCoord(3, v)}
        />
      </div>

      {/* Curated easing preset thumbnails */}
      <fieldset className="ms-curve-presets" aria-label="Easing presets">
        {EASING_PRESETS.map((preset) => (
          <PresetThumb
            key={preset.id}
            preset={preset}
            active={easingsEqual(activeEase, preset.easing)}
            disabled={disabled}
            onSelect={(easing) => {
              dragBezierRef.current = null;
              setDragBezier(null);
              setDragging(null);
              onChange(easing);
            }}
          />
        ))}
      </fieldset>
    </div>
  );
}
