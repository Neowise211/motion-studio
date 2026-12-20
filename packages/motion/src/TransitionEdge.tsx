import type { Transition } from '@motion-studio/core';
import type { CSSProperties, ReactNode } from 'react';
import {
  type Boundary,
  ease,
  halftoneDots,
  irisBoundary,
  irisReach,
  lineBoundary,
  mixHex,
  pathData,
  type Resolved,
  resolveOptions,
  rimData,
  TRAVEL,
} from './transitionGeometry';
import { isV2Transition, V2Overlay, v2NeedsOverlay } from './transitionsV2';

export type FrameSize = { width: number; height: number };

const percent = (n: number) => `${Math.round(n * 1e4) / 1e4}%`;

/** Style of one layer of a transition that has `options`. The caller passes the same id to `EdgeOverlay`. */
export function revealWithOptions(
  edge: Transition,
  progress: number,
  incoming: boolean,
  id: string,
  size: FrameSize,
): CSSProperties {
  const r = resolveOptions(edge.kind, edge.options);
  const e = ease(r.easing, progress);
  const [tx, ty] = TRAVEL[r.direction];
  const shift = (amount: number): CSSProperties => {
    const x = tx * amount;
    const y = ty * amount;
    // Avoid "-0%".
    return { transform: `translate(${x + 0}%, ${y + 0}%)` };
  };
  switch (edge.kind) {
    case 'push':
      return shift(incoming ? -100 * (1 - e) : 100 * e);
    case 'slide':
      return incoming ? shift(-100 * (1 - e)) : {};
    case 'wipe':
    case 'wave':
    case 'iris': {
      if (!incoming) return {};
      if (r.edge === 'soft') return { mask: `url(#${id}-mask)` };
      if (edge.kind === 'wipe' && r.edge === 'none') {
        const rest = percent(100 * (1 - e));
        switch (r.direction) {
          case 'right':
            return { clipPath: `inset(0 ${rest} 0 0)` };
          case 'left':
            return { clipPath: `inset(0 0 0 ${rest})` };
          case 'down':
            return { clipPath: `inset(0 0 ${rest} 0)` };
          case 'up':
            return { clipPath: `inset(${rest} 0 0 0)` };
        }
      }
      if (edge.kind === 'iris' && r.edge === 'none') {
        const radius = Math.round(e * irisReach(r, size) * 100) / 100;
        return { clipPath: `circle(${radius}px at ${percent(r.centerX * 100)} ${percent(r.centerY * 100)})` };
      }
      return { clipPath: `url(#${id}-clip)` };
    }
    default:
      return {};
  }
}

export function boundaryFor(edge: Transition, r: Resolved, progress: number, size: FrameSize): Boundary {
  const e = ease(r.easing, progress);
  return edge.kind === 'iris' ? irisBoundary(r, e, size) : lineBoundary(edge.kind, r, e, size);
}

/** True when the layer needs an SVG overlay (clip path, mask or band) for this transition. */
export function needsOverlay(edge: Transition) {
  if (isV2Transition(edge.kind)) return v2NeedsOverlay(edge);
  if (!edge.options) return false;
  if (edge.kind !== 'wipe' && edge.kind !== 'wave' && edge.kind !== 'iris') return false;
  const r = resolveOptions(edge.kind, edge.options);
  return r.edge !== 'none' || edge.kind === 'wave';
}

/**
 * The clip path / mask for the incoming layer plus the edge band above both layers, all from one boundary.
 * Pure SVG: no per-pixel work, no timers, a function of progress only.
 */
export function EdgeOverlay({
  edge,
  progress,
  id,
  size,
}: {
  edge: Transition;
  progress: number;
  id: string;
  size: FrameSize;
}): ReactNode {
  if (isV2Transition(edge.kind)) {
    return <V2Overlay edge={edge} progress={progress} id={id} size={size} />;
  }
  const r = resolveOptions(edge.kind, edge.options);
  const boundary = boundaryFor(edge, r, progress, size);
  const d = pathData(boundary.points);
  const rim = rimData(boundary.points, edge.kind === 'iris');
  const core = r.edgeColor2 === r.edgeColor ? mixHex(r.edgeColor, '#ffffff', 0.65) : r.edgeColor2;
  return (
    <svg
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
      aria-hidden="true"
      data-transition-edge={r.edge}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      <defs>
        <clipPath id={`${id}-clip`} clipPathUnits="userSpaceOnUse">
          <path d={d} />
        </clipPath>
        {r.edge === 'soft' && (
          <>
            <filter
              id={`${id}-feather`}
              x="0"
              y="0"
              width={size.width}
              height={size.height}
              filterUnits="userSpaceOnUse"
            >
              <feGaussianBlur stdDeviation={Math.max(0.01, r.edgeWidth / 2)} />
            </filter>
            <mask
              id={`${id}-mask`}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={size.width}
              height={size.height}
            >
              <path d={d} fill="#fff" filter={`url(#${id}-feather)`} />
            </mask>
          </>
        )}
        {r.edge === 'glow' && (
          <filter
            id={`${id}-glow`}
            x="0"
            y="0"
            width={size.width}
            height={size.height}
            filterUnits="userSpaceOnUse"
          >
            <feGaussianBlur stdDeviation={Math.max(0.01, r.edgeWidth / 3)} />
          </filter>
        )}
      </defs>
      {r.edge === 'glow' && r.edgeWidth > 0 && (
        <g fill="none" strokeLinejoin="round">
          <path
            d={rim}
            stroke={r.edgeColor}
            strokeWidth={r.edgeWidth}
            opacity={0.75}
            filter={`url(#${id}-glow)`}
          />
          <path d={rim} stroke={core} strokeWidth={Math.max(2, Math.min(8, r.edgeWidth / 8))} />
        </g>
      )}
      {r.edge === 'halftone' &&
        halftoneDots(boundary, r, size).map((dot) => (
          <circle
            key={`${dot.x}:${dot.y}`}
            cx={dot.x}
            cy={dot.y}
            r={dot.r}
            fill={mixHex(r.edgeColor, r.edgeColor2, dot.t)}
          />
        ))}
    </svg>
  );
}
