import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { Bars, enterMotion, exitMotion, idleBob, initialsOf, speechBars, Tile, tileRadius } from './people';

export function Avatar({ frame, width, height, props, assetUrls }: MotionComponentProps) {
  const size = Number(props.size);
  const stack = useBundledFont(String(props.fontFamily), 700);
  const x = Number(props.x);
  const y = Number(props.y);
  const enter = enterMotion(
    frame,
    String(props.enter),
    Number(props.enterStart),
    Number(props.enterFrames),
    size,
  );
  const exit = exitMotion(
    frame,
    String(props.exit),
    Number(props.exitStart),
    Number(props.exitFrames),
    height / 2 - y + size * 1.4,
  );
  const opacity = enter.opacity * exit.opacity;
  const scale = enter.scale * exit.scale;
  const bob = frame >= Number(props.enterStart) ? idleBob(frame, Number(props.idle)) : 0;
  const dy = enter.dy + exit.dy + bob;

  const side = String(props.speaking);
  const barCount = Math.round(Number(props.speakingBars));
  const speech = speechBars(barCount, frame, Number(props.speakingStart), Number(props.speakingFrames), 11);
  const barWidth = Math.max(3, size * 0.05);
  const barsHeight = size * 0.46;
  const barsGap = barWidth * 0.75;
  const barsWidth = barCount * barWidth + (barCount - 1) * barsGap;
  const barsOffset = size / 2 + size * 0.08;
  const showBars = (s: 'left' | 'right') => (side === s || side === 'both') && speech.level > 0;
  const bars = (s: 'left' | 'right') => (
    <div
      data-testid={`avatar-speaking-${s}`}
      style={{
        position: 'absolute',
        top: -barsHeight / 2,
        left: s === 'right' ? barsOffset : -barsOffset - barsWidth,
        width: barsWidth,
      }}
    >
      <Bars
        heights={speech.heights}
        barWidth={barWidth}
        gap={barsGap}
        height={barsHeight}
        colorFrom={String(props.speakingColor)}
        colorTo={String(props.speakingColor)}
      />
    </div>
  );

  const name = String(props.name).trim();
  const chip = String(props.nameStyle) === 'chip';
  const nameSize = Math.max(12, size * 0.14);
  const src = props.image ? assetUrls?.[String(props.image)] : undefined;
  return (
    <div style={{ position: 'absolute', inset: 0, width, height, overflow: 'hidden' }}>
      <div
        data-testid="avatar"
        style={{
          position: 'absolute',
          left: width / 2 + x,
          top: height / 2 + y,
          width: 0,
          height: 0,
          opacity,
          transform: `translateY(${dy}px) rotate(${exit.rotate}deg) scale(${Math.max(0, scale)})`,
        }}
      >
        <Tile
          testId="avatar-tile"
          size={size}
          radius={tileRadius(String(props.shape), size, Number(props.cornerRadius))}
          border={Number(props.border)}
          borderColor={String(props.borderColor)}
          shadow={Number(props.shadow)}
          src={src}
          initials={initialsOf(String(props.initials))}
          color={String(props.color)}
          textColor={String(props.initialsColor)}
          fontStack={stack}
          style={{ position: 'absolute', left: -size / 2, top: -size / 2 }}
        />
        {showBars('left') && bars('left')}
        {showBars('right') && bars('right')}
        {name && (
          <div
            data-testid="avatar-name"
            style={{
              position: 'absolute',
              left: -size,
              width: size * 2,
              top: chip ? size / 2 - nameSize * 0.85 : size / 2 + size * 0.08,
              display: 'flex',
              justifyContent: 'center',
              fontFamily: stack,
              fontWeight: 700,
              fontSize: nameSize,
              lineHeight: 1,
              color: String(props.nameColor),
            }}
          >
            <span
              style={{
                whiteSpace: 'nowrap',
                ...(chip
                  ? {
                      background: String(props.nameBackground),
                      padding: `${nameSize * 0.4}px ${nameSize * 0.9}px`,
                      borderRadius: nameSize * 2,
                      boxShadow: `0 ${nameSize * 0.2}px ${nameSize * 0.6}px rgba(0,0,0,0.25)`,
                    }
                  : {}),
              }}
            >
              {name}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
