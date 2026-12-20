import type { CSSProperties } from 'react';
import type { MotionComponentProps } from '../index';
import { enterState, r2 } from './artMath';

export type ShapeBox = { width: number; height: number; borderRadius: number | string };

/** Pixel box and corner rounding of each shape kind inside a frame of `frameWidth`. */
export function shapeBox(
  kind: string,
  width: number,
  height: number,
  radius: number,
  frameWidth: number,
): ShapeBox {
  switch (kind) {
    case 'circle':
      return { width, height: width, borderRadius: '50%' };
    case 'ellipse':
      return { width, height, borderRadius: '50%' };
    case 'line':
      return { width, height: Math.max(1, height), borderRadius: Math.max(1, height) / 2 };
    case 'band':
      return { width: frameWidth, height, borderRadius: 0 };
    case 'rect':
      return { width, height, borderRadius: 0 };
    default:
      return { width, height, borderRadius: radius };
  }
}

export function Shape({ frame, width, height, props }: MotionComponentProps) {
  const kind = String(props.kind ?? 'roundedRect');
  const box = shapeBox(
    kind,
    Number(props.width ?? 480),
    Number(props.height ?? 280),
    Number(props.radius ?? 0),
    width,
  );
  const fill = String(props.fill);
  const color2 = String(props.color2);
  const gradient = String(props.gradient ?? 'none');
  const background =
    gradient === 'linear'
      ? `linear-gradient(${r2(Number(props.angle ?? 90))}deg, ${fill}, ${color2})`
      : gradient === 'radial'
        ? `radial-gradient(circle at center, ${fill}, ${color2})`
        : fill;
  const stroke = Number(props.stroke ?? 0);
  const shadow = Number(props.shadow ?? 0);
  const blur = Number(props.blur ?? 0);
  const enter = enterState(
    String(props.enter ?? 'none'),
    frame,
    Number(props.enterStart ?? 0),
    Number(props.enterFrames ?? 20),
  );
  const style: CSSProperties = {
    position: 'absolute',
    left: r2(width / 2 + Number(props.x ?? 0) - box.width / 2),
    top: r2(height / 2 + Number(props.y ?? 0) - box.height / 2),
    width: box.width,
    height: box.height,
    boxSizing: 'border-box',
    transform: `rotate(${r2(Number(props.rotation ?? 0))}deg) scale(${r2(enter.scale)})`,
    transformOrigin: 'center',
    background,
    borderRadius: box.borderRadius,
    border: stroke > 0 ? `${stroke}px solid ${String(props.strokeColor)}` : undefined,
    opacity: r2(Number(props.opacity ?? 1) * enter.opacity),
    filter: blur > 0 ? `blur(${r2(blur)}px)` : undefined,
    boxShadow:
      shadow > 0 ? `0 ${r2(shadow * 20)}px ${r2(shadow * 50)}px rgba(0,0,0,${r2(shadow * 0.55)})` : undefined,
    clipPath: enter.wipe < 1 ? `inset(0 ${r2((1 - enter.wipe) * 100)}% 0 0)` : undefined,
  };
  return <div data-shape={kind} style={style} />;
}
