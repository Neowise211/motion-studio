/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated stamp speckles */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, hash01, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexToRgba(hex: string, alpha: number): string {
  const safeAlpha = r2(clamp(alpha, 0, 1));
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return `rgba(9, 9, 11, ${safeAlpha})`;
  }
  const n = Number.parseInt(hex.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
}

export function StampText({ frame, props }: MotionComponentProps) {
  const text = str(props.text, 'APPROVED');
  const sublabel = str(props.sublabel, 'FINAL CUT // VERIFIED');
  const slamFrame = Math.max(0, num(props.slamFrame, 8));
  const slamDuration = Math.max(2, num(props.slamDuration, 7));
  const rotateDeg = clamp(num(props.rotateDeg, -11), -45, 45);
  const borderStyle = str(props.borderStyle, 'double');
  const color = str(props.color, '#ef4444');
  const bgColor = str(props.bgColor, '#09090b');
  const bgOpacity = clamp(num(props.bgOpacity, 0.18), 0, 1);
  const scalePunch = clamp(num(props.scalePunch, 2.8), 1.1, 5);
  const shakeAmount = clamp(num(props.shakeAmount, 14), 0, 48);
  const shakeFrames = Math.max(0, num(props.shakeFrames, 12));
  const fontSize = clamp(num(props.fontSize, 108), 28, 220);
  const stack = useBundledFont(str(props.fontFamily, 'Inter'), 700);
  const seed = num(props.seed, 9);
  const showDust = props.showDust !== false;
  const padding = clamp(num(props.padding, 64), 0, 300);
  const transparent = props.transparent !== false;
  const background = str(props.background, '#0b0d12');

  const impactFrame = slamFrame + slamDuration - 1;
  const visible = frame >= slamFrame;

  // Slam scale: aggressive drop from scalePunch -> 0.94 -> damped rebound to 1.0.
  let scale = scalePunch;
  let opacity = 0;
  let angle = rotateDeg;

  if (visible) {
    if (frame <= impactFrame) {
      const t = windowProgress(frame, slamFrame, slamDuration);
      const easeIn = t * t * t;
      scale = r2(scalePunch + (0.94 - scalePunch) * easeIn);
      opacity = r2(clamp(t * 3.2, 0, 1));
      angle = r2(rotateDeg + 7 * (1 - easeIn));
    } else {
      const settleFrame = frame - impactFrame;
      const settleT = clamp(settleFrame / 10, 0, 1);
      const rebound = -0.06 * Math.exp(-settleT * 4.5) * Math.cos(settleT * Math.PI * 2.2);
      scale = r2(1 + rebound);
      opacity = 1;
      angle = rotateDeg;
    }
  }

  // Deterministic micro screen-shake settle driven purely by frame & seed.
  let shakeX = 0;
  let shakeY = 0;
  let shakeRot = 0;
  if (shakeAmount > 0 && shakeFrames > 0 && frame >= impactFrame && frame < impactFrame + shakeFrames) {
    const dt = frame - impactFrame;
    const decay = Math.exp((-dt / Math.max(1, shakeFrames)) * 3.8);
    shakeX = r2((hash01(seed, dt, 19) - 0.5) * 2 * shakeAmount * decay);
    shakeY = r2((hash01(seed, dt, 37) - 0.5) * 2 * shakeAmount * decay);
    shakeRot = r2((hash01(seed, dt, 59) - 0.5) * 2 * 1.8 * decay);
  }

  // Impact burst ticks expanding outward on hit.
  const dustT = windowProgress(frame, impactFrame, 14);
  const dustVisible = showDust && frame >= impactFrame && dustT < 1;
  const dustEased = easeOutCubic(dustT);

  const outerBorderWidth = Math.max(4, Math.round(fontSize * 0.08));
  const innerBorderWidth = Math.max(2, Math.round(fontSize * 0.028));
  const padX = Math.round(fontSize * 0.5);
  const padY = Math.round(fontSize * 0.24);
  const borderCss = borderStyle === 'dashed' ? 'dashed' : 'solid';

  // Deterministic ink distress speckles across the stamp surface.
  const speckles = Array.from({ length: 28 }, (_, i) => ({
    cx: r2(hash01(seed, i, 3) * 100),
    cy: r2(hash01(seed, i, 7) * 100),
    r: r2(0.8 + hash01(seed, i, 13) * 2.1),
  }));

  const burstTicks = Array.from({ length: 12 }, (_, i) => {
    const theta = (i / 12) * Math.PI * 2 + (hash01(seed, i, 29) - 0.5) * 0.16;
    const r0 = 150 + dustEased * 115;
    const r1 = r0 + 26 * (1 - dustEased * 0.6);
    return {
      x1: r2(300 + Math.cos(theta) * r0),
      y1: r2(160 + Math.sin(theta) * (r0 * 0.55)),
      x2: r2(300 + Math.cos(theta) * r1),
      y2: r2(160 + Math.sin(theta) * (r1 * 0.55)),
    };
  });

  return (
    <AbsoluteFill
      data-template="stampText"
      data-seed={String(seed)}
      data-border-style={borderStyle}
      style={{
        background: transparent ? 'transparent' : background,
        padding,
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translate3d(${shakeX}px, ${shakeY}px, 0) rotate(${r2(angle + shakeRot)}deg) scale(${scale})`,
          opacity,
          maxWidth: '100%',
        }}
      >
        {/* Radial impact burst ticks */}
        {dustVisible && (
          <svg
            aria-hidden="true"
            viewBox="0 0 600 320"
            style={{
              position: 'absolute',
              width: '150%',
              height: '185%',
              overflow: 'visible',
              pointerEvents: 'none',
              opacity: r2(1 - dustT),
            }}
          >
            {burstTicks.map((tick, i) => (
              <line
                key={`b-${i}`}
                x1={tick.x1}
                y1={tick.y1}
                x2={tick.x2}
                y2={tick.y2}
                stroke={color}
                strokeWidth={Math.max(2, r2(4 * (1 - dustEased * 0.5)))}
                strokeLinecap="round"
              />
            ))}
          </svg>
        )}

        {/* Stamp outer frame */}
        <div
          data-stamp-badge=""
          style={{
            position: 'relative',
            display: 'inline-flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: `${padY}px ${padX}px`,
            border: `${outerBorderWidth}px ${borderCss} ${color}`,
            borderRadius: Math.max(8, Math.round(fontSize * 0.12)),
            backgroundColor: hexToRgba(bgColor, bgOpacity),
            boxShadow: `0 0 0 1px ${hexToRgba(color, 0.25)}, inset 0 0 0 1px ${hexToRgba(color, 0.2)}`,
            overflow: 'hidden',
            maxWidth: '100%',
          }}
        >
          {/* Inner hairline border for double-stamp editorial framing */}
          {borderStyle === 'double' && (
            <div
              aria-hidden="true"
              data-stamp-inner-border=""
              style={{
                position: 'absolute',
                inset: 8,
                border: `${innerBorderWidth}px solid ${color}`,
                borderRadius: Math.max(4, Math.round(fontSize * 0.06)),
                pointerEvents: 'none',
                opacity: 0.9,
              }}
            />
          )}

          {/* Deterministic ink distress speckles */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              opacity: 0.26,
            }}
          >
            {speckles.map((sp, i) => (
              <circle key={`d-${i}`} cx={sp.cx} cy={sp.cy} r={sp.r} fill={bgColor} />
            ))}
          </svg>

          <div
            style={{
              position: 'relative',
              fontFamily: stack,
              fontSize,
              fontWeight: 700,
              lineHeight: 0.95,
              letterSpacing: r2(Math.max(2, fontSize * 0.06)),
              textTransform: 'uppercase',
              color,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {text}
          </div>

          {sublabel.trim().length > 0 && (
            <div
              style={{
                position: 'relative',
                marginTop: Math.max(8, Math.round(fontSize * 0.12)),
                paddingTop: Math.max(6, Math.round(fontSize * 0.08)),
                borderTop: `2px solid ${hexToRgba(color, 0.72)}`,
                width: '100%',
                fontFamily: stack,
                fontSize: Math.max(14, Math.round(fontSize * 0.2)),
                fontWeight: 700,
                letterSpacing: r2(Math.max(3, fontSize * 0.045)),
                textTransform: 'uppercase',
                color,
                textAlign: 'center',
                opacity: 0.92,
              }}
            >
              {sublabel}
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
}
