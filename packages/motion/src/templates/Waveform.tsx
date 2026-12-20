/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';

function noise(seed: number, index: number, frame: number) {
  const x = Math.sin(seed * 12.9898 + index * 78.233 + frame * 0.17) * 43758.5453;
  return x - Math.floor(x);
}
export function Waveform({ frame, props, width, height }: MotionComponentProps) {
  const count = Math.max(1, Math.floor(Number(props.count ?? 40)));
  const barWidth = Number(props.barWidth ?? 12);
  const gap = Number(props.gap ?? 6);
  const total = count * barWidth + (count - 1) * gap;
  const amp = Number(props.amplitude ?? 0.8);
  const maxHeight = Number(props.height ?? 280);
  const taper = Number(props.taper ?? 0.35);
  const seed = Number(props.seed ?? 7);
  const speed = Number(props.speed ?? 1);
  const bars = Array.from({ length: count }, (_, i) => {
    const edge = Math.abs(i - (count - 1) / 2) / Math.max(1, (count - 1) / 2);
    const base = 0.35 + noise(seed, i, Math.floor(frame * speed)) * 0.65;
    const h = maxHeight * amp * base * (1 - taper * edge);
    return (
      <div
        key={String(i)}
        style={{
          width: barWidth,
          height: h,
          borderRadius: Number(props.radius ?? 6),
          background: `linear-gradient(180deg, ${props.colorFrom}, ${props.colorTo})`,
        }}
      />
    );
  });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          display: 'flex',
          alignItems: props.mirror ? 'center' : 'flex-end',
          gap,
          width: Math.min(width - 32, total),
          height: Math.min(height - 32, maxHeight * 2),
        }}
      >
        {bars}
      </div>
    </AbsoluteFill>
  );
}
