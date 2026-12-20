/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];

export type ComparisonCellKind = 'yes' | 'no' | 'text';

export type ComparisonRow = {
  feature: string;
  left: string;
  leftKind: ComparisonCellKind;
  right: string;
  rightKind: ComparisonCellKind;
};

/** Back-overshoot easing for crisp glyph pops. */
function easeOutBack(t: number): number {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const n = Number.parseInt(clean.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

export function classifyCellValue(value: string): ComparisonCellKind {
  const v = value.trim().toLowerCase();
  if (v === 'yes' || v === 'true' || v === 'check' || v === '✓' || v === 'y') return 'yes';
  if (v === 'no' || v === 'false' || v === 'cross' || v === '✗' || v === '✕' || v === 'x' || v === 'n') {
    return 'no';
  }
  return 'text';
}

export function parseComparisonRows(raw: string): ComparisonRow[] {
  return raw
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((entry) => {
      const parts = entry.split('::').map((p) => p.trim());
      const feature = parts[0] || 'Feature';
      const left = parts[1] ?? '';
      const right = parts[2] ?? '';
      return {
        feature,
        left,
        leftKind: classifyCellValue(left),
        right,
        rightKind: classifyCellValue(right),
      };
    });
}

function CellGlyph({
  kind,
  value,
  progress,
  size,
  positiveColor,
  negativeColor,
  textColor,
  isWinner,
}: {
  kind: ComparisonCellKind;
  value: string;
  progress: number;
  size: number;
  positiveColor: string;
  negativeColor: string;
  textColor: string;
  isWinner: boolean;
}) {
  const pop = progress > 0 ? easeOutBack(progress) : 0;
  const draw = easeOutCubic(clamp((progress - 0.15) / 0.85, 0, 1));
  const strokeDashoffset = r2(1 - draw);

  if (kind === 'yes') {
    return (
      <div
        data-testid="comparison-glyph-yes"
        style={{
          width: r2(size),
          height: r2(size),
          borderRadius: '9999px',
          background: hexToRgba(positiveColor, isWinner ? 0.22 : 0.14),
          border: `1.5px solid ${hexToRgba(positiveColor, isWinner ? 0.72 : 0.45)}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `scale(${r2(pop)})`,
          opacity: r2(clamp(progress * 2.2, 0, 1)),
        }}
      >
        <svg width={r2(size * 0.56)} height={r2(size * 0.56)} viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M5 12.5 L10 17.5 L19 7"
            fill="none"
            stroke={positiveColor}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={strokeDashoffset}
          />
        </svg>
      </div>
    );
  }

  if (kind === 'no') {
    return (
      <div
        data-testid="comparison-glyph-no"
        style={{
          width: r2(size),
          height: r2(size),
          borderRadius: '9999px',
          background: hexToRgba(negativeColor, 0.14),
          border: `1.5px solid ${hexToRgba(negativeColor, 0.45)}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `scale(${r2(pop)})`,
          opacity: r2(clamp(progress * 2.2, 0, 1)),
        }}
      >
        <svg width={r2(size * 0.5)} height={r2(size * 0.5)} viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5"
            fill="none"
            stroke={negativeColor}
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={strokeDashoffset}
          />
        </svg>
      </div>
    );
  }

  return (
    <span
      data-testid="comparison-cell-text"
      style={{
        color: textColor,
        fontWeight: isWinner ? 700 : 500,
        opacity: r2(clamp(progress * 1.4, 0, 1)),
        transform: `translateY(${r2((1 - easeOutCubic(progress)) * 6)}px)`,
        display: 'inline-block',
        textAlign: 'center',
      }}
    >
      {value || '—'}
    </span>
  );
}

export function ComparisonTable({ frame, width, height, props }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1920);
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1080);
  const isPortrait = safeHeight > safeWidth;
  const unit = Math.min(safeWidth, safeHeight) / 1080;
  const scale = clamp(Number(props.scale ?? 1) || 1, 0.5, 1.5);

  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Plus Jakarta Sans';
  const stack = useBundledFont(family, 600);

  const bgColor = String(props.bgColor ?? '#0f1117');
  const surfaceColor = String(props.surfaceColor ?? '#171b26');
  const textColor = String(props.textColor ?? '#f4f5f7');
  const mutedColor = String(props.mutedColor ?? '#94a3b8');
  const accentColor = String(props.accentColor ?? '#38bdf8');
  const positiveColor = String(props.positiveColor ?? '#22c55e');
  const negativeColor = String(props.negativeColor ?? '#f43f5e');

  const title = String(props.title ?? 'Feature Comparison');
  const subtitle = String(props.subtitle ?? '');
  const leftTitle = String(props.leftTitle ?? 'Standard');
  const rightTitle = String(props.rightTitle ?? 'Studio');
  const winner = String(props.winner ?? 'right');
  const winnerBadge = String(props.winnerBadge ?? 'Recommended');
  const rows = parseComparisonRows(String(props.rows ?? ''));

  const startFrame = Number(props.startFrame ?? 0) || 0;
  const stagger = Math.max(1, Number(props.staggerFrames ?? 8) || 8);

  const headerT = easeOutCubic(windowProgress(frame, startFrame, 18));
  const cardT = easeOutCubic(windowProgress(frame, startFrame + 4, 20));
  const glowPulse = 0.5 + 0.5 * Math.sin((frame - startFrame) * 0.08);
  const winnerGlowOpacity = r2((0.12 + 0.06 * glowPulse) * cardT);

  const containerW = r2(isPortrait ? Math.min(safeWidth * 0.9, 980) : Math.min(safeWidth * 0.82, 1380));
  const padX = r2((isPortrait ? 30 : 48) * unit);
  const padY = r2((isPortrait ? 32 : 34) * unit);
  const titleSize = r2((isPortrait ? 58 : 54) * unit);
  const subtitleSize = r2((isPortrait ? 26 : 24) * unit);
  const colHeaderSize = r2((isPortrait ? 30 : 28) * unit);
  const rowFontSize = r2((isPortrait ? 27 : 26) * unit);
  const glyphSize = r2((isPortrait ? 44 : 42) * unit);
  const rowHeight = r2((isPortrait ? 96 : 84) * unit);
  const badgeSize = r2((isPortrait ? 18 : 16) * unit);
  const cardRadius = r2(28 * unit);

  const leftIsWinner = winner === 'left';
  const rightIsWinner = winner === 'right';
  const colTemplate = isPortrait ? '1.35fr 0.82fr 0.82fr' : '1.9fr 1fr 1fr';

  return (
    <div
      data-template="comparisonTable"
      data-testid="comparison-table"
      data-orientation={isPortrait ? 'vertical' : 'horizontal'}
      style={{
        position: 'absolute',
        inset: 0,
        width: safeWidth,
        height: safeHeight,
        background: `radial-gradient(ellipse 80% 60% at 50% 18%, ${hexToRgba(accentColor, 0.14)}, ${bgColor} 72%)`,
        fontFamily: stack,
        color: textColor,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: containerW,
          transform: `scale(${r2(scale)})`,
          transformOrigin: 'center',
          display: 'flex',
          flexDirection: 'column',
          gap: r2((isPortrait ? 36 : 32) * unit),
        }}
      >
        {/* Editorial header */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: isPortrait ? 'center' : 'flex-start',
            textAlign: isPortrait ? 'center' : 'left',
            gap: r2(10 * unit),
            opacity: r2(headerT),
            transform: `translateY(${r2((1 - headerT) * 20)}px)`,
          }}
        >
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 800,
              letterSpacing: '-0.025em',
              lineHeight: 1.08,
            }}
          >
            {title}
          </div>
          {subtitle ? (
            <div
              style={{
                fontSize: subtitleSize,
                fontWeight: 500,
                color: mutedColor,
                lineHeight: 1.35,
              }}
            >
              {subtitle}
            </div>
          ) : null}
        </div>

        {/* Comparison matrix card */}
        <div
          style={{
            position: 'relative',
            background: surfaceColor,
            borderRadius: cardRadius,
            border: `1px solid ${hexToRgba(textColor, 0.09)}`,
            boxShadow: `0 ${r2(28 * unit)}px ${r2(72 * unit)}px rgba(0, 0, 0, 0.45)`,
            padding: `${padY}px ${padX}px`,
            overflow: 'hidden',
            opacity: r2(cardT),
            transform: `translateY(${r2((1 - cardT) * 24)}px)`,
          }}
        >
          {/* Winning column glowing backdrop */}
          {winner !== 'none' ? (
            <div
              data-testid="comparison-winner-glow"
              style={{
                position: 'absolute',
                top: r2(12 * unit),
                bottom: r2(12 * unit),
                left: leftIsWinner
                  ? isPortrait
                    ? `calc(${padX}px + (100% - ${padX * 2}px) * 1.35 / 2.99)`
                    : `calc(${padX}px + (100% - ${padX * 2}px) * 1.9 / 3.9)`
                  : isPortrait
                    ? `calc(${padX}px + (100% - ${padX * 2}px) * 2.17 / 2.99)`
                    : `calc(${padX}px + (100% - ${padX * 2}px) * 2.9 / 3.9)`,
                width: isPortrait
                  ? `calc((100% - ${padX * 2}px) * 0.82 / 2.99)`
                  : `calc((100% - ${padX * 2}px) * 1 / 3.9)`,
                borderRadius: r2(18 * unit),
                background: `linear-gradient(180deg, ${hexToRgba(accentColor, winnerGlowOpacity + 0.08)} 0%, ${hexToRgba(accentColor, winnerGlowOpacity * 0.45)} 100%)`,
                border: `1.5px solid ${hexToRgba(accentColor, r2((0.42 + 0.16 * glowPulse) * cardT))}`,
                boxShadow: `0 0 ${r2(44 * unit)}px ${hexToRgba(accentColor, r2(0.22 * cardT))}`,
                pointerEvents: 'none',
              }}
            />
          ) : null}

          {/* Subtle top accent sheen line */}
          <svg
            aria-hidden="true"
            width="100%"
            height={3}
            viewBox="0 0 100 3"
            preserveAspectRatio="none"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, pointerEvents: 'none' }}
          >
            <defs>
              <linearGradient id={`cmp-sheen-${uid}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={accentColor} stopOpacity={0} />
                <stop offset="50%" stopColor={accentColor} stopOpacity={0.75} />
                <stop offset="100%" stopColor={accentColor} stopOpacity={0} />
              </linearGradient>
            </defs>
            <rect x={0} y={0} width={100} height={3} fill={`url(#cmp-sheen-${uid})`} />
          </svg>

          {/* Header row */}
          <div
            style={{
              position: 'relative',
              display: 'grid',
              gridTemplateColumns: colTemplate,
              alignItems: 'end',
              paddingBottom: r2(22 * unit),
              borderBottom: `1px solid ${hexToRgba(textColor, 0.1)}`,
              marginBottom: r2(6 * unit),
            }}
          >
            <div
              style={{
                fontSize: r2(badgeSize + 2),
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                color: mutedColor,
                paddingLeft: r2(10 * unit),
              }}
            >
              Feature
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: r2(8 * unit),
              }}
            >
              {leftIsWinner && winnerBadge ? (
                <span
                  data-testid="comparison-winner-badge"
                  style={{
                    fontSize: badgeSize,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: bgColor,
                    background: accentColor,
                    borderRadius: '9999px',
                    padding: `${r2(4 * unit)}px ${r2(12 * unit)}px`,
                    lineHeight: 1.2,
                  }}
                >
                  {winnerBadge}
                </span>
              ) : null}
              <span
                style={{
                  fontSize: colHeaderSize,
                  fontWeight: leftIsWinner ? 800 : 600,
                  color: leftIsWinner ? accentColor : mutedColor,
                  textAlign: 'center',
                }}
              >
                {leftTitle}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: r2(8 * unit),
              }}
            >
              {rightIsWinner && winnerBadge ? (
                <span
                  data-testid="comparison-winner-badge"
                  style={{
                    fontSize: badgeSize,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: bgColor,
                    background: accentColor,
                    borderRadius: '9999px',
                    padding: `${r2(4 * unit)}px ${r2(12 * unit)}px`,
                    lineHeight: 1.2,
                  }}
                >
                  {winnerBadge}
                </span>
              ) : null}
              <span
                style={{
                  fontSize: colHeaderSize,
                  fontWeight: rightIsWinner ? 800 : 600,
                  color: rightIsWinner ? accentColor : mutedColor,
                  textAlign: 'center',
                }}
              >
                {rightTitle}
              </span>
            </div>
          </div>

          {/* Data rows */}
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column' }}>
            {rows.length === 0 ? (
              <div
                style={{
                  height: rowHeight,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: mutedColor,
                  fontSize: rowFontSize,
                }}
              >
                Add rows using &ldquo;Feature :: yes :: no&rdquo;
              </div>
            ) : (
              rows.map((row, idx) => {
                const rowStart = startFrame + 14 + idx * stagger;
                const rowT = easeOutCubic(windowProgress(frame, rowStart, 16));
                const glyphT = windowProgress(frame, rowStart + 6, 14);
                const slideX = r2((1 - rowT) * -36 * unit);
                const isLast = idx === rows.length - 1;
                return (
                  <div
                    key={idx}
                    data-testid="comparison-row"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: colTemplate,
                      alignItems: 'center',
                      minHeight: rowHeight,
                      borderBottom: isLast ? 'none' : `1px solid ${hexToRgba(textColor, 0.07)}`,
                      opacity: r2(rowT),
                      transform: `translateX(${slideX}px)`,
                      padding: `${r2(10 * unit)}px 0`,
                    }}
                  >
                    <div
                      style={{
                        fontSize: rowFontSize,
                        fontWeight: 600,
                        color: textColor,
                        paddingLeft: r2(10 * unit),
                        paddingRight: r2(16 * unit),
                        lineHeight: 1.25,
                      }}
                    >
                      {row.feature}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: r2(rowFontSize * 0.92),
                      }}
                    >
                      <CellGlyph
                        kind={row.leftKind}
                        value={row.left}
                        progress={glyphT}
                        size={glyphSize}
                        positiveColor={positiveColor}
                        negativeColor={negativeColor}
                        textColor={leftIsWinner ? textColor : mutedColor}
                        isWinner={leftIsWinner}
                      />
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: r2(rowFontSize * 0.92),
                      }}
                    >
                      <CellGlyph
                        kind={row.rightKind}
                        value={row.right}
                        progress={glyphT}
                        size={glyphSize}
                        positiveColor={positiveColor}
                        negativeColor={negativeColor}
                        textColor={rightIsWinner ? textColor : mutedColor}
                        isWinner={rightIsWinner}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
