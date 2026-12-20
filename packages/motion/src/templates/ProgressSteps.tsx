/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#111827';
  const n = Number.parseInt(clean.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

export function ProgressSteps({ frame, width, height, props }: MotionComponentProps) {
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const isPortrait = h > w;
  const rawSteps = typeof props.steps === 'string' ? props.steps : 'Connect | Analyze | Polish | Export';
  const parsedSteps = rawSteps
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const steps = parsedSteps.length > 0 ? parsedSteps : ['Step 1', 'Step 2', 'Step 3'];
  const count = steps.length;

  const activeStart = clamp(num(props.activeStep, 1), 0, count);
  const animateTo = clamp(num(props.animateToStep, Math.min(3, count)), 0, count);
  const accentColor = str(props.accentColor, '#4f46e5');
  const bgColor = str(props.bgColor, '#111827');
  const textColor = str(props.textColor, '#f9fafb');
  const position = str(props.position, 'bottom');
  const transitionStart = Math.max(0, num(props.transitionStart, 12));
  const transitionFrames = Math.max(1, num(props.transitionFrames, 48));
  const stack = useBundledFont(str(props.fontFamily, 'Inter'), 600);

  const sweep = easeOutCubic(windowProgress(frame, transitionStart, transitionFrames));
  const current = activeStart + (animateTo - activeStart) * sweep;
  const connectorFraction = count > 1 ? clamp((current - 1) / (count - 1), 0, 1) : current >= 1 ? 1 : 0;

  const minDim = Math.min(w, h);
  const barWidth = Math.round(isPortrait ? Math.min(w * 0.9, 640) : Math.min(w * 0.78, 1080));
  const nodeSize = Math.round(clamp(minDim * (isPortrait ? 0.056 : 0.052), 28, 52));
  const fontSize = Math.round(clamp(minDim * (isPortrait ? 0.025 : 0.024), 13, 24));
  const badgeFontSize = Math.round(nodeSize * 0.44);
  const padX = Math.round(isPortrait ? 20 : 34);
  const padY = Math.round(isPortrait ? 18 : 22);
  const trackHeight = Math.max(3, Math.round(nodeSize * 0.1));
  const verticalTop =
    position === 'top'
      ? Math.round(h * 0.11)
      : position === 'center'
        ? Math.round(h * 0.5)
        : Math.round(h * 0.88);
  const haloPulse = 1 + Math.sin(frame * 0.18) * 0.14;

  return (
    <div
      data-template="progressSteps"
      data-position={position}
      style={{
        position: 'absolute',
        left: w / 2,
        top: verticalTop,
        translate: '-50% -50%',
        width: barWidth,
        padding: `${padY}px ${padX}px`,
        borderRadius: Math.round(nodeSize * 0.68),
        background: hexToRgba(bgColor, 0.9),
        border: `1px solid ${hexToRgba(textColor, 0.14)}`,
        boxShadow: `0 18px 48px ${hexToRgba('#000000', 0.34)}`,
        fontFamily: stack,
        boxSizing: 'border-box',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          width: '100%',
        }}
      >
        {/* Background track + active fill connector */}
        {count > 1 ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: nodeSize / 2 - trackHeight / 2,
              left: `${50 / count}%`,
              right: `${50 / count}%`,
              height: trackHeight,
              borderRadius: 999,
              background: hexToRgba(textColor, 0.18),
              overflow: 'hidden',
            }}
          >
            <div
              data-testid="progress-steps-fill"
              style={{
                width: `${r2(connectorFraction * 100)}%`,
                height: '100%',
                borderRadius: 999,
                background: accentColor,
              }}
            />
          </div>
        ) : null}

        {steps.map((label, i) => {
          const stepNumber = i + 1;
          const isCompleted =
            current >= stepNumber + 0.98 ||
            (current >= stepNumber && stepNumber < Math.floor(current + 0.02));
          const isActive = !isCompleted && current >= stepNumber - 0.5 && current < stepNumber + 0.98;
          const isReached = current >= stepNumber - 0.02;
          const checkDraw = clamp(current - stepNumber, 0, 1);
          const haloScale = isActive ? r2(haloPulse) : 1;
          const nodeBg = isCompleted ? accentColor : isActive ? bgColor : hexToRgba(textColor, 0.12);
          const nodeBorder = isCompleted || isActive ? accentColor : hexToRgba(textColor, 0.28);
          const labelOpacity = isCompleted || isActive || isReached ? 1 : 0.48;

          return (
            <div
              key={`${label}-${i}`}
              data-step-index={stepNumber}
              data-step-state={isCompleted ? 'done' : isActive ? 'active' : 'upcoming'}
              style={{
                position: 'relative',
                zIndex: 1,
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: Math.round(nodeSize * 0.26),
                minWidth: 0,
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: nodeSize,
                  height: nodeSize,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {isActive ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: -6,
                      borderRadius: '50%',
                      border: `2px solid ${hexToRgba(accentColor, 0.55)}`,
                      transform: `scale(${haloScale})`,
                    }}
                  />
                ) : null}
                <div
                  style={{
                    width: nodeSize,
                    height: nodeSize,
                    borderRadius: '50%',
                    background: nodeBg,
                    border: `2.5px solid ${nodeBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isCompleted ? '#ffffff' : isActive ? textColor : hexToRgba(textColor, 0.68),
                    fontSize: badgeFontSize,
                    fontWeight: 700,
                    lineHeight: 1,
                    boxSizing: 'border-box',
                  }}
                >
                  {isCompleted ? (
                    <svg
                      width={Math.round(nodeSize * 0.52)}
                      height={Math.round(nodeSize * 0.52)}
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 12.5 L10 17.5 L19 7"
                        stroke="#ffffff"
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        pathLength={1}
                        strokeDasharray="1 1"
                        strokeDashoffset={r2(1 - Math.max(0.35, checkDraw))}
                      />
                    </svg>
                  ) : (
                    stepNumber
                  )}
                </div>
              </div>
              <span
                style={{
                  color: textColor,
                  opacity: labelOpacity,
                  fontSize,
                  fontWeight: isActive ? 700 : 500,
                  lineHeight: 1.2,
                  textAlign: 'center',
                  maxWidth: '94%',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
