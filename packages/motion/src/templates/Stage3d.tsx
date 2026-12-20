/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated visual elements */
import { useId } from 'react';
import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, mix, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6366f1';
  const red = Number.parseInt(clean.slice(1, 3), 16);
  const green = Number.parseInt(clean.slice(3, 5), 16);
  const blue = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${r2(clamp(alpha, 0, 1))})`;
}

export function Stage3d({
  frame,
  fps,
  width: frameWidth,
  height: frameHeight,
  props,
  assetUrls,
}: MotionComponentProps) {
  const uid = `s3d${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const displayFont = useBundledFont('Plus Jakarta Sans', 800);
  const bodyFont = useBundledFont('Inter', 500);

  const cardW = clamp(num(props.width, 920), 240, 1800);
  const cardH = clamp(num(props.height, 560), 200, 1600);
  const radius = clamp(num(props.radius, 32), 0, 80);
  const tiltX = clamp(num(props.tiltX, 10), -45, 45);
  const tiltY = clamp(num(props.tiltY, -14), -45, 45);
  const orbitSpeed = clamp(num(props.orbitSpeed, 0.8), -4, 4);
  const perspective = clamp(num(props.perspective, 1400), 400, 3000);
  const sheen = clamp(num(props.sheen, 0.65), 0, 1);
  const depth = clamp(num(props.depth, 48), 0, 120);
  const enterFrames = Math.max(1, num(props.enterFrames, 24));
  const showGrid = props.showGrid !== false;
  const theme = str(props.theme, 'dark') === 'light' ? 'light' : 'dark';
  const isLight = theme === 'light';

  const accent = str(props.accentColor, '#6366f1');
  const accent2 = str(props.accentColor2, '#22d3ee');
  const surface = str(props.surfaceColor, isLight ? '#f8fafc' : '#0f172a');
  const textColor = str(props.textColor, isLight ? '#0f172a' : '#f8fafc');
  const badge = str(props.badge, 'NEW RELEASE');
  const headline = str(props.headline, 'Built for speed');
  const subtitle = str(props.subtitle, 'Fluid precision from the first frame to final export.');
  const imageId = str(props.imageAssetId, '');
  const imageUrl = imageId ? assetUrls?.[imageId] : undefined;

  const safeFps = Math.max(1, fps);
  const seconds = frame / safeFps;
  const enterT = easeOutCubic(windowProgress(frame, 0, enterFrames));
  const orbitPhase = seconds * orbitSpeed * 1.4;
  const orbitAmp = orbitSpeed === 0 ? 0 : 1;

  // Responsive safe-area scale so wide cards stay framed on both 16:9 and 9:16.
  const fitScale = Math.min(1, (frameWidth * 0.88) / cardW, (frameHeight * 0.84) / cardH);
  const introScale = 0.9 + 0.1 * enterT;
  const rx = r2(tiltX + Math.sin(orbitPhase * 0.9) * 4.5 * orbitAmp + (1 - enterT) * 14);
  const ry = r2(tiltY + Math.cos(orbitPhase * 0.7) * 6.5 * orbitAmp - (1 - enterT) * 18);
  const rz = r2(Math.sin(orbitPhase * 0.45) * 1.2 * orbitAmp);
  const floatY = r2(Math.sin(orbitPhase * 1.1) * 8 * orbitAmp + (1 - enterT) * 32);

  // Specular light sheen sweep across the glass surface, looping deterministically.
  const sweepProgress = ((seconds * 0.36 + 0.18) % 1.6) - 0.3;
  const sheenPos = r2(sweepProgress * 100);

  // Elevation shadow shifts opposite the current card tilt for believable 3D parallax.
  const shadowX = r2(-ry * 1.8);
  const shadowY = r2(42 + rx * 1.5 - floatY * 0.5);
  const shadowBlur = r2(68 + depth * 0.9);
  const glowColor = hexToRgba(accent, isLight ? 0.22 : 0.34);
  const glowColor2 = hexToRgba(accent2, isLight ? 0.16 : 0.24);
  const mutedText = hexToRgba(textColor, isLight ? 0.68 : 0.72);
  const borderColor = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
  const gridStroke = isLight ? 'rgba(15, 23, 42, 0.065)' : 'rgba(255, 255, 255, 0.06)';
  const surfaceDeep = mix(surface, isLight ? '#cbd5e1' : '#020617', 0.48);
  const backplateBg = `linear-gradient(135deg, ${mix(surface, accent, 0.35)}, ${surfaceDeep})`;
  const compact = cardW < 620;
  const isStacked = frameHeight > frameWidth && cardW < cardH * 1.2;
  const showSideVisual = !compact || Boolean(imageUrl);
  const headlineSize = r2(clamp(cardW * (compact ? 0.088 : 0.066), 30, 74));
  const subtitleSize = r2(clamp(headlineSize * 0.36, 15, 26));
  const pad = r2(clamp(cardW * 0.062, 24, 62));

  // Decorative animated bars for the built-in abstract visual when no imageAssetId is set.
  const barHeights = [0.42, 0.68, 0.54, 0.88, 0.74, 0.96];

  return (
    <div
      data-template="stage3d"
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + num(props.x, 0)),
        top: r2(frameHeight / 2 + num(props.y, 0)),
        translate: '-50% -50%',
        width: r2(cardW),
        height: r2(cardH),
        perspective: `${r2(perspective)}px`,
        perspectiveOrigin: '50% 45%',
        transform: `scale(${r2(fitScale * introScale)})`,
        transformOrigin: 'center',
        opacity: r2(clamp(enterT * 1.15, 0, 1)),
        pointerEvents: 'none',
      }}
    >
      {/* Parallax ground drop shadow */}
      <div
        data-stage3d-shadow=""
        style={{
          position: 'absolute',
          inset: '8% 6% 4%',
          borderRadius: r2(radius * 1.2),
          background: `radial-gradient(ellipse at 50% 50%, ${isLight ? 'rgba(15,23,42,0.24)' : 'rgba(2,6,23,0.72)'} 0%, ${glowColor} 48%, rgba(0,0,0,0) 78%)`,
          filter: `blur(${r2(shadowBlur * 0.55)}px)`,
          transform: `translate3d(${shadowX}px, ${r2(shadowY + 28)}px, -120px) scale(0.96)`,
        }}
      />

      {/* 3D rotating showcase assembly */}
      <div
        data-stage3d-stage=""
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          transformStyle: 'preserve-3d',
          transform: `translateY(${floatY}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`,
        }}
      >
        {/* Back depth extrusion layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radius,
            background: backplateBg,
            border: `1px solid ${hexToRgba(accent, 0.32)}`,
            transform: `translateZ(${r2(-depth * 0.45)}px)`,
            boxShadow: `0 ${r2(24 + depth * 0.4)}px ${r2(64 + depth * 0.8)}px ${isLight ? 'rgba(15,23,42,0.2)' : 'rgba(2,6,23,0.68)'}`,
          }}
        />

        {/* Mid rim accent slab */}
        <div
          style={{
            position: 'absolute',
            inset: 2,
            borderRadius: Math.max(0, radius - 2),
            background: `linear-gradient(135deg, ${hexToRgba(accent, 0.42)}, ${hexToRgba(accent2, 0.28)})`,
            transform: `translateZ(${r2(-depth * 0.22)}px)`,
            opacity: 0.75,
          }}
        />

        {/* Main glass showcase surface */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radius,
            overflow: 'hidden',
            background: `linear-gradient(145deg, ${mix(surface, isLight ? '#ffffff' : '#1e293b', 0.35)} 0%, ${surface} 58%, ${surfaceDeep} 100%)`,
            border: `1.5px solid ${borderColor}`,
            boxShadow: `inset 0 1px 0 ${isLight ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.22)'}, inset 0 -1px 0 ${hexToRgba(accent, 0.24)}`,
            transform: 'translateZ(0px)',
          }}
        >
          {/* Ambient radial gradient lighting + subtle SVG grid */}
          <svg
            width={cardW}
            height={cardH}
            viewBox={`0 0 ${cardW} ${cardH}`}
            aria-hidden="true"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
          >
            <defs>
              <radialGradient id={`${uid}g1`} cx="82%" cy="18%" r="58%">
                <stop offset="0%" stopColor={accent} stopOpacity={isLight ? 0.22 : 0.38} />
                <stop offset="100%" stopColor={accent} stopOpacity={0} />
              </radialGradient>
              <radialGradient id={`${uid}g2`} cx="14%" cy="90%" r="54%">
                <stop offset="0%" stopColor={accent2} stopOpacity={isLight ? 0.16 : 0.28} />
                <stop offset="100%" stopColor={accent2} stopOpacity={0} />
              </radialGradient>
              <pattern id={`${uid}grid`} width={48} height={48} patternUnits="userSpaceOnUse">
                <path d="M 48 0 L 0 0 0 48" fill="none" stroke={gridStroke} strokeWidth={1} />
              </pattern>
            </defs>
            {showGrid ? <rect width={cardW} height={cardH} fill={`url(#${uid}grid)`} /> : null}
            <rect width={cardW} height={cardH} fill={`url(#${uid}g1)`} />
            <rect width={cardW} height={cardH} fill={`url(#${uid}g2)`} />
          </svg>

          {/* Diagonal top-edge specular gradient border */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: radius,
              background: `linear-gradient(125deg, ${hexToRgba(accent2, isLight ? 0.2 : 0.3)} 0%, rgba(255,255,255,0) 34%, rgba(255,255,255,0) 70%, ${hexToRgba(accent, isLight ? 0.2 : 0.32)} 100%)`,
              pointerEvents: 'none',
            }}
          />

          {/* Dynamic sweeping specular sheen */}
          {sheen > 0 ? (
            <div
              data-stage3d-sheen=""
              style={{
                position: 'absolute',
                inset: '-30%',
                background: `linear-gradient(112deg, rgba(255,255,255,0) ${r2(sheenPos - 18)}%, rgba(255,255,255,${r2(sheen * (isLight ? 0.42 : 0.24))}) ${sheenPos}%, rgba(255,255,255,0) ${r2(sheenPos + 16)}%)`,
                pointerEvents: 'none',
              }}
            />
          ) : null}
        </div>

        {/* Elevated content depth layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            padding: `${pad}px`,
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: isStacked ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: r2(pad * 0.72),
            transformStyle: 'preserve-3d',
            transform: `translateZ(${r2(depth * 0.65)}px)`,
          }}
        >
          {/* Copy column */}
          <div
            style={{
              flex: showSideVisual ? '1 1 54%' : '1 1 100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'center',
              gap: r2(headlineSize * 0.32),
              minWidth: 0,
            }}
          >
            {badge ? (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 16px',
                  borderRadius: 999,
                  background: isLight ? hexToRgba(accent, 0.1) : 'rgba(255, 255, 255, 0.08)',
                  border: `1px solid ${hexToRgba(accent, 0.42)}`,
                  boxShadow: `0 6px 20px ${glowColor}`,
                  fontFamily: bodyFont,
                  fontSize: r2(clamp(headlineSize * 0.22, 11, 16)),
                  fontWeight: 600,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: isLight ? mix(accent, '#0f172a', 0.2) : mix(accent2, '#ffffff', 0.35),
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: `linear-gradient(135deg, ${accent}, ${accent2})`,
                    boxShadow: `0 0 10px ${accent2}`,
                  }}
                />
                <span>{badge}</span>
              </div>
            ) : null}

            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 800,
                fontSize: headlineSize,
                lineHeight: 1.04,
                letterSpacing: '-0.03em',
                color: textColor,
                textShadow: isLight ? 'none' : '0 10px 28px rgba(2,6,23,0.45)',
              }}
            >
              {headline}
            </div>

            {subtitle ? (
              <div
                style={{
                  fontFamily: bodyFont,
                  fontWeight: 500,
                  fontSize: subtitleSize,
                  lineHeight: 1.45,
                  color: mutedText,
                  maxWidth: 480,
                }}
              >
                {subtitle}
              </div>
            ) : null}

            {/* Crisp accent progress bar */}
            <div
              style={{
                marginTop: 4,
                width: r2(clamp(cardW * 0.2, 84, 180)),
                height: 5,
                borderRadius: 999,
                background: isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.12)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${r2(clamp(enterT * 100, 0, 100))}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: `linear-gradient(90deg, ${accent}, ${accent2})`,
                }}
              />
            </div>
          </div>

          {/* Right/Bottom floating visual module */}
          {showSideVisual ? (
            <div
              style={{
                flex: '0 0 42%',
                width: isStacked ? '100%' : undefined,
                height: isStacked ? r2(cardH * 0.34) : '82%',
                borderRadius: r2(Math.max(12, radius * 0.68)),
                position: 'relative',
                overflow: 'hidden',
                background: isLight
                  ? 'rgba(255, 255, 255, 0.78)'
                  : `linear-gradient(155deg, ${hexToRgba('#ffffff', 0.09)}, ${hexToRgba('#020617', 0.42)})`,
                border: `1px solid ${isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.18)'}`,
                boxShadow: `0 ${r2(18 + depth * 0.35)}px ${r2(44 + depth * 0.45)}px ${isLight ? 'rgba(15,23,42,0.14)' : 'rgba(2,6,23,0.52)'}`,
                transform: `translateZ(${r2(depth * 0.35)}px)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {imageUrl ? (
                <Img
                  src={imageUrl}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    padding: '22px',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[0, 1, 2].map((idx) => (
                        <span
                          key={idx}
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: '50%',
                            background: idx === 0 ? accent : idx === 1 ? accent2 : borderColor,
                          }}
                        />
                      ))}
                    </div>
                    <span
                      style={{
                        fontFamily: bodyFont,
                        fontSize: 12,
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        color: mutedText,
                      }}
                    >
                      LIVE
                    </span>
                  </div>

                  {/* Animated procedural bar equalizer */}
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'flex-end',
                      justifyContent: 'space-between',
                      gap: 10,
                      paddingTop: 22,
                    }}
                  >
                    {barHeights.map((baseH, idx) => {
                      const wave = 0.08 * Math.sin(orbitPhase * 2.2 + idx * 0.9);
                      const pct = r2(clamp((baseH + wave) * (0.25 + 0.75 * enterT), 0.14, 1) * 100);
                      return (
                        <div
                          key={idx}
                          style={{
                            flex: 1,
                            height: `${pct}%`,
                            borderRadius: 10,
                            background:
                              idx >= 4
                                ? `linear-gradient(180deg, ${accent2}, ${accent})`
                                : `linear-gradient(180deg, ${hexToRgba(accent, 0.85)}, ${hexToRgba(accent, 0.25)})`,
                            boxShadow: idx === 5 ? `0 0 22px ${glowColor2}` : 'none',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
