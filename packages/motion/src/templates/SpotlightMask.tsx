import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

export function SpotlightMask({ frame, width, height, props }: MotionComponentProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const shape = str(props.shape, 'ellipse');
  const cx = clamp(num(props.targetX, 0.5), 0, 1) * w;
  const cy = clamp(num(props.targetY, 0.5), 0, 1) * h;
  const baseRx = Math.max(10, clamp(num(props.radiusX, 0.2), 0.02, 0.9) * w);
  const baseRy = Math.max(10, clamp(num(props.radiusY, 0.16), 0.02, 0.9) * h);
  const dimOpacity = clamp(num(props.dimOpacity, 0.72), 0, 0.98);
  const maskColor = str(props.maskColor, '#09090f');
  const ringColor = str(props.ringColor, '#7c9cff');
  const feather = clamp(num(props.feather, 0.14), 0, 0.5);
  const pulse = clamp(num(props.pulse, 0.35), 0, 1);
  const enterFrames = Math.max(0, num(props.enterFrames, 16));

  const enterT = enterFrames > 0 ? easeOutCubic(windowProgress(frame, 0, enterFrames)) : 1;
  const zoomScale = 1.45 - 0.45 * enterT;
  const breathe = 1 + Math.sin(frame * 0.14) * 0.022 * pulse;
  const rx = Math.max(1, baseRx * zoomScale);
  const ry = Math.max(1, baseRy * zoomScale);
  const ringRx = Math.max(1, rx * breathe);
  const ringRy = Math.max(1, ry * breathe);
  const cornerRadius = Math.max(4, Math.min(ringRx, ringRy) * 0.26);
  const activeDim = r2(dimOpacity * enterT);
  const ringAlpha = r2((0.78 + Math.sin(frame * 0.14) * 0.22 * pulse) * enterT);

  const maskId = `spot-mask-${uid}`;
  const gradId = `spot-grad-${uid}`;
  const stopInner = r2(clamp(1 - feather * 1.4, 0.25, 0.98));

  const tickLen = Math.max(12, Math.min(ringRx, ringRy) * 0.28);
  const rectLeft = cx - ringRx;
  const rectTop = cy - ringRy;
  const rectRight = cx + ringRx;
  const rectBottom = cy + ringRy;

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      role="img"
      aria-label="Spotlight mask"
      data-template="spotlightMask"
      data-shape={shape}
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity={1} />
          <stop offset={`${Math.round(stopInner * 100)}%`} stopColor="#000000" stopOpacity={1} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity={1} />
        </radialGradient>
        <mask id={maskId}>
          <rect x={0} y={0} width={w} height={h} fill="#ffffff" />
          {shape === 'roundedRect' ? (
            <>
              <rect
                x={r2(cx - rx * (1 + feather * 0.35))}
                y={r2(cy - ry * (1 + feather * 0.35))}
                width={r2(rx * 2 * (1 + feather * 0.35))}
                height={r2(ry * 2 * (1 + feather * 0.35))}
                rx={r2(cornerRadius * (1 + feather * 0.35))}
                fill="#000000"
                opacity={0.45}
              />
              <rect
                x={r2(cx - rx * (1 + feather * 0.16))}
                y={r2(cy - ry * (1 + feather * 0.16))}
                width={r2(rx * 2 * (1 + feather * 0.16))}
                height={r2(ry * 2 * (1 + feather * 0.16))}
                rx={r2(cornerRadius * (1 + feather * 0.16))}
                fill="#000000"
                opacity={0.75}
              />
              <rect
                x={r2(cx - rx)}
                y={r2(cy - ry)}
                width={r2(rx * 2)}
                height={r2(ry * 2)}
                rx={r2(cornerRadius)}
                fill="#000000"
              />
            </>
          ) : (
            <ellipse
              cx={r2(cx)}
              cy={r2(cy)}
              rx={r2(rx * (1 + feather * 0.45))}
              ry={r2(ry * (1 + feather * 0.45))}
              fill={`url(#${gradId})`}
            />
          )}
        </mask>
      </defs>

      <rect x={0} y={0} width={w} height={h} fill={maskColor} opacity={activeDim} mask={`url(#${maskId})`} />

      {shape === 'roundedRect' ? (
        <g opacity={ringAlpha} fill="none">
          <rect
            x={r2(rectLeft)}
            y={r2(rectTop)}
            width={r2(ringRx * 2)}
            height={r2(ringRy * 2)}
            rx={r2(cornerRadius)}
            stroke={ringColor}
            strokeWidth={14}
            opacity={0.14}
          />
          <rect
            x={r2(rectLeft)}
            y={r2(rectTop)}
            width={r2(ringRx * 2)}
            height={r2(ringRy * 2)}
            rx={r2(cornerRadius)}
            stroke={ringColor}
            strokeWidth={6}
            opacity={0.32}
          />
          <rect
            x={r2(rectLeft)}
            y={r2(rectTop)}
            width={r2(ringRx * 2)}
            height={r2(ringRy * 2)}
            rx={r2(cornerRadius)}
            stroke={ringColor}
            strokeWidth={2.5}
          />
          {/* Corner accent brackets */}
          <path
            d={`M${r2(rectLeft - 6)} ${r2(rectTop + tickLen)} L${r2(rectLeft - 6)} ${r2(rectTop - 6)} L${r2(rectLeft + tickLen)} ${r2(rectTop - 6)}`}
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.8}
          />
          <path
            d={`M${r2(rectRight - tickLen)} ${r2(rectTop - 6)} L${r2(rectRight + 6)} ${r2(rectTop - 6)} L${r2(rectRight + 6)} ${r2(rectTop + tickLen)}`}
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.8}
          />
          <path
            d={`M${r2(rectLeft - 6)} ${r2(rectBottom - tickLen)} L${r2(rectLeft - 6)} ${r2(rectBottom + 6)} L${r2(rectLeft + tickLen)} ${r2(rectBottom + 6)}`}
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.8}
          />
          <path
            d={`M${r2(rectRight - tickLen)} ${r2(rectBottom + 6)} L${r2(rectRight + 6)} ${r2(rectBottom + 6)} L${r2(rectRight + 6)} ${r2(rectBottom - tickLen)}`}
            stroke="#ffffff"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.8}
          />
        </g>
      ) : (
        <g opacity={ringAlpha} fill="none">
          <ellipse
            cx={r2(cx)}
            cy={r2(cy)}
            rx={r2(ringRx)}
            ry={r2(ringRy)}
            stroke={ringColor}
            strokeWidth={16}
            opacity={0.14}
          />
          <ellipse
            cx={r2(cx)}
            cy={r2(cy)}
            rx={r2(ringRx)}
            ry={r2(ringRy)}
            stroke={ringColor}
            strokeWidth={6}
            opacity={0.34}
          />
          <ellipse
            cx={r2(cx)}
            cy={r2(cy)}
            rx={r2(ringRx)}
            ry={r2(ringRy)}
            stroke={ringColor}
            strokeWidth={2.5}
          />
          <ellipse
            cx={r2(cx)}
            cy={r2(cy)}
            rx={r2(ringRx + 8)}
            ry={r2(ringRy + 8)}
            stroke="#ffffff"
            strokeWidth={1.25}
            strokeDasharray="10 10"
            strokeDashoffset={r2(-frame * 0.8)}
            opacity={0.45}
          />
        </g>
      )}
    </svg>
  );
}
