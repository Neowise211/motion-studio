/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic preview rows and chart bars */
import { useId } from 'react';
import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, mix, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6366f1';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

type ShellMetrics = { outerW: number; outerH: number; screenRadius: number };

function shellMetrics(device: string): ShellMetrics {
  switch (device) {
    case 'phone':
      return { outerW: 360, outerH: 730, screenRadius: 42 };
    case 'tablet':
      return { outerW: 840, outerH: 600, screenRadius: 24 };
    case 'browser':
      return { outerW: 1080, outerH: 670, screenRadius: 16 };
    default:
      return { outerW: 1120, outerH: 675, screenRadius: 16 };
  }
}

export function DeviceMockup({
  frame,
  fps,
  width: frameWidth,
  height: frameHeight,
  props,
  assetUrls,
}: MotionComponentProps) {
  const uid = `dm${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const family = FONTS.includes(str(props.fontFamily, '')) ? str(props.fontFamily, 'Inter') : 'Inter';
  const displayFont = useBundledFont(family, 700);
  const bodyFont = useBundledFont(family, 500);

  const device = str(props.device, 'laptop');
  const screenTitle = str(props.screenTitle, 'Project Overview');
  const screenSubtitle = str(props.screenSubtitle, 'Live metrics and team activity synced in real time.');
  const accent = str(props.screenAccent, '#6366f1');
  const isLight = str(props.theme, 'dark') === 'light';
  const entrance = str(props.entrance, 'tiltIn');
  const enterFrames = Math.max(1, num(props.enterFrames, 26));
  const floatAmount = clamp(num(props.floatAmount, 0.45), 0, 1);
  const glare = clamp(num(props.glare, 0.55), 0, 1);
  const shadow = clamp(num(props.shadow, 0.7), 0, 1);
  const userScale = clamp(num(props.scale, 1), 0.4, 2);
  const imageId = str(props.imageAssetId, '');
  const imageUrl = imageId ? assetUrls?.[imageId] : undefined;

  const { outerW, outerH, screenRadius } = shellMetrics(device);
  const safeFps = Math.max(1, fps);
  const seconds = frame / safeFps;
  const enterT = entrance === 'none' ? 1 : easeOutCubic(windowProgress(frame, 0, enterFrames));
  const floatY =
    entrance === 'none' ? 0 : r2(Math.sin(seconds * 1.9) * (entrance === 'float' ? 16 : 9) * floatAmount);
  const floatRot = entrance === 'float' ? r2(Math.cos(seconds * 1.2) * 1.4 * floatAmount) : 0;

  const tx = 0;
  let ty = floatY;
  let rx = 0;
  let ry = 0;
  let scaleAnim = 1;
  let opacity = 1;

  if (entrance === 'rise') {
    ty += (1 - enterT) * 78;
    scaleAnim = 0.96 + 0.04 * enterT;
    opacity = clamp(enterT * 1.25, 0, 1);
  } else if (entrance === 'tiltIn') {
    ty += (1 - enterT) * 44;
    rx = (1 - enterT) * 20;
    ry = (1 - enterT) * -18;
    scaleAnim = 0.88 + 0.12 * enterT;
    opacity = clamp(enterT * 1.35, 0, 1);
  } else if (entrance === 'float') {
    ty += (1 - enterT) * 36;
    scaleAnim = 0.95 + 0.05 * enterT;
    opacity = clamp(enterT * 1.3, 0, 1);
  }

  const fitScale = Math.min(userScale, (frameWidth * 0.88) / outerW, (frameHeight * 0.84) / outerH);
  const glarePos = r2((((seconds * 0.32 + 0.25) % 1.7) - 0.35) * 100);

  // Palette for built-in generic app/dashboard preview.
  const screenBg = isLight ? '#f8fafc' : '#0b1120';
  const cardBg = isLight ? '#ffffff' : '#111827';
  const ink = isLight ? '#0f172a' : '#f8fafc';
  const muted = hexToRgba(ink, isLight ? 0.58 : 0.62);
  const hairline = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.09)';
  const accentSoft = hexToRgba(accent, isLight ? 0.12 : 0.2);
  const accentLight = mix(accent, '#ffffff', isLight ? 0.1 : 0.35);

  const isCompactScreen = device === 'phone';
  const sparkPoints = [0.22, 0.38, 0.34, 0.58, 0.52, 0.78, 0.72, 0.94];
  const progress = easeOutCubic(windowProgress(frame, 4, Math.max(18, enterFrames + 14)));

  const builtInScreen = (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: screenBg,
        color: ink,
        padding: isCompactScreen ? '42px 18px 24px' : '22px 26px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: isCompactScreen ? 14 : 18,
        fontFamily: bodyFont,
        overflow: 'hidden',
      }}
    >
      {/* Generic app header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: isCompactScreen ? 28 : 34,
              height: isCompactScreen ? 28 : 34,
              borderRadius: 10,
              background: `linear-gradient(135deg, ${accent}, ${mix(accent, '#22d3ee', 0.5)})`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="5" height="5" rx="1.5" fill="#ffffff" />
              <rect x="9" y="2" width="5" height="5" rx="1.5" fill="#ffffff" opacity="0.65" />
              <rect x="2" y="9" width="12" height="5" rx="1.5" fill="#ffffff" opacity="0.85" />
            </svg>
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 700,
                fontSize: isCompactScreen ? 16 : 20,
                lineHeight: 1.15,
                color: ink,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {screenTitle}
            </div>
            {!isCompactScreen ? (
              <div style={{ fontSize: 12, color: muted, marginTop: 2 }}>{screenSubtitle}</div>
            ) : null}
          </div>
        </div>
        <div
          style={{
            padding: '5px 12px',
            borderRadius: 999,
            background: accentSoft,
            color: accentLight,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.06em',
            flexShrink: 0,
          }}
        >
          LIVE
        </div>
      </div>

      {/* KPI cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isCompactScreen ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))',
          gap: isCompactScreen ? 10 : 14,
        }}
      >
        {[
          { label: 'Active Users', value: `${Math.round(142 * progress) / 10}K`, delta: '+28%' },
          { label: 'Render Speed', value: `${Math.round(994 * progress) / 10}%`, delta: 'FAST' },
          { label: 'Exports Today', value: `${Math.round(318 * progress)}`, delta: '+14%' },
        ]
          .slice(0, isCompactScreen ? 2 : 3)
          .map((kpi, i) => (
            <div
              key={i}
              style={{
                background: cardBg,
                borderRadius: 14,
                padding: isCompactScreen ? '12px' : '14px 16px',
                border: `1px solid ${hairline}`,
              }}
            >
              <div style={{ fontSize: 11, color: muted, fontWeight: 500 }}>{kpi.label}</div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  marginTop: 6,
                }}
              >
                <span
                  style={{
                    fontFamily: displayFont,
                    fontWeight: 700,
                    fontSize: isCompactScreen ? 19 : 24,
                    color: ink,
                  }}
                >
                  {kpi.value}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: accent }}>{kpi.delta}</span>
              </div>
            </div>
          ))}
      </div>

      {/* Animated sparkline panel */}
      <div
        style={{
          flex: isCompactScreen ? '0 0 180px' : 1,
          minHeight: 110,
          background: cardBg,
          borderRadius: 16,
          padding: isCompactScreen ? '14px' : '16px 20px',
          border: `1px solid ${hairline}`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: displayFont, fontSize: 14, fontWeight: 700, color: ink }}>
            Output Velocity
          </span>
          <span style={{ fontSize: 12, color: muted }}>Last 30 days</span>
        </div>
        <svg
          viewBox="0 0 400 110"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ flex: 1, marginTop: 8 }}
        >
          <defs>
            <linearGradient id={`${uid}area`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.34} />
              <stop offset="100%" stopColor={accent} stopOpacity={0} />
            </linearGradient>
            <clipPath id={`${uid}clip`}>
              <rect x="0" y="0" width={r2(400 * progress)} height="110" />
            </clipPath>
          </defs>
          {[22, 55, 88].map((gy) => (
            <line
              key={gy}
              x1="0"
              y1={gy}
              x2="400"
              y2={gy}
              stroke={hairline}
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          ))}
          <g clipPath={`url(#${uid}clip)`}>
            <path
              d={`${sparkPoints
                .map(
                  (v, i) =>
                    `${i === 0 ? 'M' : 'L'} ${r2((400 * i) / (sparkPoints.length - 1))} ${r2(102 - v * 86)}`,
                )
                .join(' ')} L 400 110 L 0 110 Z`}
              fill={`url(#${uid}area)`}
            />
            <path
              d={sparkPoints
                .map(
                  (v, i) =>
                    `${i === 0 ? 'M' : 'L'} ${r2((400 * i) / (sparkPoints.length - 1))} ${r2(102 - v * 86)}`,
                )
                .join(' ')}
              fill="none"
              stroke={accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      </div>

      {/* Activity rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
        {(isCompactScreen ? [0, 1, 2, 3] : [0, 1]).map((row) => (
          <div
            key={row}
            style={{
              background: cardBg,
              borderRadius: 12,
              padding: '10px 14px',
              border: `1px solid ${hairline}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: row % 2 === 0 ? accent : '#22d3ee',
                }}
              />
              <div
                style={{
                  height: 9,
                  width: `${58 + (row % 3) * 14}%`,
                  borderRadius: 999,
                  background: hexToRgba(ink, isLight ? 0.14 : 0.18),
                }}
              />
            </div>
            <div
              style={{
                height: 8,
                width: 44,
                borderRadius: 999,
                background: accentSoft,
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );

  const screenContent = (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: screenBg,
      }}
    >
      {imageUrl ? (
        <Img src={imageUrl} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        builtInScreen
      )}
      {glare > 0 ? (
        <div
          data-device-glare=""
          style={{
            position: 'absolute',
            inset: '-20%',
            background: `linear-gradient(115deg, rgba(255,255,255,0) ${r2(glarePos - 14)}%, rgba(255,255,255,${r2(glare * 0.2)}) ${glarePos}%, rgba(255,255,255,0) ${r2(glarePos + 14)}%)`,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </div>
  );

  const metallicShell = 'linear-gradient(145deg, #475569 0%, #1e293b 38%, #0f172a 72%, #334155 100%)';
  const dropShadow = `0 ${r2(24 + shadow * 38)}px ${r2(46 + shadow * 56)}px rgba(2, 6, 23, ${r2(shadow * 0.56)}), 0 4px 14px rgba(2, 6, 23, ${r2(shadow * 0.28)})`;

  const renderFrame = () => {
    if (device === 'phone') {
      return (
        <div
          style={{
            position: 'relative',
            width: outerW,
            height: outerH,
            borderRadius: 56,
            padding: 13,
            boxSizing: 'border-box',
            background: metallicShell,
            boxShadow: `${dropShadow}, inset 0 1px 1px rgba(255,255,255,0.34)`,
          }}
        >
          {/* Generic side button accents */}
          <div
            style={{
              position: 'absolute',
              left: -3,
              top: 148,
              width: 3,
              height: 34,
              borderRadius: 3,
              background: '#475569',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: -3,
              top: 204,
              width: 3,
              height: 58,
              borderRadius: 3,
              background: '#475569',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: -3,
              top: 192,
              width: 3,
              height: 74,
              borderRadius: 3,
              background: '#475569',
            }}
          />
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: screenRadius,
              overflow: 'hidden',
              background: screenBg,
              border: '2px solid #020617',
            }}
          >
            {screenContent}
            {/* Minimal generic top sensor cutout */}
            <div
              style={{
                position: 'absolute',
                top: 12,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 96,
                height: 24,
                borderRadius: 999,
                background: '#020617',
              }}
            />
            {/* Bottom navigation indicator bar */}
            <div
              style={{
                position: 'absolute',
                bottom: 9,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 118,
                height: 4,
                borderRadius: 999,
                background: isLight ? 'rgba(15,23,42,0.32)' : 'rgba(255,255,255,0.42)',
              }}
            />
          </div>
        </div>
      );
    }

    if (device === 'tablet') {
      return (
        <div
          style={{
            position: 'relative',
            width: outerW,
            height: outerH,
            borderRadius: 38,
            padding: 18,
            boxSizing: 'border-box',
            background: metallicShell,
            boxShadow: `${dropShadow}, inset 0 1px 1px rgba(255,255,255,0.32)`,
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: screenRadius,
              overflow: 'hidden',
              border: '2px solid #020617',
            }}
          >
            {screenContent}
          </div>
          <div
            style={{
              position: 'absolute',
              top: 8,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#0f172a',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          />
        </div>
      );
    }

    if (device === 'browser') {
      const barBg = isLight ? '#e2e8f0' : '#1e293b';
      const urlBg = isLight ? '#ffffff' : '#0f172a';
      return (
        <div
          style={{
            width: outerW,
            height: outerH,
            borderRadius: screenRadius,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            border: `1.5px solid ${isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.18)'}`,
            boxShadow: dropShadow,
            background: screenBg,
          }}
        >
          <div
            style={{
              height: 46,
              flexShrink: 0,
              background: barBg,
              display: 'flex',
              alignItems: 'center',
              padding: '0 18px',
              gap: 16,
              borderBottom: `1px solid ${hairline}`,
            }}
          >
            <div style={{ display: 'flex', gap: 8 }}>
              {['#f87171', '#fbbf24', '#34d399'].map((dot) => (
                <span key={dot} style={{ width: 12, height: 12, borderRadius: '50%', background: dot }} />
              ))}
            </div>
            <div
              style={{
                flex: 1,
                maxWidth: 460,
                margin: '0 auto',
                height: 26,
                borderRadius: 999,
                background: urlBg,
                border: `1px solid ${hairline}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: bodyFont,
                fontSize: 12,
                color: muted,
              }}
            >
              workspace.app/overview
            </div>
            <div style={{ width: 52 }} />
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>{screenContent}</div>
        </div>
      );
    }

    // Default generic laptop shell.
    const lidW = Math.round(outerW * 0.86);
    const lidH = Math.round(outerH * 0.93);
    return (
      <div
        style={{
          width: outerW,
          height: outerH,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Display lid */}
        <div
          style={{
            position: 'relative',
            width: lidW,
            height: lidH,
            borderRadius: '24px 24px 6px 6px',
            padding: '18px 16px 14px',
            boxSizing: 'border-box',
            background: metallicShell,
            boxShadow: `${dropShadow}, inset 0 1px 1px rgba(255,255,255,0.34)`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 7,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#020617',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          />
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 10,
              overflow: 'hidden',
              border: '1.5px solid #020617',
            }}
          >
            {screenContent}
          </div>
        </div>
        {/* Base deck lip */}
        <div
          style={{
            position: 'relative',
            width: outerW,
            height: 22,
            borderRadius: '4px 4px 16px 16px',
            background: 'linear-gradient(180deg, #94a3b8 0%, #475569 42%, #1e293b 100%)',
            boxShadow: `0 ${r2(16 + shadow * 22)}px ${r2(32 + shadow * 38)}px rgba(2, 6, 23, ${r2(shadow * 0.6)})`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 148,
              height: 7,
              borderRadius: '0 0 8px 8px',
              background: '#334155',
            }}
          />
        </div>
      </div>
    );
  };

  return (
    <div
      data-template="deviceMockup"
      data-device={device}
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + num(props.x, 0)),
        top: r2(frameHeight / 2 + num(props.y, 0)),
        translate: '-50% -50%',
        width: outerW,
        height: outerH,
        perspective: '1600px',
        opacity: r2(opacity),
        transform: `scale(${r2(fitScale)})`,
        transformOrigin: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        data-device-body=""
        style={{
          width: '100%',
          height: '100%',
          transform: `translate3d(${r2(tx)}px, ${r2(ty)}px, 0) rotateX(${r2(rx)}deg) rotateY(${r2(ry)}deg) rotateZ(${r2(floatRot)}deg) scale(${r2(scaleAnim)})`,
          transformOrigin: 'center',
        }}
      >
        {renderFrame()}
      </div>
    </div>
  );
}
