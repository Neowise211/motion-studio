/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { MotionComponentProps } from '../index';
import { cropMarkSegments, r2, windowProgress } from './artMath';

export function CropMarks({ frame, width, height, props }: MotionComponentProps) {
  const w = Number(props.width ?? 500);
  const h = Number(props.height ?? 650);
  const offset = Number(props.offset ?? 14);
  const length = Number(props.length ?? 34);
  const stroke = Number(props.strokeWidth ?? 2);
  const bleed = Number(props.bleed ?? 0);
  const color = String(props.color);
  const t = windowProgress(frame, Number(props.drawStart ?? 0), Number(props.drawFrames ?? 20));
  const segments = cropMarkSegments(w, h, offset, length);
  return (
    <svg
      width={width}
      height={height}
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
      role="img"
      aria-label="Crop marks"
    >
      <g
        transform={`translate(${r2(Number(props.x ?? 0))} ${r2(Number(props.y ?? 0))})`}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
      >
        {t > 0
          ? segments.map((s, i) => (
              <line
                key={i}
                x1={r2(s.x1)}
                y1={r2(s.y1)}
                x2={r2(s.x2)}
                y2={r2(s.y2)}
                pathLength={1}
                strokeDasharray="1 1"
                strokeDashoffset={r2(1 - t)}
              />
            ))
          : null}
        {bleed > 0 && t > 0 ? (
          <rect
            x={-w / 2 - bleed}
            y={-h / 2 - bleed}
            width={w + bleed * 2}
            height={h + bleed * 2}
            strokeWidth={Math.max(1, stroke * 0.5)}
            strokeDasharray="6 5"
            opacity={r2(t * 0.8)}
          />
        ) : null}
      </g>
    </svg>
  );
}
