import type { MotionComponentProps } from '../index';

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Pointer position (px from the frame centre) at a frame: eased move along a quadratic arc. */
export function pointerPosition(
  frame: number,
  p: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    moveStart: number;
    moveFrames: number;
    curve: number;
  },
): { x: number; y: number } {
  const t = easeInOut(clamp01((frame - p.moveStart) / Math.max(1, p.moveFrames)));
  const dx = p.toX - p.fromX;
  const dy = p.toY - p.fromY;
  // Control point: the midpoint pushed sideways by curve * half the distance.
  const cx = p.fromX + dx / 2 - dy * p.curve * 0.5;
  const cy = p.fromY + dy / 2 + dx * p.curve * 0.5;
  const u = 1 - t;
  return {
    x: u * u * p.fromX + 2 * u * t * cx + t * t * p.toX,
    y: u * u * p.fromY + 2 * u * t * cy + t * t * p.toY,
  };
}

export const PRESS_FRAMES = 6;
export const RIPPLE_FRAMES = 18;

/** Pointer press scale (1 -> 0.85 -> 1 over PRESS_FRAMES) and ripple progress (0..1, or -1 when inactive). */
export function clickState(frame: number, clickAt: number): { scale: number; ripple: number } {
  if (clickAt <= 0) return { scale: 1, ripple: -1 };
  return clicksState(frame, [clickAt]);
}

/** Like `clickState` for several clicks (a click at frame 0 counts). The latest active click drives the ripple. */
export function clicksState(frame: number, clicks: number[]): { scale: number; ripple: number } {
  let scale = 1;
  let ripple = -1;
  for (const at of clicks) {
    const k = frame - at;
    if (k >= 0 && k < PRESS_FRAMES)
      scale = Math.min(scale, 1 - 0.15 * Math.sin((k / PRESS_FRAMES) * Math.PI));
    if (k >= 0 && k <= RIPPLE_FRAMES)
      ripple = ripple < 0 ? k / RIPPLE_FRAMES : Math.min(ripple, k / RIPPLE_FRAMES);
  }
  return { scale, ripple };
}

export type Waypoint = { x: number; y: number; at: number; click: boolean };

const WAYPOINT =
  /^\s*(-?\d{1,12}(?:\.\d{1,6})?)\s*,\s*(-?\d{1,12}(?:\.\d{1,6})?)\s*@\s*(\d{1,12}(?:\.\d{1,6})?)(?:\s+(click))?\s*$/i;

/** Same limits as the from/to fields: positions within +-3000 px, frames within 0..3000. */
export const PATH_LIMIT = 3000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Parse "x,y@frame[ click]; ..." into waypoints sorted by frame. Entries that do not parse, or whose numbers are
 * not finite, are skipped; coordinates and frames are clamped to the field ranges.
 */
export function parsePath(text: string): Waypoint[] {
  const out: Waypoint[] = [];
  for (const part of text.split(';')) {
    const m = WAYPOINT.exec(part);
    if (!m) continue;
    const [x, y, at] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (![x, y, at].every(Number.isFinite)) continue;
    out.push({
      x: clamp(x, -PATH_LIMIT, PATH_LIMIT),
      y: clamp(y, -PATH_LIMIT, PATH_LIMIT),
      at: clamp(at, 0, PATH_LIMIT),
      click: Boolean(m[4]),
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Position along waypoints: each leg eases and bows like the from/to move; holds before the first and after the last. */
export function waypointPosition(frame: number, pts: Waypoint[], curve: number): { x: number; y: number } {
  const first = pts[0] as Waypoint;
  const last = pts[pts.length - 1] as Waypoint;
  if (frame <= first.at) return { x: first.x, y: first.y };
  if (frame >= last.at) return { x: last.x, y: last.y };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as Waypoint;
    const b = pts[i + 1] as Waypoint;
    if (frame >= a.at && frame < b.at) {
      return pointerPosition(frame, {
        fromX: a.x,
        fromY: a.y,
        toX: b.x,
        toY: b.y,
        moveStart: a.at,
        moveFrames: b.at - a.at,
        curve,
      });
    }
  }
  return { x: last.x, y: last.y };
}

/** Fade multiplier 0..1 from the enter and exit frame counts, for a clip of `duration` frames. */
export function pointerOpacity(frame: number, duration: number, enter: number, exit: number): number {
  const fadeIn = enter > 0 ? clamp01((frame + 1) / enter) : 1;
  const fadeOut = exit > 0 ? clamp01((duration - frame) / exit) : 1;
  return Math.min(fadeIn, fadeOut);
}

// Original cursor drawings in a 24x24 box; the hotspot is the origin of the box (x, y) given per style.
export type CursorShape = { d: string[]; hot: [number, number]; fill?: string };
export const CURSOR_SHAPES: Record<string, CursorShape> = {
  arrow: { d: ['M3 2 L3 19 L7.6 14.8 L10.6 21.4 L13.4 20.1 L10.5 13.7 L16.8 13.4 Z'], hot: [3, 2] },
  hand: {
    d: [
      'M9 2.5 C9 1.4 11 1.4 11 2.5 L11 9 L12 9 C12 8 14 8 14 9.2 C14.2 8.4 16 8.5 16 9.7 C16.4 9.2 18.4 9.4 18.4 10.8 L18.4 16 C18.4 19.8 16.2 22 12.8 22 C10 22 8.6 20.8 7.2 18.6 L4.2 13.6 C3.5 12.4 5.2 11.4 6.2 12.6 L9 15.6 Z',
    ],
    hot: [10, 2],
  },
  pencil: {
    d: [
      'M3 21 L4.2 15.6 L16.6 3.2 C17.4 2.4 18.6 2.4 19.4 3.2 L20.8 4.6 C21.6 5.4 21.6 6.6 20.8 7.4 L8.4 19.8 Z',
      'M14.6 5.2 L18.8 9.4',
    ],
    hot: [3, 21],
  },
  text: { d: ['M8 3 L16 3 M8 21 L16 21 M12 3 L12 21'], hot: [12, 12] },
  // Chisel marker used by the scribble cursor: slanted body, the tip at the lower left.
  marker: {
    d: [
      'M3 21 L5.2 14.6 L15.4 4.4 L19.6 8.6 L9.4 18.8 Z',
      'M15.4 4.4 L17.6 2.2 C18.2 1.6 19 1.6 19.6 2.2 L21.8 4.4 C22.4 5 22.4 5.8 21.8 6.4 L19.6 8.6',
    ],
    hot: [3, 21],
  },
};
const SHAPES = CURSOR_SHAPES;

export function Pointer({ frame, width, height, props, duration }: MotionComponentProps) {
  const styleName = String(props.style) in SHAPES ? String(props.style) : 'arrow';
  const shape = SHAPES[styleName] as { d: string[]; hot: [number, number] };
  const size = Number(props.size);
  const waypoints = parsePath(String(props.path ?? ''));
  const curve = Number(props.curve);
  const pos =
    waypoints.length > 0
      ? waypointPosition(frame, waypoints, curve)
      : pointerPosition(frame, {
          fromX: Number(props.fromX),
          fromY: Number(props.fromY),
          toX: Number(props.toX),
          toY: Number(props.toY),
          moveStart: Number(props.moveStart),
          moveFrames: Number(props.moveFrames),
          curve,
        });
  const clicks =
    waypoints.length > 0
      ? waypoints.filter((w) => w.click).map((w) => w.at)
      : Number(props.clickAt) > 0
        ? [Number(props.clickAt)]
        : [];
  const { scale, ripple: rippleProgress } = clicksState(frame, clicks);
  const ripple = props.ripple === false ? -1 : rippleProgress;
  const rippleColor = String(props.rippleColor ?? props.color);
  const opacity = pointerOpacity(frame, duration, Number(props.enter ?? 0), Number(props.exit ?? 0));
  const k = size / 24;
  const stroke = String(props.outline);
  const fill = styleName === 'text' ? 'none' : String(props.color);
  const ringSize = size * 1.8;
  return (
    <div style={{ position: 'absolute', inset: 0, width, height }}>
      <div
        data-testid="pointer"
        style={{
          position: 'absolute',
          left: width / 2 + pos.x,
          top: height / 2 + pos.y,
          width: 0,
          height: 0,
          ...(opacity < 1 ? { opacity } : {}),
        }}
      >
        {ripple >= 0 && (
          <div
            data-testid="pointer-ripple"
            style={{
              position: 'absolute',
              left: -ringSize / 2,
              top: -ringSize / 2,
              width: ringSize,
              height: ringSize,
              boxSizing: 'border-box',
              borderRadius: '50%',
              border: `${Math.max(2, size * 0.06)}px solid ${rippleColor}`,
              boxShadow: `0 0 0 ${Math.max(1, size * 0.02)}px ${stroke}55`,
              transform: `scale(${0.2 + ripple * 0.8})`,
              opacity: 1 - ripple,
            }}
          />
        )}
        <svg
          data-testid="pointer-cursor"
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-label={`${styleName} pointer`}
          style={{
            position: 'absolute',
            left: -shape.hot[0] * k,
            top: -shape.hot[1] * k,
            overflow: 'visible',
            transformOrigin: `${shape.hot[0] * k}px ${shape.hot[1] * k}px`,
            transform: `scale(${scale})`,
          }}
        >
          {styleName === 'text' &&
            shape.d.map((d) => (
              <path key={`o${d}`} d={d} fill="none" stroke={stroke} strokeWidth={4.2} strokeLinecap="round" />
            ))}
          {shape.d.map((d) => (
            <path
              key={d}
              d={d}
              fill={fill}
              stroke={styleName === 'text' ? String(props.color) : stroke}
              strokeWidth={styleName === 'text' ? 2 : 1.4}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
