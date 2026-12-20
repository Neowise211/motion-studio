import { interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
export function Pill({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const switchAt = n(props.switchAt, 45),
    on = switchAt > 0 && frame >= switchAt;
  const pressAt = n(props.pressAt, 0),
    dip =
      pressAt > 0
        ? interpolate(frame, [pressAt, pressAt + 4, pressAt + 10], [1, 0.92, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })
        : 1;
  const scale = n(props.scale, 1);
  const maxWidth = frameWidth / Math.max(scale, 0.01);
  const stack = useBundledFont(s(props.fontFamily, 'Inter'), 500);
  return (
    <div
      style={{
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        width: 'max-content',
        maxWidth,
        boxSizing: 'border-box',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        borderRadius: 999,
        padding: `${n(props.padding, 22) * 0.45}px ${n(props.padding, 22)}px`,
        background: s(props.background, '#fff'),
        color: s(props.color, '#111827'),
        border: `1px solid ${s(props.borderColor, '#e5e7eb')}`,
        fontSize: n(props.fontSize, 30),
        fontFamily: stack,
        fontWeight: 500,
        transform: `scale(${scale * dip})`,
        transformOrigin: 'center',
      }}
    >
      {props.dot !== false && (
        <span
          style={{
            flexShrink: 0,
            width: n(props.fontSize, 30) * 0.42,
            height: n(props.fontSize, 30) * 0.42,
            borderRadius: '50%',
            background: on ? s(props.dotColorOn, '#22c55e') : s(props.dotColorOff, '#9ca3af'),
          }}
        />
      )}
      <span
        style={{
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {on ? s(props.labelAfter, 'On') : s(props.label, 'Auto')}
      </span>
      {props.chevron === true && (
        <span aria-hidden="true" style={{ flexShrink: 0, fontSize: '.8em', lineHeight: 1 }}>
          ⌄
        </span>
      )}
    </div>
  );
}
