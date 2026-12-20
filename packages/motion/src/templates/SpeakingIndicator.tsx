import type { MotionComponentProps } from '../index';
import { Bars, speechBars } from './people';

export function SpeakingIndicator({ frame, width, height, props }: MotionComponentProps) {
  const count = Math.round(Number(props.bars));
  const barWidth = Number(props.barWidth);
  const gap = Number(props.gap);
  const speech = speechBars(
    count,
    frame,
    Number(props.activeStart),
    Number(props.activeFrames),
    Number(props.seed),
    Number(props.speed),
    Number(props.amplitude),
  );
  const visible = speech.level > 0 || Boolean(props.restVisible);
  return (
    <div style={{ position: 'absolute', inset: 0, width, height, overflow: 'hidden' }}>
      {visible && (
        <div
          data-testid="speaking-indicator"
          data-active={speech.level > 0}
          style={{
            position: 'absolute',
            left: width / 2 + Number(props.x),
            top: height / 2 + Number(props.y),
            transform: 'translate(-50%, -50%)',
          }}
        >
          <Bars
            heights={speech.heights}
            barWidth={barWidth}
            gap={gap}
            height={Number(props.height)}
            colorFrom={String(props.colorFrom)}
            colorTo={String(props.colorTo)}
          />
        </div>
      )}
    </div>
  );
}
