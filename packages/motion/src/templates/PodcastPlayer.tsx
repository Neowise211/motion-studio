/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { AbsoluteFill, Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import {
  clamp,
  clamp01,
  easeOutCubic,
  formatTimecode,
  harmonicBandEnergy,
  r1,
  r2,
  safeColor,
  safeNumber,
  safeString,
} from './audioMath';
import { useBundledFont } from './fonts';

export function PodcastPlayer({
  frame,
  duration,
  fps,
  width,
  height,
  props,
  assetUrls,
}: MotionComponentProps) {
  const titleFont = useBundledFont('Plus Jakarta Sans', 700);
  const bodyFont = useBundledFont('Inter', 500);

  const imageAssetId = safeString(props.imageAssetId, '');
  const imageUrl = imageAssetId ? assetUrls?.[imageAssetId] : undefined;
  const monogram = safeString(props.monogram, 'SF').trim().slice(0, 4).toUpperCase() || 'SF';
  const title = safeString(props.title, 'Designing Sound for Modern Video');
  const show = safeString(props.show, 'SIGNAL FREQUENCY');
  const episodeLabel = safeString(props.episodeLabel, 'EP. 042');
  const cardColor = safeColor(props.cardColor, '#111827');
  const accentColor = safeColor(props.accentColor, '#8b5cf6');
  const accentColor2 = safeColor(props.accentColor2, '#22d3ee');
  const textColor = safeColor(props.textColor, '#f8fafc');
  const mutedColor = safeColor(props.mutedColor, '#94a3b8');
  const bpm = safeNumber(props.bpm, 112, 40, 200);
  const seed = Math.floor(safeNumber(props.seed, 11, 0, 2147483647));
  const barCount = Math.round(safeNumber(props.barCount, 24, 12, 36));
  const startSeconds = safeNumber(props.startSeconds, 0, 0, 7200);
  const showTimecode = props.showTimecode !== false;
  const showMiniEq = props.showMiniEq !== false;
  const offsetX = safeNumber(props.x, 0, -3000, 3000);
  const offsetY = safeNumber(props.y, 0, -3000, 3000);

  const isPortrait = height > width;
  const safeDuration = Math.max(1, Number.isFinite(duration) ? duration : 180);
  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 30);
  const clampedFrame = clamp(frame, 0, Math.max(0, safeDuration - 1));
  const progress = clamp01(clampedFrame / Math.max(1, safeDuration - 1));
  const progressPct = r2(progress * 100);

  const elapsedSeconds = startSeconds + clampedFrame / safeFps;
  const totalSeconds = startSeconds + Math.max(0, safeDuration - 1) / safeFps;
  const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);

  const enterT = easeOutCubic(clamp01(clampedFrame / 18));
  const cardScale = r2(0.95 + enterT * 0.05);
  const cardLift = r1((1 - enterT) * 20);

  const cardWidth = r1(isPortrait ? Math.min(820, width * 0.84) : Math.min(1180, width * 0.72));
  const coverSize = r1(isPortrait ? Math.min(340, cardWidth * 0.56) : Math.min(260, cardWidth * 0.24));
  const titleFontSize = r1(isPortrait ? 44 : 42);
  const eqHeight = isPortrait ? 64 : 52;

  const eqBars = Array.from({ length: barCount }, (_, i) => {
    const level = harmonicBandEnergy(frame, safeFps, i, barCount, bpm, 0.9, seed);
    const barH = r1(Math.max(6, level * eqHeight));
    return (
      <div
        key={`eq-${i}`}
        data-testid="podcast-eq-bar"
        style={{
          flex: 1,
          minWidth: 4,
          maxWidth: 10,
          height: barH,
          borderRadius: 999,
          background: `linear-gradient(180deg, ${accentColor2}, ${accentColor})`,
        }}
      />
    );
  });

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', overflow: 'hidden' }}>
      <div
        data-testid="podcast-player"
        style={{
          position: 'absolute',
          left: width / 2 + offsetX,
          top: height / 2 + offsetY,
          translate: '-50% -50%',
          width: cardWidth,
          padding: isPortrait ? 44 : 40,
          boxSizing: 'border-box',
          borderRadius: 36,
          background: `linear-gradient(145deg, ${cardColor}f2, ${cardColor}e6)`,
          border: `1.5px solid ${accentColor}44`,
          boxShadow: `0 28px 72px rgba(2, 6, 23, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.05) inset`,
          display: 'flex',
          flexDirection: isPortrait ? 'column' : 'row',
          alignItems: isPortrait ? 'center' : 'stretch',
          gap: isPortrait ? 32 : 40,
          transform: `translateY(${cardLift}px) scale(${cardScale})`,
          fontFamily: bodyFont,
        }}
      >
        <div
          data-testid="podcast-cover"
          style={{
            position: 'relative',
            width: coverSize,
            height: coverSize,
            flexShrink: 0,
            borderRadius: 28,
            overflow: 'hidden',
            background: `linear-gradient(135deg, ${accentColor}, ${accentColor2})`,
            boxShadow: `0 18px 40px ${accentColor}38`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {imageUrl ? (
            <Img
              src={imageUrl}
              style={{
                display: 'block',
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          ) : (
            <>
              <div
                style={{
                  position: 'absolute',
                  width: r1(coverSize * 0.72),
                  height: r1(coverSize * 0.72),
                  borderRadius: '50%',
                  border: '2px solid rgba(255,255,255,0.28)',
                }}
              />
              <div
                style={{
                  position: 'relative',
                  fontFamily: titleFont,
                  fontWeight: 700,
                  fontSize: r1(coverSize * 0.3),
                  letterSpacing: '0.04em',
                  color: '#ffffff',
                }}
              >
                {monogram}
              </div>
            </>
          )}
        </div>

        <div
          style={{
            flex: 1,
            width: isPortrait ? '100%' : undefined,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            alignItems: isPortrait ? 'center' : 'stretch',
            textAlign: isPortrait ? 'center' : 'left',
            gap: 20,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: isPortrait ? 'center' : 'flex-start',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: accentColor2,
              }}
            >
              {show}
            </span>
            {episodeLabel && (
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: `${accentColor}2e`,
                  color: textColor,
                  border: `1px solid ${accentColor}66`,
                }}
              >
                {episodeLabel}
              </span>
            )}
          </div>

          <div
            data-testid="podcast-title"
            style={{
              fontFamily: titleFont,
              fontWeight: 700,
              fontSize: titleFontSize,
              lineHeight: 1.14,
              letterSpacing: '-0.02em',
              color: textColor,
              overflow: 'hidden',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {title}
          </div>

          {showMiniEq && (
            <div
              data-testid="podcast-eq"
              style={{
                width: '100%',
                height: eqHeight,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: isPortrait ? 6 : 7,
              }}
            >
              {eqBars}
            </div>
          )}

          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                position: 'relative',
                width: '100%',
                height: 8,
                borderRadius: 999,
                background: 'rgba(148, 163, 184, 0.24)',
              }}
            >
              <div
                data-testid="podcast-progress-fill"
                data-progress={progressPct.toFixed(2)}
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: `linear-gradient(90deg, ${accentColor}, ${accentColor2})`,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: `${progressPct}%`,
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: `3px solid ${accentColor2}`,
                  boxShadow: `0 0 16px ${accentColor2}aa`,
                }}
              />
            </div>

            {showTimecode && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 16,
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  color: mutedColor,
                }}
              >
                <span data-testid="podcast-elapsed">{formatTimecode(elapsedSeconds)}</span>
                <span data-testid="podcast-remaining">{`-${formatTimecode(remainingSeconds)}`}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}
