import type { CSSProperties } from 'react';
import type { MotionComponentProps } from '../index';
import { iconElements } from './icons';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

/** Enter animation state at a frame: `pop` springs from small with overshoot, `fade` only fades. */
export function iconEnter(
  frame: number,
  mode: string,
  start: number,
  frames: number,
): { opacity: number; scale: number } {
  if (mode !== 'pop' && mode !== 'fade') return { opacity: 1, scale: 1 };
  const t = clamp01((frame - start) / Math.max(1, frames));
  if (mode === 'fade') return { opacity: t, scale: 1 };
  return { opacity: clamp01(t * 3), scale: 0.4 + 0.6 * easeOutBack(t) };
}

/** Inline SVG of one icon. Shared by the `icon` template and the uiPanel rows. */
export function IconGlyph({
  name,
  size,
  color,
  strokeWidth = 2,
  filled = false,
  style,
}: {
  name: string;
  size: number;
  color: string;
  strokeWidth?: number;
  filled?: boolean;
  style?: CSSProperties;
}) {
  return (
    <svg
      data-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: 'none', display: 'block', ...style }}
    >
      {iconElements(name).map((el, i) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: static drawing, order never changes
          key={i}
          d={el.d}
          fill={el.dot || (filled && el.solid) ? color : 'none'}
          stroke={el.dot ? 'none' : color}
        />
      ))}
    </svg>
  );
}

export function Icon({ frame, width, height, props }: MotionComponentProps) {
  const size = Number(props.size);
  const background = String(props.background);
  const hasBg = background === 'circle' || background === 'rounded';
  const glyph = hasBg ? size * 0.58 : size;
  const enter = iconEnter(frame, String(props.enter), Number(props.enterStart), Number(props.enterFrames));
  return (
    <div style={{ position: 'absolute', inset: 0, width, height }}>
      <div
        data-testid="icon"
        style={{
          position: 'absolute',
          left: width / 2 + Number(props.x) - size / 2,
          top: height / 2 + Number(props.y) - size / 2,
          width: size,
          height: size,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: background === 'circle' ? '50%' : background === 'rounded' ? size * 0.28 : 0,
          background: hasBg ? String(props.backgroundColor) : 'transparent',
          opacity: enter.opacity,
          transform: `scale(${enter.scale})`,
        }}
      >
        <IconGlyph
          name={String(props.name)}
          size={glyph}
          color={String(props.color)}
          strokeWidth={Number(props.strokeWidth)}
          filled={Boolean(props.filled)}
        />
      </div>
    </div>
  );
}
