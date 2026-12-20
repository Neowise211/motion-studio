import type { CSSProperties } from 'react';
import type { MotionComponentProps } from '../index';
import { evaluateMorphFrame, normalizeHexColor } from './morphMath';

const r2 = (n: number) => Math.round(n * 100) / 100;

export function SvgMorph({ frame, width, height, props }: MotionComponentProps) {
  const boxW = Math.max(16, Number(props.width ?? 360));
  const boxH = Math.max(16, Number(props.height ?? 360));
  const offsetX = Number(props.x ?? 0);
  const offsetY = Number(props.y ?? 0);
  const rotationDeg = Number(props.rotationDeg ?? 0);
  const strokeWidth = Math.max(0, Number(props.strokeWidth ?? 0));
  const strokeColor = normalizeHexColor(String(props.strokeColor ?? '#ffffff')) ?? '#ffffff';
  const showShadow = Boolean(props.shadow ?? true);
  const glowColor = normalizeHexColor(String(props.glowColor ?? '')) ?? '#6366f1';

  const morph = evaluateMorphFrame({
    frame,
    fromShape: String(props.fromShape ?? 'circle'),
    midShape: String(props.midShape ?? 'none'),
    toShape: String(props.toShape ?? 'star'),
    fromPath: typeof props.fromPath === 'string' ? props.fromPath : undefined,
    midPath: typeof props.midPath === 'string' ? props.midPath : undefined,
    toPath: typeof props.toPath === 'string' ? props.toPath : undefined,
    morphStart: Number(props.morphStart ?? 10),
    morphDuration: Number(props.morphDuration ?? 45),
    easing: String(props.easing ?? 'easeInOut'),
    fillColor: String(props.fillColor ?? '#6366f1'),
    toFillColor: String(props.toFillColor ?? '#ec4899'),
  });

  // Scale stroke width from rendered px back to the 100x100 viewBox coordinate space.
  const viewBoxScale = Math.max(1, Math.min(boxW, boxH)) / 100;
  const vbStrokeWidth = r2(strokeWidth / viewBoxScale);

  const style: CSSProperties = {
    position: 'absolute',
    left: r2(width / 2 + offsetX),
    top: r2(height / 2 + offsetY),
    width: boxW,
    height: boxH,
    translate: '-50% -50%',
    transform: rotationDeg !== 0 ? `rotate(${r2(rotationDeg)}deg)` : undefined,
    transformOrigin: 'center',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  };

  const filter = showShadow
    ? `drop-shadow(0 16px 30px rgba(0, 0, 0, 0.28)) drop-shadow(0 0 26px ${glowColor}66)`
    : undefined;

  return (
    <div data-template="svgMorph" style={style}>
      <svg
        width={boxW}
        height={boxH}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label="Morphing vector shape"
        style={{ overflow: 'visible', filter }}
      >
        <path
          data-morph-path=""
          d={morph.d}
          fill={morph.fill}
          stroke={strokeWidth > 0 ? strokeColor : 'none'}
          strokeWidth={strokeWidth > 0 ? vbStrokeWidth : 0}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
