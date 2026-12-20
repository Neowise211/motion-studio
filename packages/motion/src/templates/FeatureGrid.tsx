/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-driven lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.70158 * (c - 1) ** 3 + 1.70158 * (c - 1) ** 2;
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6366f1';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`;
}

export type FeatureItem = {
  icon: string;
  title: string;
  description: string;
};

const DEFAULT_ITEMS =
  'star :: Instant sync :: Real-time updates across every workspace | check :: Frame accurate :: Deterministic output on every single render | bell :: Smart alerts :: Catch layout regressions before launch day | users :: Team ready :: Shared libraries with clean role permissions';

export function parseFeatureItems(raw: string): FeatureItem[] {
  const parsed = raw
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((entry) => {
      const parts = entry.split('::').map((p) => p.trim());
      if (parts.length >= 3) {
        return {
          icon: parts[0] || 'star',
          title: parts[1] || 'Feature',
          description: parts.slice(2).join(' :: '),
        };
      }
      if (parts.length === 2) {
        return {
          icon: 'star',
          title: parts[0] || 'Feature',
          description: parts[1] || '',
        };
      }
      return {
        icon: 'star',
        title: parts[0] || 'Feature',
        description: '',
      };
    });
  return parsed.length > 0 ? parsed : parseFeatureItems(DEFAULT_ITEMS);
}

export function resolveGridColumns(itemCount: number, preference: string, isPortrait: boolean): number {
  if (isPortrait) {
    return itemCount >= 4 ? 2 : 1;
  }
  if (preference === '2') return 2;
  if (preference === '3') return 3;
  return itemCount === 3 || itemCount >= 5 ? 3 : 2;
}

export function activeSpotlightIndex(
  frame: number,
  itemCount: number,
  enabled: boolean,
  interval: number,
  startFrame: number,
): number {
  if (!enabled || itemCount <= 0 || frame < startFrame) return -1;
  const step = Math.max(1, Math.round(interval));
  return Math.floor((frame - startFrame) / step) % itemCount;
}

export function FeatureGrid({ frame, width, height, props }: MotionComponentProps) {
  const isPortrait = height > width;
  const unit = isPortrait ? width / 1080 : Math.min(width / 1920, height / 1080);

  const title = str(props.title, 'Built for speed');
  const subtitle = str(props.subtitle, 'Everything your team needs to ship faster');
  const items = parseFeatureItems(str(props.items, DEFAULT_ITEMS));
  const cols = resolveGridColumns(items.length, str(props.columns, 'auto'), isPortrait);
  const spotlight = props.spotlight !== false;
  const spotlightInterval = Math.max(10, Math.round(num(props.spotlightInterval, 30)));
  const staggerFrames = Math.max(0, num(props.staggerFrames, 6));
  const enterFrames = Math.max(6, num(props.enterFrames, 18));

  const fontFamily = str(props.fontFamily, 'Plus Jakarta Sans');
  const bodyFont = useBundledFont(fontFamily, 500);
  const headingFont = useBundledFont(fontFamily, 700);

  const bgColor = str(props.bgColor, '#09090b');
  const surfaceColor = str(props.surfaceColor, '#14141a');
  const textColor = str(props.textColor, '#f4f4f5');
  const mutedColor = str(props.mutedColor, '#a1a1aa');
  const accentColor = str(props.accentColor, '#6366f1');
  const borderColor = str(props.borderColor, '#27272a');
  const showBackground = props.showBackground !== false;

  const headerProgress = easeOutCubic(frame / 16);
  const headerY = (1 - headerProgress) * 28 * unit;
  const gridStart = 6;
  const spotlightStart =
    gridStart + Math.min(items.length - 1, 2) * staggerFrames + Math.round(enterFrames * 0.7);
  const activeIdx = activeSpotlightIndex(frame, items.length, spotlight, spotlightInterval, spotlightStart);

  // Subtle ambient drift driven purely by frame.
  const driftX = 50 + Math.sin(frame * 0.025) * 10;
  const driftY = 38 + Math.cos(frame * 0.02) * 8;

  const padX = (isPortrait ? 72 : 128) * unit;
  const padY = (isPortrait ? 130 : 84) * unit;
  const gap = (isPortrait ? (cols === 2 ? 22 : 24) : 28) * unit;
  const cardPad = (isPortrait ? (cols === 2 ? 28 : 34) : 40) * unit;
  const cardRadius = 24 * unit;
  const titleSize = (isPortrait ? 64 : 62) * unit;
  const subtitleSize = (isPortrait ? 28 : 26) * unit;
  const cardTitleSize = (isPortrait ? (cols === 2 ? 28 : 34) : cols === 3 ? 30 : 34) * unit;
  const cardDescSize = (isPortrait ? (cols === 2 ? 20 : 24) : cols === 3 ? 21 : 23) * unit;
  const iconBoxSize = (isPortrait ? (cols === 2 ? 56 : 64) : 64) * unit;
  const maxGridWidth = (isPortrait ? 936 : 1620) * unit;

  return (
    <AbsoluteFill
      data-testid="feature-grid"
      data-columns={String(cols)}
      data-layout={isPortrait ? 'portrait' : 'landscape'}
      style={{
        background: showBackground
          ? `radial-gradient(circle at ${driftX.toFixed(2)}% ${driftY.toFixed(2)}%, ${hexAlpha(accentColor, 0.22)} 0%, ${bgColor} 58%)`
          : 'transparent',
        color: textColor,
        fontFamily: bodyFont,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: `${padY}px ${padX}px`,
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: maxGridWidth,
          display: 'flex',
          flexDirection: 'column',
          gap: (isPortrait ? 52 : 52) * unit,
        }}
      >
        {(title || subtitle) && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 14 * unit,
              opacity: headerProgress,
              transform: `translateY(${headerY.toFixed(2)}px)`,
            }}
          >
            {title && (
              <div
                style={{
                  fontFamily: headingFont,
                  fontSize: titleSize,
                  fontWeight: 700,
                  lineHeight: 1.08,
                  letterSpacing: '-0.03em',
                  color: textColor,
                }}
              >
                {title}
              </div>
            )}
            {subtitle && (
              <div
                style={{
                  fontSize: subtitleSize,
                  fontWeight: 500,
                  lineHeight: 1.35,
                  color: mutedColor,
                  maxWidth: 920 * unit,
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap,
            width: '100%',
          }}
        >
          {items.map((item, idx) => {
            const localStart = gridStart + idx * staggerFrames;
            const rawT = clamp01((frame - localStart) / enterFrames);
            const pop = easeOutBack(rawT);
            const opacity = clamp01(rawT * 2.2);
            const isActive = idx === activeIdx;

            const spotlightAge = isActive
              ? Math.max(
                  0,
                  frame -
                    (spotlightStart +
                      Math.floor((frame - spotlightStart) / spotlightInterval) * spotlightInterval),
                )
              : 0;
            const spotlightMix = isActive ? easeOutCubic(spotlightAge / 8) : 0;
            const scale = (0.86 + 0.14 * pop) * (1 + 0.022 * spotlightMix);
            const translateY = (1 - pop) * 34 * unit;
            const progressFill = isActive ? clamp01(spotlightAge / spotlightInterval) : 0;

            return (
              <div
                key={`${idx}-${item.title}`}
                data-testid="feature-card"
                data-active={isActive ? 'true' : 'false'}
                style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: (isPortrait ? 16 : 20) * unit,
                  padding: cardPad,
                  borderRadius: cardRadius,
                  background: `linear-gradient(155deg, ${hexAlpha(isActive ? accentColor : '#ffffff', isActive ? 0.16 : 0.06)} 0%, ${surfaceColor} 48%, ${hexAlpha(surfaceColor, 0.94)} 100%)`,
                  border: `${(1 + 0.5 * spotlightMix).toFixed(2)}px solid ${isActive ? hexAlpha(accentColor, 0.55 + 0.45 * spotlightMix) : borderColor}`,
                  boxShadow: isActive
                    ? `0 ${(18 * unit).toFixed(1)}px ${(48 * unit).toFixed(1)}px ${hexAlpha(accentColor, 0.28 * spotlightMix)}, 0 ${(8 * unit).toFixed(1)}px ${(20 * unit).toFixed(1)}px rgba(0, 0, 0, 0.45), inset 0 1px 0 ${hexAlpha('#ffffff', 0.16)}`
                    : `0 ${(10 * unit).toFixed(1)}px ${(28 * unit).toFixed(1)}px rgba(0, 0, 0, 0.35), inset 0 1px 0 ${hexAlpha('#ffffff', 0.07)}`,
                  opacity,
                  transform: `translateY(${translateY.toFixed(2)}px) scale(${scale.toFixed(4)})`,
                  transformOrigin: 'center center',
                  overflow: 'hidden',
                  boxSizing: 'border-box',
                }}
              >
                {/* Top edge sheen for active spotlight card */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    height: Math.max(2, 3 * unit),
                    width: isActive ? `${(progressFill * 100).toFixed(2)}%` : '0%',
                    background: `linear-gradient(90deg, ${hexAlpha(accentColor, 0.35)}, ${accentColor})`,
                    borderRadius: cardRadius,
                  }}
                />

                <div
                  style={{
                    width: iconBoxSize,
                    height: iconBoxSize,
                    borderRadius: 16 * unit,
                    background: hexAlpha(accentColor, isActive ? 0.28 : 0.14),
                    border: `1px solid ${hexAlpha(accentColor, isActive ? 0.65 : 0.3)}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: 'none',
                  }}
                >
                  <IconGlyph
                    name={item.icon}
                    size={iconBoxSize * 0.52}
                    color={isActive ? textColor : accentColor}
                    strokeWidth={2}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 * unit }}>
                  <div
                    style={{
                      fontFamily: headingFont,
                      fontSize: cardTitleSize,
                      fontWeight: 700,
                      lineHeight: 1.2,
                      letterSpacing: '-0.02em',
                      color: textColor,
                    }}
                  >
                    {item.title}
                  </div>
                  {item.description && (
                    <div
                      style={{
                        fontSize: cardDescSize,
                        fontWeight: 400,
                        lineHeight: 1.45,
                        color: mutedColor,
                      }}
                    >
                      {item.description}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
}
