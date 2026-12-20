import type { CSSProperties } from 'react';
import type { MotionComponentProps } from '../index';
import { evaluateLottieFrame, resolveLottieDocument } from './lottieEngine';

const r2 = (n: number) => Math.round(n * 100) / 100;

export function LottieClip({ frame, fps, width, height, props }: MotionComponentProps) {
  const preset = String(props.preset ?? 'checkBurst');
  const lottieJson = typeof props.lottieJson === 'string' ? props.lottieJson : '';
  const speed = Number(props.speed ?? 1);
  const loop = Boolean(props.loop ?? true);
  const tintColor = typeof props.tintColor === 'string' ? props.tintColor.trim() : '';
  const boxW = Math.max(16, Number(props.width ?? 360));
  const boxH = Math.max(16, Number(props.height ?? 360));
  const offsetX = Number(props.x ?? 0);
  const offsetY = Number(props.y ?? 0);

  const containerStyle: CSSProperties = {
    position: 'absolute',
    left: r2(width / 2 + offsetX),
    top: r2(height / 2 + offsetY),
    width: boxW,
    height: boxH,
    translate: '-50% -50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  };

  const resolved = resolveLottieDocument(preset, lottieJson);

  if (!resolved.ok) {
    return (
      <div
        data-template="lottieClip"
        data-lottie-error="true"
        role="alert"
        style={{
          ...containerStyle,
          boxSizing: 'border-box',
          borderRadius: 14,
          border: '2px solid rgba(248, 113, 113, 0.75)',
          background: 'rgba(15, 23, 42, 0.88)',
          color: '#fecaca',
          padding: 16,
          textAlign: 'center',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 16,
          fontWeight: 600,
          lineHeight: 1.35,
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <span style={{ color: '#f87171', fontSize: 13, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          Invalid Lottie JSON
        </span>
        <span style={{ opacity: 0.9, fontSize: 14, fontWeight: 500 }}>{resolved.error}</span>
      </div>
    );
  }

  const evaluated = evaluateLottieFrame(resolved.doc, frame, fps, {
    speed,
    loop,
    tintColor: tintColor || undefined,
  });

  return (
    <div data-template="lottieClip" data-lottie-preset={preset} style={containerStyle}>
      <svg
        width={boxW}
        height={boxH}
        viewBox={`0 0 ${evaluated.width} ${evaluated.height}`}
        role="img"
        aria-label={`Lottie animation ${preset}`}
        style={{ overflow: 'visible' }}
      >
        {evaluated.primitives.map((prim) => {
          if (prim.kind === 'solid') {
            return (
              <rect
                key={prim.key}
                data-lottie-solid=""
                x={0}
                y={0}
                width={prim.width}
                height={prim.height}
                fill={prim.fill}
                opacity={prim.opacity}
                transform={prim.transform}
              />
            );
          }
          return (
            <path
              key={prim.key}
              data-lottie-path=""
              d={prim.d}
              fill={prim.fill}
              fillOpacity={prim.fill !== 'none' ? prim.fillOpacity : undefined}
              fillRule={prim.fillRule}
              stroke={prim.stroke}
              strokeOpacity={prim.stroke !== 'none' ? prim.strokeOpacity : undefined}
              strokeWidth={prim.strokeWidth > 0 ? prim.strokeWidth : undefined}
              strokeLinecap={prim.lineCap}
              strokeLinejoin={prim.lineJoin}
              strokeMiterlimit={prim.miterLimit}
              strokeDasharray={prim.dashArray}
              strokeDashoffset={prim.dashOffset}
              opacity={prim.opacity}
              transform={prim.transform}
            />
          );
        })}
      </svg>
    </div>
  );
}
