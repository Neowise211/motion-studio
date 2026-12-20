/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { useId } from 'react';
import { AbsoluteFill, Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { beatPulse, clamp, harmonicBandEnergy, r1, r2, safeColor, safeNumber, safeString } from './audioMath';
import { useBundledFont } from './fonts';

export function CircularAudioRing({ frame, fps, width, height, props, assetUrls }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ringGradId = `car-grad-${uid}`;
  const emblemGradId = `car-emblem-${uid}`;
  const haloGradId = `car-halo-${uid}`;
  const glowId = `car-glow-${uid}`;

  const titleFont = useBundledFont('Plus Jakarta Sans', 700);
  const subFont = useBundledFont('Inter', 500);

  const requestedRadius = safeNumber(props.radius, 190, 80, 420);
  const barCount = Math.round(safeNumber(props.barCount, 64, 16, 96));
  const bpm = safeNumber(props.bpm, 124, 40, 220);
  const energy = safeNumber(props.energy, 0.85, 0, 1);
  const seed = Math.floor(safeNumber(props.seed, 19, 0, 2147483647));
  const centerText = safeString(props.centerText, 'SOUNDWAVE');
  const subText = safeString(props.subText, 'STUDIO MIX');
  const primaryColor = safeColor(props.primaryColor, '#8b5cf6');
  const secondaryColor = safeColor(props.secondaryColor, '#06b6d4');
  const emblemBg = safeColor(props.emblemBg, '#0f172a');
  const textColor = safeColor(props.textColor, '#f8fafc');
  const glow = props.glow !== false;
  const rotationSpeed = safeNumber(props.rotationSpeed, 0.4, 0, 4);
  const imageAssetId = safeString(props.imageAssetId, '');
  const imageUrl = imageAssetId ? assetUrls?.[imageAssetId] : undefined;
  const offsetX = safeNumber(props.x, 0, -3000, 3000);
  const offsetY = safeNumber(props.y, 0, -3000, 3000);

  const minDim = Math.min(width, height);
  const baseRadius = r1(Math.min(requestedRadius, minDim * 0.27));
  const maxBarLen = r1(baseRadius * 0.72);
  const pulse = beatPulse(frame, fps, bpm, 2.8);
  const liveRadius = baseRadius * (1 + pulse * 0.04 * energy);
  const rotationRad = (Math.max(0, frame) / Math.max(1, fps)) * rotationSpeed * 0.45;
  const barStroke = r1(clamp(((2 * Math.PI * baseRadius) / barCount) * 0.52, 2.5, 10));

  const size = Math.ceil((baseRadius + maxBarLen + 70) * 2);
  const half = size / 2;

  const lines: React.ReactNode[] = [];
  const wavePoints: string[] = [];

  for (let i = 0; i < barCount; i++) {
    // Mirror the harmonic profile so the seam at 0/2π feels seamless.
    const halfIdx = i < barCount / 2 ? i : barCount - 1 - i;
    const bandCountHalf = Math.max(1, Math.ceil(barCount / 2));
    const level = harmonicBandEnergy(frame, fps, halfIdx, bandCountHalf, bpm, energy, seed);
    const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2 + rotationRad;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const len = 10 + level * maxBarLen;
    const innerR = liveRadius + 8;
    const outerR = innerR + len;

    const x1 = r1(cos * innerR);
    const y1 = r1(sin * innerR);
    const x2 = r1(cos * outerR);
    const y2 = r1(sin * outerR);

    lines.push(
      <line
        key={`rbar-${i}`}
        data-testid="ring-bar"
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={`url(#${ringGradId})`}
        strokeWidth={barStroke}
        strokeLinecap="round"
      />,
    );

    const waveR = innerR + Math.max(6, len * 0.36);
    wavePoints.push(`${r1(cos * waveR)},${r1(sin * waveR)}`);
  }

  const emblemDiameter = r1(liveRadius * 1.78);
  const titleFontSize = r1(clamp(emblemDiameter * 0.145, 18, 46));
  const subFontSize = r1(clamp(emblemDiameter * 0.068, 10, 20));

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', overflow: 'hidden' }}>
      <div
        data-testid="circular-audio-ring"
        style={{
          position: 'absolute',
          left: width / 2 + offsetX,
          top: height / 2 + offsetY,
          translate: '-50% -50%',
          width: size,
          height: size,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`${-half} ${-half} ${size} ${size}`}
          aria-label="Circular audio visualizer ring"
          style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
        >
          <defs>
            <linearGradient
              id={ringGradId}
              gradientUnits="userSpaceOnUse"
              x1={-baseRadius - maxBarLen}
              y1={-baseRadius - maxBarLen}
              x2={baseRadius + maxBarLen}
              y2={baseRadius + maxBarLen}
            >
              <stop offset="0%" stopColor={primaryColor} />
              <stop offset="100%" stopColor={secondaryColor} />
            </linearGradient>
            <radialGradient id={haloGradId} cx="50%" cy="50%" r="50%">
              <stop offset="45%" stopColor={primaryColor} stopOpacity={r2(0.18 + pulse * 0.18)} />
              <stop offset="78%" stopColor={secondaryColor} stopOpacity={r2(0.08 + pulse * 0.1)} />
              <stop offset="100%" stopColor={secondaryColor} stopOpacity={0} />
            </radialGradient>
            <radialGradient id={emblemGradId} cx="35%" cy="30%" r="75%">
              <stop offset="0%" stopColor={primaryColor} stopOpacity={0.38} />
              <stop offset="65%" stopColor={emblemBg} stopOpacity={0.96} />
              <stop offset="100%" stopColor={emblemBg} stopOpacity={1} />
            </radialGradient>
            {glow && (
              <filter id={glowId} x="-35%" y="-35%" width="170%" height="170%">
                <feGaussianBlur stdDeviation="10" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            )}
          </defs>

          {glow && (
            <circle cx={0} cy={0} r={r1(baseRadius + maxBarLen * 0.85)} fill={`url(#${haloGradId})`} />
          )}

          <polygon
            points={wavePoints.join(' ')}
            fill={primaryColor}
            fillOpacity={0.14}
            stroke={secondaryColor}
            strokeOpacity={0.32}
            strokeWidth={1.5}
          />

          <circle
            cx={0}
            cy={0}
            r={r1(liveRadius)}
            fill={`url(#${emblemGradId})`}
            stroke={`url(#${ringGradId})`}
            strokeWidth={3}
            filter={glow ? `url(#${glowId})` : undefined}
          />

          <g filter={glow ? `url(#${glowId})` : undefined}>{lines}</g>
        </svg>

        <div
          data-testid="ring-emblem"
          style={{
            position: 'relative',
            width: emblemDiameter,
            height: emblemDiameter,
            borderRadius: '50%',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 18,
            boxSizing: 'border-box',
            gap: 8,
            transform: `scale(${r2(1 + pulse * 0.025 * energy)})`,
          }}
        >
          {imageUrl ? (
            <Img
              src={imageUrl}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          ) : (
            <>
              {centerText && (
                <div
                  style={{
                    fontFamily: titleFont,
                    fontWeight: 700,
                    fontSize: titleFontSize,
                    lineHeight: 1.08,
                    letterSpacing: '0.06em',
                    color: textColor,
                  }}
                >
                  {centerText}
                </div>
              )}
              {subText && (
                <div
                  style={{
                    fontFamily: subFont,
                    fontWeight: 500,
                    fontSize: subFontSize,
                    lineHeight: 1.2,
                    letterSpacing: '0.22em',
                    color: secondaryColor,
                    textTransform: 'uppercase',
                  }}
                >
                  {subText}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
}
