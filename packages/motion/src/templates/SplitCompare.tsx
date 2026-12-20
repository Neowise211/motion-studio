import { Img } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const s = (v: unknown, f: string) => (typeof v === 'string' ? v : f);

function hexToRgba(hex: string, alpha: number): string {
  const safe = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#2dd4bf';
  const num = Number.parseInt(safe.slice(1, 7), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

function easeInOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

export function computeSplitPosition(
  frame: number,
  mode: string,
  startFrame: number,
  sweepFrames: number,
  staticPosition: number,
): number {
  if (mode === 'static') return clamp(staticPosition, 0.02, 0.98);
  if (mode === 'reveal') {
    const p = windowProgress(frame, startFrame, sweepFrames);
    return clamp(0.08 + 0.84 * easeInOutCubic(p), 0.02, 0.98);
  }
  const elapsed = Math.max(0, frame - startFrame);
  const phase = (elapsed / Math.max(10, sweepFrames)) * Math.PI * 2;
  return clamp(0.5 - 0.34 * Math.cos(phase), 0.02, 0.98);
}

export function SplitCompare({
  width: frameWidth,
  height: frameHeight,
  frame,
  props,
  assetUrls,
}: MotionComponentProps) {
  const titleStack = useBundledFont(s(props.fontFamily, 'Inter'), 700);
  const badgeStack = useBundledFont(s(props.fontFamily, 'Inter'), 600);

  const fit = s(props.fit, 'frame');
  const panelW = fit === 'frame' ? frameWidth : clamp(n(props.width, 1280), 200, 2400);
  const panelH = fit === 'frame' ? frameHeight : clamp(n(props.height, 720), 200, 2400);
  const radius = fit === 'frame' ? 0 : clamp(n(props.radius, 28), 0, 120);
  const x = n(props.x, 0);
  const y = n(props.y, 0);

  const beforeLabel = s(props.beforeLabel, 'BEFORE');
  const afterLabel = s(props.afterLabel, 'AFTER');
  const beforeTitle = s(props.beforeTitle, 'Manual Keyframes');
  const afterTitle = s(props.afterTitle, 'Automated Motion');
  const beforeColor = s(props.beforeColor, '#1e293b');
  const afterColor = s(props.afterColor, '#0f766e');
  const beforeAccent = s(props.beforeAccent, '#94a3b8');
  const afterAccent = s(props.afterAccent, '#2dd4bf');

  const beforeImageId = s(props.beforeImageAssetId, '');
  const afterImageId = s(props.afterImageAssetId, '');
  const beforeImageUrl = beforeImageId ? assetUrls?.[beforeImageId] : undefined;
  const afterImageUrl = afterImageId ? assetUrls?.[afterImageId] : undefined;

  const angleDeg = clamp(n(props.angleDeg, 0), -45, 45);
  const sweepMode = s(props.sweepMode, 'oscillate');
  const staticPos = n(props.splitPosition, 0.5);
  const dividerColor = s(props.dividerColor, '#ffffff');
  const glowColor = s(props.glowColor, '#2dd4bf');
  const dividerWidth = clamp(n(props.dividerWidth, 4), 2, 16);
  const startFrame = Math.max(0, n(props.startFrame, 0));
  const sweepFrames = Math.max(10, n(props.sweepFrames, 60));
  const showHandle = props.showHandle !== false;
  const showLabels = props.showLabels !== false;

  const split = computeSplitPosition(frame, sweepMode, startFrame, sweepFrames, staticPos);
  const splitX = r2(split * panelW);
  const tanA = Math.tan((angleDeg * Math.PI) / 180);
  const topX = splitX + (panelH / 2) * tanA;
  const botX = splitX - (panelH / 2) * tanA;
  const topPct = r2((topX / Math.max(1, panelW)) * 100);
  const botPct = r2((botX / Math.max(1, panelW)) * 100);
  const dividerLen = r2(Math.hypot(panelW, panelH) * 1.1);

  const minSide = Math.min(panelW, panelH);
  const pad = Math.round(clamp(minSide * 0.06, 24, 72));
  const titleSize = Math.round(clamp(minSide * 0.062, 26, 76));
  const badgeSize = Math.round(clamp(minSide * 0.02, 13, 24));
  const handleSize = Math.round(clamp(minSide * 0.09, 44, 78));

  return (
    <div
      data-testid="split-compare"
      data-split={r2(split)}
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + x),
        top: r2(frameHeight / 2 + y),
        translate: '-50% -50%',
        width: panelW,
        height: panelH,
        borderRadius: radius,
        overflow: 'hidden',
        boxShadow: fit === 'content' ? '0 28px 64px rgba(2, 6, 23, 0.45)' : undefined,
      }}
    >
      {/* Base layer: BEFORE (revealed on the right side as AFTER sweeps across) */}
      <div
        data-testid="split-before-panel"
        style={{
          position: 'absolute',
          inset: 0,
          background: beforeColor,
          overflow: 'hidden',
        }}
      >
        {beforeImageUrl ? (
          <Img
            src={beforeImageUrl}
            style={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        ) : (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: [
                `radial-gradient(circle at 78% 28%, ${hexToRgba(beforeAccent, 0.16)} 0%, transparent 52%)`,
                `repeating-linear-gradient(-45deg, ${hexToRgba('#ffffff', 0.035)} 0px, ${hexToRgba('#ffffff', 0.035)} 2px, transparent 2px, transparent 28px)`,
              ].join(', '),
            }}
          />
        )}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(to top, rgba(2, 6, 23, 0.65) 0%, rgba(2, 6, 23, 0.08) 45%, rgba(2, 6, 23, 0.25) 100%)',
          }}
        />
        {showLabels && (
          <>
            {beforeLabel && (
              <span
                style={{
                  position: 'absolute',
                  top: pad,
                  right: pad,
                  padding: `${Math.round(badgeSize * 0.45)}px ${Math.round(badgeSize * 0.9)}px`,
                  borderRadius: 999,
                  fontFamily: badgeStack,
                  fontSize: badgeSize,
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  color: '#f8fafc',
                  background: 'rgba(15, 23, 42, 0.62)',
                  border: `1px solid ${hexToRgba(beforeAccent, 0.5)}`,
                }}
              >
                {beforeLabel}
              </span>
            )}
            {beforeTitle && (
              <div
                style={{
                  position: 'absolute',
                  bottom: pad,
                  right: pad,
                  maxWidth: '58%',
                  textAlign: 'right',
                  fontFamily: titleStack,
                  fontSize: titleSize,
                  fontWeight: 700,
                  color: '#f8fafc',
                  lineHeight: 1.08,
                  letterSpacing: '-0.02em',
                }}
              >
                {beforeTitle}
              </div>
            )}
          </>
        )}
      </div>

      {/* Clipped left layer: AFTER (sweeps left-to-right to reveal) */}
      <div
        data-testid="split-after-panel"
        style={{
          position: 'absolute',
          inset: 0,
          background: afterColor,
          overflow: 'hidden',
          clipPath: `polygon(0% 0%, ${topPct}% 0%, ${botPct}% 100%, 0% 100%)`,
        }}
      >
        {afterImageUrl ? (
          <Img
            src={afterImageUrl}
            style={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        ) : (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: [
                `radial-gradient(circle at 24% 30%, ${hexToRgba(afterAccent, 0.28)} 0%, transparent 55%)`,
                `radial-gradient(circle at 42% 82%, ${hexToRgba(glowColor, 0.22)} 0%, transparent 48%)`,
                `linear-gradient(135deg, ${hexToRgba('#ffffff', 0.06)} 0%, transparent 60%)`,
              ].join(', '),
            }}
          />
        )}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(to top, rgba(2, 6, 23, 0.58) 0%, rgba(2, 6, 23, 0.06) 45%, rgba(2, 6, 23, 0.18) 100%)',
          }}
        />
        {showLabels && (
          <>
            {afterLabel && (
              <span
                style={{
                  position: 'absolute',
                  top: pad,
                  left: pad,
                  padding: `${Math.round(badgeSize * 0.45)}px ${Math.round(badgeSize * 0.9)}px`,
                  borderRadius: 999,
                  fontFamily: badgeStack,
                  fontSize: badgeSize,
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  color: '#042f2e',
                  background: afterAccent,
                  boxShadow: `0 0 22px ${hexToRgba(glowColor, 0.45)}`,
                }}
              >
                {afterLabel}
              </span>
            )}
            {afterTitle && (
              <div
                style={{
                  position: 'absolute',
                  bottom: pad,
                  left: pad,
                  maxWidth: '58%',
                  textAlign: 'left',
                  fontFamily: titleStack,
                  fontSize: titleSize,
                  fontWeight: 700,
                  color: '#f8fafc',
                  lineHeight: 1.08,
                  letterSpacing: '-0.02em',
                }}
              >
                {afterTitle}
              </div>
            )}
          </>
        )}
      </div>

      {/* Glowing divider bar */}
      <div
        data-testid="split-divider"
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: splitX,
          top: panelH / 2,
          width: dividerWidth,
          height: dividerLen,
          background: dividerColor,
          transform: `translate(-50%, -50%) rotate(${angleDeg}deg)`,
          transformOrigin: 'center',
          boxShadow: [`0 0 18px ${hexToRgba(glowColor, 0.9)}`, `0 0 42px ${hexToRgba(glowColor, 0.45)}`].join(
            ', ',
          ),
          pointerEvents: 'none',
        }}
      />

      {/* Circular < > grip handle */}
      {showHandle && (
        <div
          data-testid="split-handle"
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: splitX,
            top: panelH / 2,
            width: handleSize,
            height: handleSize,
            borderRadius: '50%',
            background: 'rgba(15, 23, 42, 0.88)',
            border: `${Math.max(2, dividerWidth - 1)}px solid ${dividerColor}`,
            boxShadow: `0 12px 32px rgba(2, 6, 23, 0.55), 0 0 26px ${hexToRgba(glowColor, 0.65)}`,
            transform: 'translate(-50%, -50%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <svg
            width={Math.round(handleSize * 0.52)}
            height={Math.round(handleSize * 0.52)}
            viewBox="0 0 24 24"
            fill="none"
          >
            <title>Split divider handle</title>
            <path
              d="M9 7L4 12L9 17"
              stroke={dividerColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M15 7L20 12L15 17"
              stroke={dividerColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
