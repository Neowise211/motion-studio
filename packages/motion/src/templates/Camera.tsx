import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';

/** Camera clips draw no pixels. TimelineComposition consumes their props as a group transform. */
export function Camera(_props: MotionComponentProps) {
  return <AbsoluteFill style={{ pointerEvents: 'none' }} />;
}
