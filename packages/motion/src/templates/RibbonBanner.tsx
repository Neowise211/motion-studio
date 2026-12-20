import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);

type StripConfig = {
  id: string;
  phrase: string;
  separator: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  rotateDeg: number;
  speed: number;
  offsetY: number;
  zIndex: number;
  fontSize: number;
  borderWidth: number;
  uppercase: boolean;
  letterSpacing: number;
  paddingY: number;
  shadow: number;
  fontStack: string;
  bannerWidth: number;
  frame: number;
  enterT: number;
  entrance: string;
};

function computeCellWidth(phrase: string, fontSize: number, letterSpacing: number): number {
  const charFactor = 0.64 + Math.max(0, letterSpacing);
  return Math.max(220, Math.ceil(phrase.length * fontSize * charFactor + fontSize * 2.5));
}

function RibbonStrip(cfg: StripConfig) {
  const displayPhrase = (cfg.uppercase ? cfg.phrase.toUpperCase() : cfg.phrase) || 'NOW LIVE';
  const cellWidth = computeCellWidth(displayPhrase, cfg.fontSize, cfg.letterSpacing);
  const count = Math.ceil(cfg.bannerWidth / cellWidth) + 4;
  const shift = (((cfg.frame * cfg.speed) % cellWidth) + cellWidth) % cellWidth;
  const trackOffsetX = r2(-shift - cellWidth);

  const slideX = cfg.entrance === 'slide' ? r2((1 - cfg.enterT) * (cfg.speed >= 0 ? -360 : 360)) : 0;
  const scaleY = cfg.entrance === 'unfold' ? r2(cfg.enterT) : 1;
  const opacity = cfg.entrance === 'none' ? 1 : r2(clamp(cfg.enterT * 1.25, 0, 1));

  return (
    <div
      data-testid={`ribbon-strip-${cfg.id}`}
      data-scroll-offset={trackOffsetX}
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: cfg.bannerWidth,
        paddingTop: cfg.paddingY,
        paddingBottom: cfg.paddingY,
        background: cfg.bgColor,
        color: cfg.textColor,
        borderTop: cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${cfg.borderColor}` : 'none',
        borderBottom: cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${cfg.borderColor}` : 'none',
        boxShadow:
          cfg.shadow > 0
            ? `0 ${r2(10 + cfg.shadow * 18)}px ${r2(24 + cfg.shadow * 34)}px rgba(2, 6, 23, ${r2(cfg.shadow * 0.45)})`
            : undefined,
        transform: `translate(-50%, calc(-50% + ${r2(cfg.offsetY)}px)) translateX(${slideX}px) rotate(${r2(cfg.rotateDeg)}deg) scaleY(${scaleY})`,
        transformOrigin: 'center',
        opacity,
        overflow: 'hidden',
        zIndex: cfg.zIndex,
        whiteSpace: 'nowrap',
      }}
    >
      <div
        data-testid={`ribbon-track-${cfg.id}`}
        style={{
          display: 'flex',
          alignItems: 'center',
          width: count * cellWidth,
          transform: `translateX(${trackOffsetX}px)`,
          willChange: 'transform',
        }}
      >
        {Array.from({ length: count }, (_, idx) => `${cfg.id}_${idx}`).map((cellKey) => (
          <div
            key={cellKey}
            style={{
              flex: '0 0 auto',
              width: cellWidth,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-around',
              fontFamily: cfg.fontStack,
              fontSize: cfg.fontSize,
              fontWeight: 800,
              letterSpacing: `${r2(cfg.letterSpacing)}em`,
              lineHeight: 1.05,
            }}
          >
            <span>{displayPhrase}</span>
            <span aria-hidden="true" style={{ fontSize: '0.74em', opacity: 0.9 }}>
              {cfg.separator}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RibbonBanner({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const stack = useBundledFont(s(props.fontFamily, 'Plus Jakarta Sans'), 700);

  const text = s(props.text, 'LAUNCHING NOW');
  const secondaryText = s(props.secondaryText, 'BUILT FOR SPEED');
  const separator = s(props.separator, '✦');
  const rotateDeg = clamp(n(props.rotateDeg, -6), -45, 45);
  const speed = clamp(n(props.speed, 4), -20, 20);
  const bgColor = s(props.bgColor, '#facc15');
  const textColor = s(props.textColor, '#0f172a');
  const borderColor = s(props.borderColor, '#0f172a');
  const secondaryBgColor = s(props.secondaryBgColor, '#0f172a');
  const secondaryTextColor = s(props.secondaryTextColor, '#f8fafc');
  const fontSize = clamp(n(props.fontSize, 56), 18, 160);
  const borderWidth = clamp(n(props.borderWidth, 3), 0, 12);
  const uppercase = props.uppercase !== false;
  const letterSpacing = clamp(n(props.letterSpacing, 0.06), -0.05, 0.3);
  const paddingY = clamp(n(props.paddingY, 22), 6, 80);
  const dual = props.dual === true;
  const dualGap = clamp(n(props.dualGap, 0), 0, 600);
  const shadow = clamp(n(props.shadow, 0.55), 0, 1);
  const x = n(props.x, 0);
  const y = n(props.y, 0);
  const entrance = s(props.entrance, 'none');
  const enterFrames = Math.max(1, n(props.enterFrames, 18));

  const enterT = entrance === 'none' ? 1 : easeOutCubic(windowProgress(frame, 0, enterFrames));
  const bannerWidth = Math.ceil(Math.hypot(frameWidth, frameHeight) * 1.4);
  const backRotateDeg = rotateDeg === 0 ? 4 : -rotateDeg;

  return (
    <div
      data-testid="ribbon-banner"
      data-dual={dual ? 'true' : 'false'}
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + x),
        top: r2(frameHeight / 2 + y),
        translate: '-50% -50%',
        width: frameWidth,
        height: frameHeight,
        pointerEvents: 'none',
        overflow: 'visible',
      }}
    >
      {dual && (
        <RibbonStrip
          id="secondary"
          phrase={secondaryText || text}
          separator={separator}
          bgColor={secondaryBgColor}
          textColor={secondaryTextColor}
          borderColor={borderColor}
          rotateDeg={backRotateDeg}
          speed={-speed}
          offsetY={-dualGap / 2}
          zIndex={1}
          fontSize={fontSize}
          borderWidth={borderWidth}
          uppercase={uppercase}
          letterSpacing={letterSpacing}
          paddingY={paddingY}
          shadow={shadow}
          fontStack={stack}
          bannerWidth={bannerWidth}
          frame={frame}
          enterT={enterT}
          entrance={entrance}
        />
      )}
      <RibbonStrip
        id="primary"
        phrase={text}
        separator={separator}
        bgColor={bgColor}
        textColor={textColor}
        borderColor={borderColor}
        rotateDeg={rotateDeg}
        speed={speed}
        offsetY={dual ? dualGap / 2 : 0}
        zIndex={2}
        fontSize={fontSize}
        borderWidth={borderWidth}
        uppercase={uppercase}
        letterSpacing={letterSpacing}
        paddingY={paddingY}
        shadow={shadow}
        fontStack={stack}
        bannerWidth={bannerWidth}
        frame={frame}
        enterT={enterT}
        entrance={entrance}
      />
    </div>
  );
}
