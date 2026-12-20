import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);

const DIGITS = [
  { id: 'd0', label: '0' },
  { id: 'd1', label: '1' },
  { id: 'd2', label: '2' },
  { id: 'd3', label: '3' },
  { id: 'd4', label: '4' },
  { id: 'd5', label: '5' },
  { id: 'd6', label: '6' },
  { id: 'd7', label: '7' },
  { id: 'd8', label: '8' },
  { id: 'd9', label: '9' },
  { id: 'd10', label: '0' },
] as const;
const ROW_EM = 1.12;

function hexToRgba(hex: string, alpha: number): string {
  const safe = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const num = Number.parseInt(safe.slice(1, 7), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

/** Deterministic damped spring settle with exact 0 and 1 endpoints. */
function springSettle(t: number): number {
  const u = clamp(t, 0, 1);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 1 - Math.exp(-6.2 * u) * Math.cos(u * Math.PI * 2.2);
}

/** Smooth deceleration curve for rolling digits. */
function easeOutQuart(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - (1 - u) ** 4;
}

export function formatMetricValue(value: number, decimals: number, useGrouping: boolean): string {
  const d = Math.round(clamp(decimals, 0, 4));
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(d);
  const [intPart = '0', fracPart] = fixed.split('.');
  const grouped = useGrouping ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : intPart;
  const sign = safe < 0 && Number(fixed) !== 0 ? '-' : '';
  return fracPart !== undefined ? `${sign}${grouped}.${fracPart}` : `${sign}${grouped}`;
}

export function MetricTicker({ width: frameWidth, height: frameHeight, frame, props }: MotionComponentProps) {
  const stack = useBundledFont(s(props.fontFamily, 'Inter'), 700);
  const labelStack = useBundledFont(s(props.fontFamily, 'Inter'), 500);

  const fromValue = n(props.fromValue, 0);
  const toValue = n(props.toValue, 12480);
  const decimals = Math.round(clamp(n(props.decimals, 0), 0, 4));
  const useGrouping = props.useGrouping !== false;
  const prefix = s(props.prefix, '$');
  const suffix = s(props.suffix, '');
  const label = s(props.label, 'Monthly recurring revenue');
  const deltaBadge = s(props.deltaBadge, '+240% YoY');

  const cardBg = s(props.cardBg, '#0f172a');
  const textColor = s(props.textColor, '#f8fafc');
  const labelColor = s(props.labelColor, '#94a3b8');
  const accentColor = s(props.accentColor, '#38bdf8');
  const badgeColor = s(props.badgeColor, '#10b981');
  const borderColor = s(props.borderColor, '#1e293b');

  const fontSize = clamp(n(props.fontSize, 92), 24, 180);
  const x = n(props.x, 0);
  const y = n(props.y, 0);
  const scale = clamp(n(props.scale, 1), 0.25, 4);
  const startFrame = Math.max(0, n(props.startFrame, 6));
  const rollFrames = Math.max(1, n(props.rollFrames, 48));
  const showCard = props.showCard !== false;
  const shadow = clamp(n(props.shadow, 0.65), 0, 1);
  const glow = clamp(n(props.glow, 0.5), 0, 1);

  const rawRoll = windowProgress(frame, startFrame, rollFrames);
  const rollT = easeOutQuart(rawRoll);
  const currentValue =
    rawRoll <= 0 ? fromValue : rawRoll >= 1 ? toValue : fromValue + (toValue - fromValue) * rollT;

  const scaleFactor = 10 ** decimals;
  const scaledAbs =
    rawRoll <= 0 || rawRoll >= 1
      ? Math.round(Math.abs(currentValue) * scaleFactor)
      : Math.abs(currentValue) * scaleFactor;
  const maxScaledAbs = Math.max(
    Math.round(Math.abs(fromValue) * scaleFactor),
    Math.round(Math.abs(toValue) * scaleFactor),
  );
  const maxIntDigits = Math.max(1, Math.floor(maxScaledAbs / scaleFactor).toString().length);
  const isNegative = currentValue < 0 && Math.round(scaledAbs) !== 0;

  const enterT = springSettle(windowProgress(frame, Math.max(0, startFrame - 6), 20));
  const cardScale = scale * (0.9 + 0.1 * enterT);
  const cardRiseY = (1 - enterT) * 28;
  const cardOpacity = clamp(0.4 + windowProgress(frame, 0, 10) * 0.6, 0, 1);

  const badgeStart = startFrame + Math.round(rollFrames * 0.45);
  const badgeRaw = windowProgress(frame, badgeStart, 18);
  const badgeSpring = springSettle(badgeRaw);
  const badgeOpacity = clamp(badgeRaw * 1.4, 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(frame * 0.12);

  type Slot =
    | { kind: 'sep'; key: string; char: string }
    | { kind: 'digit'; key: string; offset: number; dimmed: boolean };

  const slots: Slot[] = [];
  for (let i = maxIntDigits - 1; i >= -decimals; i--) {
    if (i === -1 && decimals > 0) {
      slots.push({ kind: 'sep', key: 'dec', char: '.' });
    } else if (useGrouping && i >= 0 && i < maxIntDigits - 1 && (i + 1) % 3 === 0) {
      slots.push({ kind: 'sep', key: `grp_${i}`, char: ',' });
    }
    const k = i + decimals;
    const unit = 10 ** k;
    const unitVal = scaledAbs / unit;
    const whole = Math.floor(unitVal + 1e-9);
    const sub = clamp(unitVal - whole, 0, 1);
    const digit = whole % 10;
    const drumOffset = k === 0 ? digit + sub : digit + (sub > 0.88 ? easeOutCubic((sub - 0.88) / 0.12) : 0);
    const dimmed = i > 0 && Math.floor((scaledAbs + 1e-6) / unit) === 0;
    slots.push({ kind: 'digit', key: `d_${i}`, offset: r2(drumOffset), dimmed });
  }

  const formattedCurrent = formatMetricValue(currentValue, decimals, useGrouping);
  const fullLabel = `${prefix}${formattedCurrent}${suffix}`;
  const cardPadX = Math.round(fontSize * 0.62);
  const cardPadY = Math.round(fontSize * 0.46);
  const cardRadius = Math.round(fontSize * 0.34);

  return (
    <div
      data-testid="metric-ticker"
      data-value={fullLabel}
      data-progress={r2(rawRoll)}
      role="img"
      aria-label={label ? `${label}: ${fullLabel}` : fullLabel}
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + x),
        top: r2(frameHeight / 2 + y),
        translate: '-50% -50%',
        transform: `translateY(${r2(cardRiseY)}px) scale(${r2(cardScale)})`,
        transformOrigin: 'center',
        opacity: r2(cardOpacity),
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: Math.round(fontSize * 0.18),
        padding: showCard ? `${cardPadY}px ${cardPadX}px` : 0,
        borderRadius: showCard ? cardRadius : 0,
        background: showCard
          ? `linear-gradient(160deg, ${hexToRgba(accentColor, 0.08 * glow)} 0%, ${cardBg} 42%)`
          : 'transparent',
        border: showCard ? `1.5px solid ${borderColor}` : 'none',
        boxShadow: showCard
          ? [
              `0 ${r2(18 + shadow * 30)}px ${r2(40 + shadow * 55)}px rgba(2, 6, 23, ${r2(shadow * 0.55)})`,
              `0 0 ${r2(48 * glow)}px ${hexToRgba(accentColor, 0.18 * glow)}`,
              `inset 0 1px 0 ${hexToRgba('#ffffff', 0.09)}`,
            ].join(', ')
          : undefined,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
      }}
    >
      {showCard && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: '12%',
            right: '12%',
            height: 2,
            background: `linear-gradient(90deg, transparent, ${hexToRgba(accentColor, 0.65 + 0.35 * glow)}, transparent)`,
            opacity: r2(0.55 + 0.45 * pulse * glow),
          }}
        />
      )}

      {(label || deltaBadge) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            gap: Math.round(fontSize * 0.32),
          }}
        >
          {label ? (
            <span
              style={{
                fontFamily: labelStack,
                fontSize: Math.max(14, Math.round(fontSize * 0.24)),
                fontWeight: 500,
                letterSpacing: '0.02em',
                color: labelColor,
                lineHeight: 1.2,
              }}
            >
              {label}
            </span>
          ) : (
            <span />
          )}

          {deltaBadge && (
            <span
              data-testid="metric-delta-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: `${Math.max(4, Math.round(fontSize * 0.075))}px ${Math.max(10, Math.round(fontSize * 0.16))}px`,
                borderRadius: 999,
                fontFamily: stack,
                fontSize: Math.max(12, Math.round(fontSize * 0.19)),
                fontWeight: 700,
                letterSpacing: '0.01em',
                color: badgeColor,
                background: hexToRgba(badgeColor, 0.14 + 0.06 * pulse * glow),
                border: `1px solid ${hexToRgba(badgeColor, 0.45)}`,
                boxShadow: `0 0 ${r2((14 + 10 * pulse) * glow)}px ${hexToRgba(badgeColor, 0.35 * glow)}`,
                transform: `scale(${r2(0.75 + 0.25 * badgeSpring)})`,
                opacity: r2(badgeOpacity),
                transformOrigin: 'right center',
                lineHeight: 1.2,
              }}
            >
              {deltaBadge}
            </span>
          )}
        </div>
      )}

      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          fontFamily: stack,
          fontSize,
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          color: textColor,
          lineHeight: `${ROW_EM}em`,
          letterSpacing: '-0.02em',
        }}
      >
        {isNegative && <span style={{ display: 'inline-block', marginRight: '0.04em' }}>-</span>}
        {prefix && (
          <span
            style={{
              display: 'inline-block',
              marginRight: '0.04em',
              color: accentColor,
            }}
          >
            {prefix}
          </span>
        )}

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: `${ROW_EM}em`,
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, #000000 14%, #000000 86%, transparent 100%)',
            maskImage:
              'linear-gradient(to bottom, transparent 0%, #000000 14%, #000000 86%, transparent 100%)',
          }}
        >
          {slots.map((slot) => {
            if (slot.kind === 'sep') {
              return (
                <span
                  key={slot.key}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: `${ROW_EM}em`,
                    width: slot.char === '.' ? '0.32em' : '0.3em',
                    color: hexToRgba(textColor, 0.72),
                  }}
                >
                  {slot.char}
                </span>
              );
            }
            return (
              <span
                key={slot.key}
                data-drum-slot={slot.key}
                style={{
                  position: 'relative',
                  display: 'inline-block',
                  width: '0.62em',
                  height: `${ROW_EM}em`,
                  overflow: 'hidden',
                  textAlign: 'center',
                  opacity: slot.dimmed ? 0.28 : 1,
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    transform: `translateY(${r2(-slot.offset * ROW_EM)}em)`,
                    willChange: 'transform',
                  }}
                >
                  {DIGITS.map((digit) => (
                    <span
                      key={`${slot.key}_${digit.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        height: `${ROW_EM}em`,
                        lineHeight: `${ROW_EM}em`,
                      }}
                    >
                      {digit.label}
                    </span>
                  ))}
                </span>
              </span>
            );
          })}
        </div>

        {suffix && (
          <span
            style={{
              display: 'inline-block',
              marginLeft: '0.08em',
              fontSize: '0.62em',
              color: accentColor,
              alignSelf: 'flex-end',
              paddingBottom: '0.2em',
            }}
          >
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}
