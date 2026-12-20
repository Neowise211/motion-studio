import { interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
function hash(x: number, y: number) {
  const z = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return z - Math.floor(z);
}
export function Halftone({ frame, props, assetUrls }: MotionComponentProps) {
  const width = n(props.width, 1280),
    height = n(props.height, 720),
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
  const dots = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const value = s(props.mode, 'luminance') === 'uniform' ? n(props.density, 0.5) : hash(x, y);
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
      height - reveal * (height + amplitude) + Math.sin((i / 24) * Math.PI * 2 * frequency) * amplitude;
    return `${x},${y}`;
  }).join(' ');
  const clipPath = `${wave} ${width},${height} 0,${height}`;
  return (
    <div
      style={{
        width,
        height,
        borderRadius: n(props.radius, 0),
        overflow: 'hidden',
        position: 'relative',
        background: s(props.paperColor, '#f4efe6'),
      }}
    >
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
      {imageUrl && (
        <img
          src={imageUrl}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: mix,
            clipPath: `polygon(${clipPath.replaceAll(',', ' ')} )`,
          }}
        />
      )}
    </div>
  );
}
