/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';

function noise(seed: number, index: number, frame: number) {
  const x = Math.sin(seed * 12.9898 + index * 78.233 + frame * 0.17) * 43758.5453;
  return x - Math.floor(x);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Thickness of a bar or line when it is "flat", in px. */
export const FLAT_PX = 4;

export type WaveGrow = 'none' | 'fromFlat' | 'toFlat' | 'fromCenter';

/** Grow factor 0..1 for bar `i` of `count` at a frame: 1 is full height, 0 is a flat line. */
export function growFactor(
  frame: number,
  i: number,
  count: number,
  grow: WaveGrow,
  growStart: number,
  growFrames: number,
): number {
  if (grow === 'none') return 1;
  const p = clamp01((frame - growStart) / Math.max(1, growFrames));
  if (grow === 'fromFlat') return easeOut(p);
  if (grow === 'toFlat') return 1 - easeOut(p);
  // fromCenter: the middle bars lead and the outer bars follow, all done when p reaches 1.
  const edge = Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2);
  return easeOut(clamp01(p * 1.6 - edge * 0.6));
}

/** Bar heights in px (>= 0) and signed offsets in px (-h/2..h/2) for the line style, one per sample. */
export function waveformValues(
  frame: number,
  o: {
    count: number;
    height: number;
    amplitude: number;
    taper: number;
    seed: number;
    speed: number;
    grow: WaveGrow;
    growStart: number;
    growFrames: number;
  },
): { heights: number[]; offsets: number[] } {
  const heights: number[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < o.count; i++) {
    const edge = Math.abs(i - (o.count - 1) / 2) / Math.max(1, (o.count - 1) / 2);
    const base = 0.35 + noise(o.seed, i, Math.floor(frame * o.speed)) * 0.65;
    const g = growFactor(frame, i, o.count, o.grow, o.growStart, o.growFrames);
    const h = o.height * o.amplitude * base * (1 - o.taper * edge) * g;
    heights.push(o.grow === 'none' ? h : Math.max(FLAT_PX, h));
    const signed = noise(o.seed + 3, i, Math.floor(frame * o.speed)) * 2 - 1;
    offsets.push((signed * (o.height * o.amplitude * (1 - o.taper * edge) * g)) / 2);
  }
  return { heights, offsets };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function Waveform({ frame, props, width, height }: MotionComponentProps) {
  // SVG ids are document-global: every instance needs its own gradient or simultaneous clips share the first one.
  const gradientId = `wf-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const count = Math.max(1, Math.floor(Number(props.count ?? 40)));
  const barWidth = Number(props.barWidth ?? 12);
  const gap = Number(props.gap ?? 6);
  const total = count * barWidth + (count - 1) * gap;
  const maxHeight = Number(props.height ?? 280);
  const style = String(props.style ?? 'bars');
  const grow = (
    ['fromFlat', 'toFlat', 'fromCenter'].includes(String(props.grow)) ? props.grow : 'none'
  ) as WaveGrow;
  const lineMode = props.lineMode === true;
  const bottom = String(props.align) === 'bottom' || (props.mirror === false && !lineMode);
  const { heights, offsets } = waveformValues(frame, {
    count: lineMode ? Math.max(8, count) : count,
    height: maxHeight,
    amplitude: Number(props.amplitude ?? 0.8),
    taper: Number(props.taper ?? 0.35),
    seed: Number(props.seed ?? 7),
    speed: Number(props.speed ?? 1),
    grow,
    growStart: Number(props.growStart ?? 0),
    growFrames: Number(props.growFrames ?? 24),
  });
  const colorFrom = String(props.colorFrom);
  const colorTo = String(props.colorTo);

  if (lineMode || style === 'line' || style === 'dots') {
    const lineWidth = Math.max(2, barWidth / 2);
    const span = lineMode ? width : Math.min(width - 32, total);
    const x0 = -span / 2;
    const gradient = (
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={x0} y1={0} x2={-x0} y2={0}>
          <stop offset="0" stopColor={colorFrom} />
          <stop offset="1" stopColor={colorTo} />
        </linearGradient>
      </defs>
    );
    let content: React.ReactNode;
    if (lineMode) {
      // Flat line across the frame, with the wave limited to a window of blipWidth in the middle.
      const blip = Math.min(span, Math.max(20, Number(props.blipWidth ?? 260)));
      const n = offsets.length;
      const pts: string[] = [`${r1(x0)},0`, `${r1(-blip / 2)},0`];
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const window = Math.sin(t * Math.PI);
        pts.push(`${r1(-blip / 2 + t * blip)},${r1((offsets[i] as number) * window)}`);
      }
      pts.push(`${r1(blip / 2)},0`, `${r1(-x0)},0`);
      content = (
        <polyline
          data-testid="waveform-line"
          points={pts.join(' ')}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={lineWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );
    } else if (style === 'line') {
      const step = count > 1 ? span / (count - 1) : 0;
      const pts = offsets.map(
        (o, i) => `${r1(x0 + i * step)},${r1(bottom ? maxHeight / 2 - Math.abs(o) * 2 : o)}`,
      );
      content = (
        <polyline
          data-testid="waveform-line"
          points={pts.join(' ')}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={lineWidth * 1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );
    } else {
      const d = Math.max(2, barWidth);
      const stepX = count > 1 ? Math.min(span / count, d + gap) : 0;
      const startX = -((count - 1) * stepX) / 2;
      const stepY = d + Math.max(2, gap * 0.5);
      const dots: React.ReactNode[] = [];
      heights.forEach((h, i) => {
        const k = Math.max(1, Math.round(h / stepY));
        for (let j = 0; j < k; j++) {
          const y = bottom ? maxHeight / 2 - d / 2 - j * stepY : (j - (k - 1) / 2) * stepY;
          dots.push(
            <circle
              key={`${i}-${j}`}
              cx={r1(startX + i * stepX)}
              cy={r1(y)}
              r={d / 2}
              fill={`url(#${gradientId})`}
            />,
          );
        }
      });
      content = <g data-testid="waveform-dots">{dots}</g>;
    }
    return (
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <svg
          width={width}
          height={height}
          viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
          aria-label="Waveform"
          style={{ overflow: 'visible' }}
        >
          {gradient}
          {content}
        </svg>
      </AbsoluteFill>
    );
  }

  const bars = heights.map((h, i) => (
    <div
      key={String(i)}
      style={{
        width: barWidth,
        height: h,
        borderRadius: Number(props.radius ?? 6),
        background: `linear-gradient(180deg, ${colorFrom}, ${colorTo})`,
      }}
    />
  ));
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          display: 'flex',
          alignItems: bottom ? 'flex-end' : 'center',
          gap,
          width: Math.min(width - 32, total),
          height: Math.min(height - 32, maxHeight * 2),
        }}
      >
        {bars}
      </div>
    </AbsoluteFill>
  );
}
