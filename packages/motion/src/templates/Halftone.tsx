import { Img, interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
export function Halftone({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
  assetUrls,
}: MotionComponentProps) {
  const fit = s(props.fit, 'content');
  const width = fit === 'frame' ? frameWidth : n(props.width, 1280),
    height = fit === 'frame' ? frameHeight : n(props.height, 720),
    cell = Math.max(4, n(props.cell, 12));
  const imageId = s(props.image, ''),
    imageUrl = imageId ? assetUrls?.[imageId] : undefined;
  const mixStart = n(props.mixStart, 50),
    mixFrames = n(props.mixFrames, 40);
  const mix =
    mixFrames <= 0
      ? n(props.mix, 0)
      : interpolate(frame, [mixStart, mixStart + mixFrames], [n(props.mix, 0), n(props.mixTo, 1)], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const revealStart = n(props.revealStart, 0),
    revealFrames = Math.max(1, n(props.revealFrames, 36));
  const reveal =
    s(props.reveal, 'wave') === 'none'
      ? 1
      : interpolate(frame, [revealStart, revealStart + revealFrames], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
  const amplitude = n(props.waveAmplitude, 40),
    frequency = n(props.waveFrequency, 2);
  const rows = Math.ceil(height / cell),
    cols = Math.ceil(width / cell);
  const uniform = s(props.mode, 'luminance') === 'uniform';
  const dots = [];
  if (uniform)
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const value = n(props.density, 0.5);
        dots.push(
          <circle
            key={`${x}-${y}`}
            cx={x * cell + cell / 2}
            cy={y * cell + cell / 2}
            r={Math.max(0.5, value * cell * 0.48)}
          />,
        );
      }
  const wave = Array.from({ length: 25 }, (_, i) => {
    const x = (i / 24) * width;
    const y =
      height +
      amplitude -
      reveal * (height + 2 * amplitude) +
      Math.sin((i / 24) * Math.PI * 2 * frequency) * amplitude;
    return `${x}px ${y}px`;
  });
  wave.push(`${width}px ${height}px`, `0px ${height}px`);
  const revealClip = s(props.reveal, 'wave') === 'none' ? undefined : `polygon(${wave.join(', ')})`;
  const imageStyle = {
    position: 'absolute' as const,
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
  };
  return (
    <div
      style={{
        width,
        height,
        borderRadius: n(props.radius, 0),
        overflow: 'hidden',
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          clipPath: revealClip,
          background: s(props.paperColor, '#f4efe6'),
        }}
      >
        {imageUrl && s(props.mode, 'luminance') === 'luminance' && (
          <div
            data-testid="halftone-group"
            style={{
              position: 'absolute',
              inset: 0,
              isolation: 'isolate',
              opacity: 1 - mix,
            }}
          >
            <div
              data-testid="halftone-ink"
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background: s(props.inkColor, '#111'),
              }}
            />
            <div
              data-testid="halftone-luminance"
              style={{
                position: 'absolute',
                inset: 0,
                overflow: 'hidden',
                isolation: 'isolate',
                filter: 'contrast(20)',
                background: '#fff',
                mixBlendMode: 'screen',
              }}
            >
              <Img
                data-testid="halftone-source"
                src={imageUrl}
                style={{
                  ...imageStyle,
                  filter: `grayscale(1) blur(${cell / 6}px)`,
                }}
              />
              <div
                data-testid="halftone-screen"
                style={{
                  position: 'absolute',
                  width: `${Math.ceil(Math.hypot(width, height) * 1.5)}px`,
                  height: `${Math.ceil(Math.hypot(width, height) * 1.5)}px`,
                  left: '50%',
                  top: '50%',
                  marginLeft: `${-Math.ceil(Math.hypot(width, height) * 1.5) / 2}px`,
                  marginTop: `${-Math.ceil(Math.hypot(width, height) * 1.5) / 2}px`,
                  transform: `rotate(${n(props.angle, 45)}deg)`,
                  backgroundImage: 'radial-gradient(closest-side, #777, #fff)',
                  backgroundSize: `${cell}px ${cell}px`,
                  mixBlendMode: 'multiply',
                }}
              />
            </div>
            <div
              data-testid="halftone-paper"
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                background: s(props.paperColor, '#f4efe6'),
                mixBlendMode: 'multiply',
              }}
            />
          </div>
        )}
        {uniform && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{
              position: 'absolute',
              inset: 0,
              transform: `rotate(${n(props.angle, 45)}deg) scale(1.25)`,
              transformOrigin: 'center',
              opacity: 1 - mix,
            }}
            aria-hidden="true"
          >
            <g fill={s(props.inkColor, '#111')}>{dots}</g>
          </svg>
        )}
        {imageUrl && (
          <Img data-testid="halftone-image" src={imageUrl} style={{ ...imageStyle, opacity: mix }} />
        )}
      </div>
    </div>
  );
}
