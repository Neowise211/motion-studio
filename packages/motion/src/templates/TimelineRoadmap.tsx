import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

export type MilestoneItem = {
  id: string;
  label: string;
  detail: string;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.2 * (c - 1) ** 3 + 1.2 * (c - 1) ** 2;
};

const n = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const s = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

/** Parses pipe-separated (or newline-separated) `Label :: Detail` strings into up to 6 milestones. */
export function parseMilestones(raw: string): MilestoneItem[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const entries = (normalized.includes('|') ? normalized.split('|') : normalized.split('\n'))
    .map((e) => e.trim())
    .filter((e) => e.length > 0)
    .slice(0, 6);
  return entries.map((entry, idx) => {
    const parts = entry.split('::').map((p) => p.trim());
    const label = parts[0] || `Step ${idx + 1}`;
    const detail = parts[1] || '';
    return {
      id: `ms-${idx}-${label.slice(0, 12)}`,
      label,
      detail,
    };
  });
}

export function TimelineRoadmap({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
}: MotionComponentProps) {
  const font = useBundledFont('Inter', 600);
  const isPortrait = frameHeight > frameWidth;
  const layoutPref = s(props.layout, 'auto');
  const orientation: 'horizontal' | 'vertical' =
    layoutPref === 'horizontal'
      ? 'horizontal'
      : layoutPref === 'vertical'
        ? 'vertical'
        : isPortrait
          ? 'vertical'
          : 'horizontal';

  const isLight = s(props.theme, 'dark') === 'light';
  const accentColor = s(props.accentColor, '#38bdf8');
  const completedColor = s(props.completedColor, '#22c55e');
  const showPulse = props.showPulse !== false;
  const title = s(props.title, '').trim();
  const activeStep = Math.max(0, Math.round(n(props.activeStep, 3)));
  const startFrame = Math.max(0, n(props.startFrame, 6));
  const drawFrames = Math.max(6, n(props.drawFrames, 72));

  const milestones = parseMilestones(
    s(
      props.milestones,
      'Alpha :: Core engine live | Beta :: Public preview | RC :: Performance pass | Launch :: General release',
    ),
  );
  const count = milestones.length;

  const rawWidth = n(props.width, 0);
  const containerWidth =
    rawWidth > 0
      ? rawWidth
      : orientation === 'vertical'
        ? Math.min(780, Math.round(frameWidth * 0.84))
        : Math.min(1560, Math.round(frameWidth * 0.84));

  const textColor = isLight ? '#0f172a' : '#f8fafc';
  const detailColor = isLight ? '#475569' : '#94a3b8';
  const trackColor = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)';
  const upcomingFill = isLight ? '#ffffff' : '#111827';
  const upcomingBorder = isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.28)';

  const rawProgress = clamp01((frame - startFrame) / drawFrames);
  const lineProgress = easeOutCubic(rawProgress);
  const nodeSize = orientation === 'vertical' ? 46 : 44;
  const pulsePhase = 0.5 + 0.5 * Math.sin(frame * 0.16);
  const pulseScale = 1 + pulsePhase * 0.65;
  const pulseOpacity = showPulse ? 0.55 * (1 - pulsePhase * 0.85) : 0;

  const titleOpacity = title ? easeOutCubic(clamp01(frame / 14)) : 0;
  const titleDy = title ? (1 - titleOpacity) * 16 : 0;

  // Target fraction of the connector line reached at the active milestone.
  const linePct = (lineProgress * 100).toFixed(2);
  const stepReach = (idx: number) => {
    const target = count > 1 ? idx / (count - 1) : 0;
    return clamp01((lineProgress - target * 0.82) / 0.18);
  };

  return (
    <div
      data-testid="timeline-roadmap"
      data-orientation={orientation}
      data-progress={lineProgress.toFixed(3)}
      style={{
        position: 'absolute',
        left: frameWidth / 2 + n(props.x, 0),
        top: frameHeight / 2 + n(props.y, 0),
        translate: '-50% -50%',
        width: containerWidth,
        display: 'flex',
        flexDirection: 'column',
        alignItems: orientation === 'horizontal' ? 'center' : 'flex-start',
        gap: orientation === 'vertical' ? 40 : 54,
        fontFamily: font,
      }}
    >
      {title && (
        <div
          style={{
            color: textColor,
            fontSize: isPortrait ? 40 : 42,
            fontWeight: 700,
            letterSpacing: '-0.02em',
            opacity: titleOpacity,
            transform: `translateY(${titleDy.toFixed(2)}px)`,
          }}
        >
          {title}
        </div>
      )}

      {orientation === 'horizontal' ? (
        <div style={{ width: '100%', position: 'relative' }}>
          {/* Connector track + animated fill */}
          <div
            style={{
              position: 'absolute',
              top: nodeSize / 2 - 3,
              left: `${count > 0 ? 50 / count : 0}%`,
              right: `${count > 0 ? 50 / count : 0}%`,
              height: 6,
              borderRadius: 999,
              background: trackColor,
              overflow: 'hidden',
            }}
          >
            <div
              data-testid="timeline-progress-line"
              style={{
                height: '100%',
                width: `${linePct}%`,
                borderRadius: 999,
                background: `linear-gradient(90deg, ${completedColor}, ${accentColor})`,
              }}
            />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.max(1, count)}, 1fr)`,
              gap: 16,
              position: 'relative',
            }}
          >
            {milestones.map((ms, idx) => {
              const stepNum = idx + 1;
              const isCompleted = activeStep > 0 && stepNum < activeStep;
              const isActive = activeStep > 0 && stepNum === activeStep;
              const reach = stepReach(idx);
              const popScale = 0.6 + 0.4 * easeOutBack(reach);
              const labelOpacity = clamp01(reach * 1.4);
              const labelDy = (1 - easeOutCubic(reach)) * 18;
              const checkLen = 24;
              const checkProgress = isCompleted ? clamp01((reach - 0.35) / 0.65) : 0;

              return (
                <div
                  key={ms.id}
                  data-testid={`timeline-milestone-${idx}`}
                  data-state={isCompleted ? 'completed' : isActive ? 'active' : 'upcoming'}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: 20,
                  }}
                >
                  <div
                    style={{
                      width: nodeSize,
                      height: nodeSize,
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: `scale(${popScale.toFixed(4)})`,
                      opacity: clamp01(reach * 2.5),
                    }}
                  >
                    {isActive && showPulse && (
                      <span
                        data-testid="timeline-pulse-ring"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          borderRadius: '50%',
                          border: `3px solid ${accentColor}`,
                          opacity: Number(pulseOpacity.toFixed(3)),
                          transform: `scale(${pulseScale.toFixed(3)})`,
                        }}
                      />
                    )}
                    <div
                      style={{
                        width: nodeSize,
                        height: nodeSize,
                        borderRadius: '50%',
                        background: isCompleted ? completedColor : isActive ? accentColor : upcomingFill,
                        border: `3px solid ${isCompleted ? completedColor : isActive ? accentColor : upcomingBorder}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: isCompleted || isActive ? '#ffffff' : detailColor,
                        fontSize: 18,
                        fontWeight: 700,
                        boxShadow: isActive
                          ? `0 0 24px color-mix(in srgb, ${accentColor} 55%, transparent)`
                          : isCompleted
                            ? `0 0 18px color-mix(in srgb, ${completedColor} 40%, transparent)`
                            : 'none',
                      }}
                    >
                      {isCompleted ? (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M5 12.5L9.8 17.3L19 7.5"
                            stroke="#ffffff"
                            strokeWidth="3.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeDasharray={checkLen}
                            strokeDashoffset={(checkLen * (1 - checkProgress)).toFixed(2)}
                          />
                        </svg>
                      ) : (
                        stepNum
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      maxWidth: 260,
                      opacity: labelOpacity,
                      transform: `translateY(${labelDy.toFixed(2)}px)`,
                    }}
                  >
                    <span
                      style={{
                        color: isActive ? accentColor : textColor,
                        fontSize: 24,
                        fontWeight: 700,
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {ms.label}
                    </span>
                    {ms.detail && (
                      <span
                        style={{
                          color: detailColor,
                          fontSize: 18,
                          fontWeight: 400,
                          lineHeight: 1.35,
                        }}
                      >
                        {ms.detail}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          style={{ width: '100%', position: 'relative', display: 'flex', flexDirection: 'column', gap: 38 }}
        >
          {/* Vertical connector track + animated fill */}
          <div
            style={{
              position: 'absolute',
              left: nodeSize / 2 - 3,
              top: nodeSize / 2,
              bottom: nodeSize / 2,
              width: 6,
              borderRadius: 999,
              background: trackColor,
              overflow: 'hidden',
            }}
          >
            <div
              data-testid="timeline-progress-line"
              style={{
                width: '100%',
                height: `${linePct}%`,
                borderRadius: 999,
                background: `linear-gradient(180deg, ${completedColor}, ${accentColor})`,
              }}
            />
          </div>

          {milestones.map((ms, idx) => {
            const stepNum = idx + 1;
            const isCompleted = activeStep > 0 && stepNum < activeStep;
            const isActive = activeStep > 0 && stepNum === activeStep;
            const reach = stepReach(idx);
            const popScale = 0.6 + 0.4 * easeOutBack(reach);
            const labelOpacity = clamp01(reach * 1.4);
            const labelDx = (1 - easeOutCubic(reach)) * 22;
            const checkLen = 24;
            const checkProgress = isCompleted ? clamp01((reach - 0.35) / 0.65) : 0;

            return (
              <div
                key={ms.id}
                data-testid={`timeline-milestone-${idx}`}
                data-state={isCompleted ? 'completed' : isActive ? 'active' : 'upcoming'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 28,
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    width: nodeSize,
                    height: nodeSize,
                    flexShrink: 0,
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: `scale(${popScale.toFixed(4)})`,
                    opacity: clamp01(reach * 2.5),
                  }}
                >
                  {isActive && showPulse && (
                    <span
                      data-testid="timeline-pulse-ring"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: '50%',
                        border: `3px solid ${accentColor}`,
                        opacity: Number(pulseOpacity.toFixed(3)),
                        transform: `scale(${pulseScale.toFixed(3)})`,
                      }}
                    />
                  )}
                  <div
                    style={{
                      width: nodeSize,
                      height: nodeSize,
                      borderRadius: '50%',
                      background: isCompleted ? completedColor : isActive ? accentColor : upcomingFill,
                      border: `3px solid ${isCompleted ? completedColor : isActive ? accentColor : upcomingBorder}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: isCompleted || isActive ? '#ffffff' : detailColor,
                      fontSize: 19,
                      fontWeight: 700,
                      boxShadow: isActive
                        ? `0 0 24px color-mix(in srgb, ${accentColor} 55%, transparent)`
                        : isCompleted
                          ? `0 0 18px color-mix(in srgb, ${completedColor} 40%, transparent)`
                          : 'none',
                    }}
                  >
                    {isCompleted ? (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M5 12.5L9.8 17.3L19 7.5"
                          stroke="#ffffff"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={checkLen}
                          strokeDashoffset={(checkLen * (1 - checkProgress)).toFixed(2)}
                        />
                      </svg>
                    ) : (
                      stepNum
                    )}
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    opacity: labelOpacity,
                    transform: `translateX(${labelDx.toFixed(2)}px)`,
                  }}
                >
                  <span
                    style={{
                      color: isActive ? accentColor : textColor,
                      fontSize: 28,
                      fontWeight: 700,
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {ms.label}
                  </span>
                  {ms.detail && (
                    <span
                      style={{
                        color: detailColor,
                        fontSize: 21,
                        fontWeight: 400,
                        lineHeight: 1.35,
                      }}
                    >
                      {ms.detail}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
