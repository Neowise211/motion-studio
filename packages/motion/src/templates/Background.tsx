import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';

export function Background({ props }: MotionComponentProps) {
  const color = String(props.color);
  const color2 = String(props.color2);
  const background =
    props.mode === 'linear'
      ? `linear-gradient(${Number(props.angle)}deg, ${color}, ${color2})`
      : props.mode === 'radial'
        ? `radial-gradient(circle at center, ${color}, ${color2})`
        : color;
  return <AbsoluteFill style={{ background }} />;
}
