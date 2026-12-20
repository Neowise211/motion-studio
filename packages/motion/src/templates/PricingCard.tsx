/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-driven lists have stable order */
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { useBundledFont } from './fonts';
import { IconGlyph } from './Icon';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeOutBack = (t: number) => {
  const c = clamp01(t);
  return 1 + 2.5 * (c - 1) ** 3 + 1.5 * (c - 1) ** 2;
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function hexAlpha(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha).toFixed(3)})`;
}

export type PricingTier = {
  name: string;
  price: string;
  period: string;
  badge: string;
  features: string[];
};

const DEFAULT_TIERS =
  'Starter :: $0 :: /mo :: :: 3 projects, 1080p export, Standard templates | Pro :: $24 :: /mo :: Recommended :: Unlimited projects, 4K export, Full template pack, Priority rendering | Team :: $79 :: /mo :: :: Shared workspace, Custom brand kit, Dedicated support';

export function parsePricingTiers(raw: string): PricingTier[] {
  const parsed = raw
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((entry) => {
      const parts = entry.split('::').map((p) => p.trim());
      const featuresRaw = parts[4] ?? '';
      return {
        name: parts[0] || 'Plan',
        price: parts[1] || '$0',
        period: parts[2] ?? '',
        badge: parts[3] ?? '',
        features: featuresRaw
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean)
          .slice(0, 6),
      };
    });
  return parsed.length > 0 ? parsed : parsePricingTiers(DEFAULT_TIERS);
}

export function PricingCard({ frame, width, height, props }: MotionComponentProps) {
  const isPortrait = height > width;
  const unit = isPortrait ? width / 1080 : Math.min(width / 1920, height / 1080);

  const title = str(props.title, 'Simple, transparent pricing');
  const subtitle = str(props.subtitle, 'Start free and scale as your audience grows');
  const tiers = parsePricingTiers(str(props.tiers, DEFAULT_TIERS));
  const highlightIndex = Math.round(num(props.highlightIndex, 1));
  const ctaLabel = str(props.ctaLabel, 'Get started');
  const staggerFrames = Math.max(0, num(props.staggerFrames, 7));
  const checkStagger = Math.max(1, num(props.checkStagger, 4));

  const fontFamily = str(props.fontFamily, 'Plus Jakarta Sans');
  const bodyFont = useBundledFont(fontFamily, 500);
  const headingFont = useBundledFont(fontFamily, 700);

  const bgColor = str(props.bgColor, '#0b0d14');
  const surfaceColor = str(props.surfaceColor, '#131722');
  const textColor = str(props.textColor, '#f8fafc');
  const mutedColor = str(props.mutedColor, '#94a3b8');
  const accentColor = str(props.accentColor, '#38bdf8');
  const accentColor2 = str(props.accentColor2, '#818cf8');
  const showBackground = props.showBackground !== false;

  const headerProgress = easeOutCubic(frame / 16);
  const ringAngle = (120 + frame * 1.8) % 360;
  const glowPulse = 0.28 + Math.sin(frame * 0.08) * 0.07;

  const padX = (isPortrait ? 64 : 112) * unit;
  const padY = (isPortrait ? 88 : 74) * unit;
  const maxWidth = (isPortrait ? 940 : 1680) * unit;
  const cardGap = (isPortrait ? 24 : 34) * unit;
  const cardRadius = 26 * unit;
  const cardPad = (isPortrait ? 28 : 42) * unit;
  const titleSize = (isPortrait ? 58 : 60) * unit;
  const subtitleSize = (isPortrait ? 26 : 25) * unit;
  const priceSize = (isPortrait ? 58 : 74) * unit;
  const nameSize = (isPortrait ? 24 : 26) * unit;
  const featureSize = (isPortrait ? 21 : 22) * unit;

  return (
    <AbsoluteFill
      data-testid="pricing-card"
      data-layout={isPortrait ? 'portrait' : 'landscape'}
      style={{
        background: showBackground
          ? `radial-gradient(ellipse at 50% 24%, ${hexAlpha(accentColor2, 0.2)} 0%, ${bgColor} 58%), radial-gradient(circle at 80% 80%, ${hexAlpha(accentColor, 0.14)} 0%, transparent 50%)`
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
          maxWidth,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: (isPortrait ? 38 : 54) * unit,
        }}
      >
        {(title || subtitle) && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 12 * unit,
              opacity: headerProgress,
              transform: `translateY(${((1 - headerProgress) * 24 * unit).toFixed(2)}px)`,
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
                }}
              >
                {title}
              </div>
            )}
            {subtitle && (
              <div
                style={{
                  fontSize: subtitleSize,
                  color: mutedColor,
                  lineHeight: 1.35,
                  maxWidth: 880 * unit,
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
        )}

        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: isPortrait ? 'column' : 'row',
            alignItems: isPortrait ? 'stretch' : 'center',
            justifyContent: 'center',
            gap: cardGap,
          }}
        >
          {tiers.map((tier, idx) => {
            const isHighlighted = idx === highlightIndex;
            const enterStart = 6 + idx * staggerFrames;
            const rawT = clamp01((frame - enterStart) / 20);
            const enter = easeOutBack(rawT);
            const opacity = clamp01(rawT * 2.4);
            const baseScale = isHighlighted && !isPortrait ? 1.05 : 1;
            const scale = (0.88 + 0.12 * enter) * baseScale;
            const translateY = (1 - enter) * 40 * unit;
            const ringThickness = isHighlighted ? Math.max(2, 3 * unit) : 1;
            const badgeText = tier.badge || (isHighlighted ? 'Recommended' : '');
            const checkBaseStart = enterStart + 10;

            return (
              <div
                key={`${idx}-${tier.name}`}
                data-testid="pricing-tier"
                data-highlighted={isHighlighted ? 'true' : 'false'}
                style={{
                  position: 'relative',
                  flex: isPortrait ? 'none' : 1,
                  minWidth: 0,
                  maxWidth: isPortrait ? '100%' : tiers.length === 1 ? 640 * unit : undefined,
                  padding: ringThickness,
                  borderRadius: cardRadius,
                  background: isHighlighted
                    ? `linear-gradient(${ringAngle.toFixed(1)}deg, ${accentColor}, ${accentColor2}, ${accentColor})`
                    : hexAlpha('#ffffff', 0.12),
                  boxShadow: isHighlighted
                    ? `0 ${(28 * unit).toFixed(1)}px ${(72 * unit).toFixed(1)}px rgba(0, 0, 0, 0.55), 0 0 ${(52 * unit).toFixed(1)}px ${hexAlpha(accentColor, glowPulse)}`
                    : `0 ${(18 * unit).toFixed(1)}px ${(44 * unit).toFixed(1)}px rgba(0, 0, 0, 0.4)`,
                  opacity,
                  transform: `translateY(${translateY.toFixed(2)}px) scale(${scale.toFixed(4)})`,
                  zIndex: isHighlighted ? 2 : 1,
                  boxSizing: 'border-box',
                }}
              >
                {badgeText && (
                  <div
                    style={{
                      position: 'absolute',
                      top: -16 * unit,
                      right: 28 * unit,
                      padding: `${7 * unit}px ${18 * unit}px`,
                      borderRadius: 999,
                      background: `linear-gradient(90deg, ${accentColor}, ${accentColor2})`,
                      color: '#09090b',
                      fontFamily: headingFont,
                      fontSize: (isPortrait ? 16 : 17) * unit,
                      fontWeight: 700,
                      letterSpacing: '0.03em',
                      textTransform: 'uppercase',
                      boxShadow: `0 ${(6 * unit).toFixed(1)}px ${(20 * unit).toFixed(1)}px ${hexAlpha(accentColor, 0.4)}`,
                      zIndex: 3,
                    }}
                  >
                    {badgeText}
                  </div>
                )}

                <div
                  style={{
                    borderRadius: Math.max(8, cardRadius - ringThickness),
                    background: isHighlighted
                      ? `linear-gradient(165deg, ${hexAlpha(accentColor, 0.1)} 0%, ${surfaceColor} 38%, ${surfaceColor} 100%)`
                      : surfaceColor,
                    padding: cardPad,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: (isPortrait ? 16 : 24) * unit,
                    height: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 * unit }}>
                    <div
                      style={{
                        fontFamily: headingFont,
                        fontSize: nameSize,
                        fontWeight: 700,
                        letterSpacing: '-0.01em',
                        color: isHighlighted ? accentColor : textColor,
                      }}
                    >
                      {tier.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 * unit }}>
                      <span
                        style={{
                          fontFamily: headingFont,
                          fontSize: priceSize,
                          fontWeight: 700,
                          lineHeight: 1,
                          letterSpacing: '-0.04em',
                          fontVariantNumeric: 'tabular-nums',
                          color: textColor,
                        }}
                      >
                        {tier.price}
                      </span>
                      {tier.period && (
                        <span
                          style={{
                            fontSize: (isPortrait ? 22 : 24) * unit,
                            fontWeight: 500,
                            color: mutedColor,
                          }}
                        >
                          {tier.period}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      width: '100%',
                      height: 1,
                      background: isHighlighted
                        ? `linear-gradient(90deg, ${hexAlpha(accentColor, 0.45)}, ${hexAlpha(accentColor2, 0.15)})`
                        : hexAlpha('#ffffff', 0.1),
                    }}
                  />

                  <div
                    style={{
                      display: isPortrait && tier.features.length > 3 ? 'grid' : 'flex',
                      gridTemplateColumns:
                        isPortrait && tier.features.length > 3 ? 'repeat(2, minmax(0, 1fr))' : undefined,
                      flexDirection: 'column',
                      gap: (isPortrait ? 11 : 14) * unit,
                      flex: 1,
                    }}
                  >
                    {tier.features.map((feat, fIdx) => {
                      const fProgress = easeOutCubic((frame - (checkBaseStart + fIdx * checkStagger)) / 10);
                      return (
                        <div
                          key={`${fIdx}-${feat}`}
                          data-testid="pricing-feature"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12 * unit,
                            opacity: fProgress,
                            transform: `translateX(${((1 - fProgress) * -14 * unit).toFixed(2)}px)`,
                          }}
                        >
                          <div
                            style={{
                              width: 28 * unit,
                              height: 28 * unit,
                              borderRadius: '50%',
                              background: hexAlpha(
                                isHighlighted ? accentColor : '#cbd5e1',
                                isHighlighted ? 0.2 : 0.12,
                              ),
                              border: `1px solid ${hexAlpha(isHighlighted ? accentColor : '#cbd5e1', isHighlighted ? 0.55 : 0.24)}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flex: 'none',
                              transform: `scale(${(0.5 + 0.5 * easeOutBack(fProgress)).toFixed(3)})`,
                            }}
                          >
                            <IconGlyph
                              name="check"
                              size={16 * unit}
                              color={isHighlighted ? accentColor : textColor}
                              strokeWidth={2.6}
                            />
                          </div>
                          <span
                            style={{
                              fontSize: featureSize,
                              fontWeight: 500,
                              color: textColor,
                              lineHeight: 1.3,
                            }}
                          >
                            {feat}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {ctaLabel && (
                    <div
                      style={{
                        marginTop: 6 * unit,
                        padding: `${(isPortrait ? 14 : 16) * unit}px ${24 * unit}px`,
                        borderRadius: 14 * unit,
                        textAlign: 'center',
                        fontFamily: headingFont,
                        fontSize: (isPortrait ? 20 : 22) * unit,
                        fontWeight: 700,
                        background: isHighlighted
                          ? `linear-gradient(90deg, ${accentColor}, ${accentColor2})`
                          : hexAlpha('#ffffff', 0.07),
                        color: isHighlighted ? '#09090b' : textColor,
                        border: isHighlighted ? 'none' : `1px solid ${hexAlpha('#ffffff', 0.14)}`,
                      }}
                    >
                      {ctaLabel}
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
