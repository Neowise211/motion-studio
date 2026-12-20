import { Img, interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
export function ImageCard({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
  assetUrls,
}: MotionComponentProps) {
  const stack = useBundledFont('Inter', 500);
  const fit = s(props.fit, 'content');
  const width = fit === 'frame' ? frameWidth : n(props.width, 640),
    height = fit === 'frame' ? frameHeight : n(props.height, 480),
    radius = n(props.radius, 28),
    start = n(props.enterStart, 0),
    frames = Math.max(1, n(props.enterFrames, 20));
  const entrance = s(props.entrance, 'pop');
  const t =
    entrance === 'none'
      ? 1
      : interpolate(frame, [start, start + frames], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const float = n(props.float, 0.3),
    imageId = s(props.image, ''),
    imageUrl = imageId ? assetUrls?.[imageId] : undefined;
  const transform = `${entrance === 'pop' ? `scale(${0.92 + t * 0.08})` : ''} ${entrance === 'rise' ? `translateY(${(1 - t) * 30}px)` : ''} translateY(${Math.sin(frame * 0.08) * float * 8}px)`;
  return (
    <div
      style={{
        width,
        height,
        borderRadius: radius,
        padding: n(props.padding, 12),
        boxSizing: 'border-box',
        background: s(props.background, '#fff'),
        border: `${n(props.borderWidth, 2)}px solid ${s(props.borderColor, '#e5e7eb')}`,
        boxShadow: `0 ${8 + n(props.shadow, 0.5) * 24}px ${16 + n(props.shadow, 0.5) * 34}px rgba(15,23,42,${n(props.shadow, 0.5) * 0.28})`,
        opacity: entrance === 'fade' ? t : 1,
        transform,
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        overflow: 'hidden',
      }}
    >
      {imageUrl && (
        <Img
          src={imageUrl}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            borderRadius: Math.max(0, radius - n(props.padding, 12)),
          }}
        />
      )}
      {s(props.label, '') && (
        <span
          style={{
            position: 'absolute',
            left: n(props.padding, 12) + 10,
            bottom: n(props.padding, 12) + 10,
            background: 'rgba(15,23,42,.75)',
            color: s(props.labelColor, '#fff'),
            borderRadius: 999,
            padding: '6px 12px',
            fontSize: 14,
            fontFamily: stack,
            fontWeight: 500,
          }}
        >
          {s(props.label, '')}
        </span>
      )}
    </div>
  );
}
