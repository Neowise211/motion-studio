import { interpolate } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fontWeightFor = (family: string, weight: number) =>
  family === 'Lato' ? (weight >= 600 ? 700 : 400) : weight;

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0f172a';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

const EASE_OUT = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 4;
const EASE_IN = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * c;
};

export type LowerThirdStyle = 'glassPill' | 'editorialBar' | 'minimalTag';

export function LowerThirdPro({ width, height, frame, duration, props }: MotionComponentProps) {
  const safeW = Math.max(1, n(width, 1920));
  const safeH = Math.max(1, n(height, 1080));
  const safeDuration = Math.max(1, n(duration, 120));
  const safeFrame = n(frame, 0);
  const isPortrait = safeH > safeW;
  const scale = isPortrait ? safeW / 1080 : Math.min(safeW / 1920, safeH / 1080);

  const rawStyle = s(props.style, 'glassPill');
  const style: LowerThirdStyle =
    rawStyle === 'editorialBar' || rawStyle === 'minimalTag' ? rawStyle : 'glassPill';
  const name = s(props.name, 'Jordan Lee');
  const role = s(props.role, 'Lead Product Designer');
  const badge = s(props.badge, '').trim();
  const rawAlign = s(props.align, 'left');
  const align: 'left' | 'center' | 'right' =
    rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
  const offsetX = n(props.offsetX, 0) * scale;
  const offsetY = n(props.offsetY, 0) * scale;
  const accentColor = s(props.accentColor, '#38bdf8');
  const backgroundColor = s(props.backgroundColor, '#0f172a');
  const textColor = s(props.textColor, '#f8fafc');
  const roleColor = s(props.roleColor, '#cbd5e1');
  const nameSize = n(props.nameSize, 42) * scale * (isPortrait ? 0.96 : 1);
  const roleSize = n(props.roleSize, 20) * scale * (isPortrait ? 1.02 : 1);
  const fontFamily = s(props.fontFamily, 'Inter');
  const enterStart = n(props.enterStart, 0);
  const enterFrames = Math.max(6, n(props.enterFrames, 20));
  const exitFrames = Math.max(0, Math.min(n(props.exitFrames, 16), safeDuration - 1));

  const nameStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 700));
  const roleStack = useBundledFont(fontFamily, fontWeightFor(fontFamily, 500));

  const seg = (delayRatio: number, spanRatio: number) => {
    const start = enterStart + enterFrames * delayRatio;
    const end = start + Math.max(1, enterFrames * spanRatio);
    return interpolate(safeFrame, [start, end], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: EASE_OUT,
    });
  };

  // Entrance choreography: vertical accent bar -> surface -> name -> role
  const barIn = seg(0, 0.48);
  const surfaceIn = seg(0.1, 0.62);
  const nameIn = seg(0.2, 0.68);
  const roleIn = seg(0.36, 0.64);

  // Clean exit tuck-out during the final exitFrames
  const exitStart = safeDuration - exitFrames;
  const exitT =
    exitFrames > 0
      ? interpolate(safeFrame, [exitStart, Math.max(safeDuration - 1, exitStart + 1)], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: EASE_IN,
        })
      : 0;

  const textExit = interpolate(exitT, [0, 0.72], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const surfaceExit = interpolate(exitT, [0.18, 0.92], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const barExit = interpolate(exitT, [0.35, 1], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const barScale = clamp(barIn * (1 - barExit), 0, 1);
  const surfaceOpacity = clamp(surfaceIn * (1 - surfaceExit), 0, 1);
  const nameVisibility = clamp(nameIn * (1 - textExit), 0, 1);
  const roleVisibility = clamp(roleIn * (1 - textExit), 0, 1);

  const dir = align === 'right' ? 1 : -1;
  const nameShiftX = ((1 - nameIn) * 34 + textExit * 28) * dir * scale;
  const roleShiftX = ((1 - roleIn) * 26 + textExit * 24) * dir * scale;
  const maskClip = (vis: number) =>
    align === 'right'
      ? `inset(0% 0% 0% ${((1 - vis) * 100).toFixed(2)}%)`
      : `inset(0% ${((1 - vis) * 100).toFixed(2)}% 0% 0%)`;

  const padX = isPortrait ? safeW * 0.065 : safeW * 0.055;
  const bottomPos = isPortrait ? safeH * 0.14 : safeH * 0.095;

  const horizontalPos =
    align === 'left'
      ? { left: padX, justifyContent: 'flex-start' as const }
      : align === 'right'
        ? { right: padX, justifyContent: 'flex-end' as const }
        : { left: padX, right: padX, justifyContent: 'center' as const };

  const barWidth =
    style === 'editorialBar'
      ? Math.max(5, 8 * scale)
      : style === 'glassPill'
        ? Math.max(4, 6 * scale)
        : Math.max(3, 5 * scale);

  const containerStyle =
    style === 'glassPill'
      ? {
          background: `linear-gradient(135deg, ${hexAlpha(backgroundColor, 0.78)} 0%, ${hexAlpha(backgroundColor, 0.62)} 100%)`,
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          border: `1px solid ${hexAlpha(textColor, 0.16)}`,
          borderRadius: 999,
          padding: `${16 * scale}px ${34 * scale}px ${16 * scale}px ${22 * scale}px`,
          boxShadow: `0 ${18 * scale}px ${48 * scale}px rgba(0, 0, 0, 0.36), inset 0 1px 0 ${hexAlpha(textColor, 0.12)}`,
        }
      : style === 'editorialBar'
        ? {
            background: hexAlpha(backgroundColor, 0.94),
            borderRadius: 6 * scale,
            borderTop: `1px solid ${hexAlpha(textColor, 0.1)}`,
            borderRight: `1px solid ${hexAlpha(textColor, 0.1)}`,
            borderBottom: `2px solid ${hexAlpha(accentColor, 0.55)}`,
            padding: `${18 * scale}px ${34 * scale}px`,
            boxShadow: `0 ${20 * scale}px ${46 * scale}px rgba(0, 0, 0, 0.42)`,
          }
        : {
            background: 'transparent',
            padding: `${4 * scale}px ${8 * scale}`,
          };

  const accentBarNode = (
    <div
      data-testid="lower-third-bar"
      style={{
        width: barWidth,
        alignSelf: 'stretch',
        minHeight: (nameSize + roleSize) * 0.95,
        borderRadius: style === 'editorialBar' ? 2 * scale : 999,
        background:
          style === 'minimalTag'
            ? accentColor
            : `linear-gradient(180deg, ${accentColor} 0%, ${hexAlpha(accentColor, 0.68)} 100%)`,
        boxShadow: style === 'glassPill' ? `0 0 ${16 * scale}px ${hexAlpha(accentColor, 0.55)}` : undefined,
        transform: `scaleY(${barScale})`,
        transformOrigin: exitT > 0.35 ? 'top' : 'bottom',
        flexShrink: 0,
      }}
    />
  );

  const textBlock = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'right' ? 'flex-end' : 'flex-start',
        gap: 6 * scale,
        minWidth: 0,
        maxWidth: isPortrait ? safeW * 0.72 : safeW * 0.6,
      }}
    >
      {/* Name slide-in with mask */}
      <div
        data-testid="lower-third-name-mask"
        style={{
          overflow: 'hidden',
          clipPath: maskClip(nameVisibility),
          background:
            style === 'minimalTag'
              ? `linear-gradient(90deg, ${hexAlpha(backgroundColor, 0.88)}, ${hexAlpha(backgroundColor, 0.66)})`
              : undefined,
          borderRadius: style === 'minimalTag' ? 6 * scale : undefined,
          padding: style === 'minimalTag' ? `${6 * scale}px ${16 * scale}px` : undefined,
        }}
      >
        <div
          style={{
            fontFamily: nameStack,
            fontWeight: fontWeightFor(fontFamily, 700),
            fontSize: nameSize,
            lineHeight: 1.08,
            letterSpacing: '-0.025em',
            color: textColor,
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            overflow: 'hidden',
            transform: `translateX(${nameShiftX}px)`,
            opacity: nameVisibility,
          }}
        >
          {name}
        </div>
      </div>

      {/* Role + optional badge */}
      {(role || badge) && (
        <div
          data-testid="lower-third-role-mask"
          style={{
            overflow: 'hidden',
            clipPath: maskClip(roleVisibility),
            display: 'flex',
            alignItems: 'center',
            gap: 10 * scale,
            flexDirection: align === 'right' ? 'row-reverse' : 'row',
            paddingInline: style === 'minimalTag' ? 6 * scale : undefined,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10 * scale,
              flexDirection: align === 'right' ? 'row-reverse' : 'row',
              transform: `translateX(${roleShiftX}px)`,
              opacity: roleVisibility,
            }}
          >
            {badge && (
              <span
                style={{
                  fontFamily: nameStack,
                  fontWeight: fontWeightFor(fontFamily, 700),
                  fontSize: Math.max(10, roleSize * 0.68),
                  lineHeight: 1,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: backgroundColor,
                  backgroundColor: accentColor,
                  padding: `${4 * scale}px ${9 * scale}px`,
                  borderRadius: style === 'editorialBar' ? 3 * scale : 999,
                  whiteSpace: 'nowrap',
                }}
              >
                {badge}
              </span>
            )}
            {role && (
              <span
                style={{
                  fontFamily: roleStack,
                  fontWeight: fontWeightFor(fontFamily, 500),
                  fontSize: roleSize,
                  lineHeight: 1.2,
                  letterSpacing: style === 'minimalTag' ? '0.09em' : '0.015em',
                  textTransform: style === 'minimalTag' ? 'uppercase' : 'none',
                  color: roleColor,
                  whiteSpace: 'nowrap',
                  textShadow: style === 'minimalTag' ? `0 2px ${12 * scale}px rgba(0,0,0,0.65)` : undefined,
                }}
              >
                {role}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      data-template="lowerThirdPro"
      data-style={style}
      data-exit-progress={exitT.toFixed(4)}
      style={{
        position: 'absolute',
        bottom: bottomPos,
        ...horizontalPos,
        display: 'flex',
        pointerEvents: 'none',
        transform: `translate(${offsetX}px, ${offsetY + exitT * 10 * scale}px)`,
      }}
    >
      <div
        data-testid="lower-third-surface"
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          flexDirection: align === 'right' ? 'row-reverse' : 'row',
          gap: style === 'editorialBar' ? 22 * scale : 18 * scale,
          opacity: style === 'minimalTag' ? 1 : surfaceOpacity,
          transform:
            style === 'minimalTag'
              ? undefined
              : `translateY(${((1 - surfaceIn) * 14 + surfaceExit * 8) * scale}px)`,
          ...containerStyle,
        }}
      >
        {accentBarNode}
        {textBlock}
      </div>
    </div>
  );
}
