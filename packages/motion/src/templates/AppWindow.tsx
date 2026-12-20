import { Img, interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const s = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

export function AppWindow({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
  assetUrls,
}: MotionComponentProps) {
  const stack = useBundledFont('Inter', 600);
  const width = n(props.width, 1100),
    height = n(props.height, 700),
    radius = n(props.radius, 22);
  const enterFrames = Math.max(1, n(props.enterFrames, 18));
  const entrance = s(props.entrance, 'pop');
  const t =
    entrance === 'none'
      ? 1
      : interpolate(frame, [0, enterFrames], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const scale = entrance === 'pop' ? 0.92 + t * 0.08 : 1;
  const translateY = entrance === 'rise' ? (1 - t) * 28 : 0;
  const imageId = s(props.image, '');
  const imageUrl = imageId ? assetUrls?.[imageId] : undefined;
  const barColor = s(props.barColor, '#2b2b36');
  const titleColor = s(props.titleColor, '#e6e6ee');
  const footer = Boolean(props.footer);
  const footerButtons = Math.max(0, Math.round(n(props.footerButtons, 3)));
  return (
    <div
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        background:
          s(props.bodyFrom, '#f6f7fb') === s(props.bodyTo, '#dfe4f2')
            ? s(props.bodyFrom, '#f6f7fb')
            : `linear-gradient(${n(props.bodyAngle, 160)}deg, ${s(props.bodyFrom, '#f6f7fb')}, ${s(props.bodyTo, '#dfe4f2')})`,
        boxShadow: `0 ${8 + n(props.shadow, 0.5) * 28}px ${16 + n(props.shadow, 0.5) * 38}px rgba(15, 23, 42, ${n(props.shadow, 0.5) * 0.35})`,
        transform: `translateY(${translateY}px) scale(${scale})`,
        opacity: t,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: stack,
      }}
    >
      <div
        style={{
          height: n(props.barHeight, 56),
          flexShrink: 0,
          background: barColor,
          display: 'flex',
          alignItems: 'center',
          padding: '0 18px',
          gap: 10,
          color: titleColor,
        }}
      >
        {props.trafficLights !== false && (
          <div style={{ display: 'flex', gap: 8 }}>
            {['#ff5f57', '#febc2e', '#28c840'].map((color) => (
              <span
                key={color}
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: color,
                }}
              />
            ))}
          </div>
        )}
        <span
          style={{
            marginLeft: props.trafficLights !== false ? 8 : 0,
            fontSize: 16,
            fontWeight: 600,
          }}
        >
          {s(props.title, 'Untitled')}
        </span>
      </div>
      <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
        {imageUrl && (
          <Img
            src={imageUrl}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        )}
      </div>
      {footer && (
        <div
          style={{
            height: n(props.barHeight, 56) * 0.9,
            flexShrink: 0,
            background: barColor,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 18px',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            {['one', 'two', 'three', 'four', 'five'].slice(0, footerButtons).map((key) => (
              <span
                key={key}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,.35)',
                }}
              />
            ))}
          </div>
          <span
            style={{
              background: s(props.buttonColor, '#3b82f6'),
              color: '#fff',
              borderRadius: 999,
              padding: '8px 18px',
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            {s(props.buttonLabel, 'Continue')}
          </span>
        </div>
      )}
    </div>
  );
}
