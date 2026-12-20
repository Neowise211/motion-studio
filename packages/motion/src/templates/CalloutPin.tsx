import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);

function hexToRgba(hex: string, alpha: number): string {
  const safe = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0f172a';
  const num = Number.parseInt(safe.slice(1, 7), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

function segmentLength(points: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev && curr) len += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
  }
  return Math.max(1, len);
}

export function CalloutPin({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const titleStack = useBundledFont(s(props.fontFamily, 'Inter'), 700);
  const subtitleStack = useBundledFont(s(props.fontFamily, 'Inter'), 400);

  const anchorX = n(props.anchorX, -120);
  const anchorY = n(props.anchorY, 60);
  const cardOffsetX = n(props.cardOffsetX, 220);
  const cardOffsetY = n(props.cardOffsetY, -120);
  const title = s(props.title, 'Smart Timeline');
  const subtitle = s(props.subtitle, 'Frame-accurate keyframe snapping');
  const accentColor = s(props.accentColor, '#38bdf8');
  const cardBg = s(props.cardBg, '#0f172a');
  const cardOpacity = clamp(n(props.cardOpacity, 0.86), 0.2, 1);
  const textColor = s(props.textColor, '#f8fafc');
  const subtitleColor = s(props.subtitleColor, '#cbd5e1');
  const borderColor = s(props.borderColor, '#334155');
  const lineWidth = clamp(n(props.lineWidth, 3), 1, 12);
  const dotRadius = clamp(n(props.dotRadius, 9), 4, 30);
  const pulseRings = Math.round(clamp(n(props.pulseRings, 3), 1, 4));
  const cardWidth = clamp(n(props.cardWidth, 360), 160, Math.max(160, Math.min(900, frameWidth - 48)));
  const titleSize = clamp(n(props.titleSize, 28), 16, 72);
  const subtitleSize = clamp(n(props.subtitleSize, 18), 12, 48);
  const startFrame = Math.max(0, n(props.startFrame, 0));
  const drawFrames = Math.max(1, n(props.drawFrames, 24));
  const elbowStyle = s(props.elbowStyle, 'horizontal');

  const ax = r2(
    clamp(frameWidth / 2 + anchorX, dotRadius * 2, Math.max(dotRadius * 2, frameWidth - dotRadius * 2)),
  );
  const ay = r2(
    clamp(frameHeight / 2 + anchorY, dotRadius * 2, Math.max(dotRadius * 2, frameHeight - dotRadius * 2)),
  );

  const goesRight = cardOffsetX >= 0;
  const rawAttachX = ax + cardOffsetX;
  const cardLeft = r2(
    goesRight
      ? clamp(rawAttachX, 24, Math.max(24, frameWidth - cardWidth - 24))
      : clamp(rawAttachX - cardWidth, 24, Math.max(24, frameWidth - cardWidth - 24)),
  );
  const cardCenterY = r2(clamp(ay + cardOffsetY, 80, Math.max(80, frameHeight - 80)));
  const cx = r2(goesRight ? cardLeft : cardLeft + cardWidth);
  const cy = cardCenterY;

  let points: [number, number][];
  if (elbowStyle === 'diagonal') {
    points = [
      [ax, ay],
      [cx, cy],
    ];
  } else if (elbowStyle === 'vertical') {
    points = [
      [ax, ay],
      [ax, cy],
      [cx, cy],
    ];
  } else {
    const dx = cx - ax;
    const dy = cy - ay;
    const dir = dx >= 0 ? 1 : -1;
    const diagSpan = Math.min(
      Math.abs(dx) * 0.55,
      Math.abs(dy) > 4 ? Math.abs(dy) * 0.85 : Math.abs(dx) * 0.35,
    );
    const ex = r2(ax + dir * diagSpan);
    points = [
      [ax, ay],
      [ex, cy],
      [cx, cy],
    ];
  }

  const d = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${r2(pt[0])} ${r2(pt[1])}`).join(' ');
  const totalLen = r2(segmentLength(points));
  const drawT = easeOutCubic(windowProgress(frame, startFrame, drawFrames));
  const dashOffset = r2(totalLen * (1 - drawT));

  const cardStart = startFrame + Math.round(drawFrames * 0.5);
  const cardT = easeOutCubic(windowProgress(frame, cardStart, Math.max(8, Math.round(drawFrames * 0.65))));
  const cardShiftX = r2((1 - cardT) * (goesRight ? 20 : -20));
  const cardScale = r2(0.94 + 0.06 * cardT);
  const anchorScale = r2(0.7 + 0.3 * easeOutCubic(windowProgress(frame, startFrame, 10)));
  const endpointScale = r2(clamp((drawT - 0.78) / 0.22, 0, 1));

  return (
    <div
      data-testid="callout-pin"
      data-draw-progress={r2(drawT)}
      style={{
        position: 'absolute',
        inset: 0,
        width: frameWidth,
        height: frameHeight,
        pointerEvents: 'none',
      }}
    >
      <svg
        width={frameWidth}
        height={frameHeight}
        viewBox={`0 0 ${frameWidth} ${frameHeight}`}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'visible',
        }}
      >
        <title>{title || 'Callout annotation'}</title>

        {/* Concentric pulsing anchor rings */}
        {['ring-0', 'ring-1', 'ring-2', 'ring-3'].slice(0, pulseRings).map((ringId, idx) => {
          const cycle = (((Math.max(0, frame) * 0.032 + idx / pulseRings) % 1) + 1) % 1;
          const ringR = r2(dotRadius + cycle * dotRadius * 3.8);
          const ringOpacity = r2((1 - cycle) * 0.72);
          return (
            <circle
              key={ringId}
              data-testid="callout-pulse-ring"
              cx={ax}
              cy={ay}
              r={ringR}
              fill="none"
              stroke={accentColor}
              strokeWidth={r2(Math.max(1.2, lineWidth * 0.75))}
              strokeOpacity={ringOpacity}
            />
          );
        })}

        {/* Soft halo under the elbow leader line */}
        <path
          d={d}
          fill="none"
          stroke={accentColor}
          strokeWidth={r2(lineWidth * 2.8)}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={0.22}
          strokeDasharray={totalLen}
          strokeDashoffset={dashOffset}
        />

        {/* Crisp elbow SVG leader line */}
        <path
          data-testid="callout-leader-line"
          d={d}
          fill="none"
          stroke={accentColor}
          strokeWidth={lineWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={totalLen}
          strokeDashoffset={dashOffset}
        />

        {/* Endpoint junction dot at card edge */}
        <circle
          cx={cx}
          cy={cy}
          r={r2(Math.max(3, lineWidth * 1.4) * endpointScale)}
          fill={accentColor}
          opacity={endpointScale}
        />

        {/* Anchor core dot */}
        <circle cx={ax} cy={ay} r={r2(dotRadius * 1.65 * anchorScale)} fill={hexToRgba(accentColor, 0.25)} />
        <circle
          data-testid="callout-anchor-dot"
          cx={ax}
          cy={ay}
          r={r2(dotRadius * anchorScale)}
          fill={accentColor}
          stroke="#ffffff"
          strokeWidth={r2(Math.max(2, dotRadius * 0.26))}
        />
      </svg>

      {/* Frosted elevated callout card */}
      <div
        data-testid="callout-card"
        style={{
          position: 'absolute',
          left: cardLeft,
          top: cardCenterY,
          width: cardWidth,
          boxSizing: 'border-box',
          padding: `${Math.round(titleSize * 0.65)}px ${Math.round(titleSize * 0.8)}px`,
          borderRadius: Math.round(titleSize * 0.6),
          background: `linear-gradient(145deg, ${hexToRgba(accentColor, 0.14)} 0%, ${hexToRgba(cardBg, cardOpacity)} 55%)`,
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: `1.5px solid ${borderColor}`,
          boxShadow: `0 20px 48px rgba(2, 6, 23, 0.45), 0 0 28px ${hexToRgba(accentColor, 0.16)}, inset 0 1px 0 rgba(255, 255, 255, 0.12)`,
          opacity: r2(cardT),
          transform: `translate(${cardShiftX}px, -50%) scale(${cardScale})`,
          transformOrigin: goesRight ? 'left center' : 'right center',
          display: 'flex',
          flexDirection: 'column',
          gap: Math.round(titleSize * 0.24),
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: Math.round(titleSize * 0.36),
          }}
        >
          <span
            aria-hidden="true"
            style={{
              flex: '0 0 auto',
              width: Math.max(8, Math.round(titleSize * 0.38)),
              height: Math.max(8, Math.round(titleSize * 0.38)),
              borderRadius: '50%',
              background: accentColor,
              boxShadow: `0 0 14px ${hexToRgba(accentColor, 0.75)}`,
            }}
          />
          <span
            style={{
              fontFamily: titleStack,
              fontSize: titleSize,
              fontWeight: 700,
              color: textColor,
              lineHeight: 1.15,
              letterSpacing: '-0.015em',
            }}
          >
            {title}
          </span>
        </div>

        {subtitle && (
          <span
            style={{
              fontFamily: subtitleStack,
              fontSize: subtitleSize,
              fontWeight: 400,
              color: subtitleColor,
              lineHeight: 1.38,
              paddingLeft: Math.round(titleSize * 0.74),
            }}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
