/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic chart series order */
import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, mix, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

export type DataPoint = { label: string; value: number };

/** Smooth spring-like overshoot curve in [0, ~1.1] for t in [0, 1]. */
function easeOutBack(t: number): number {
  const x = clamp(t, 0, 1);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

function isLightHex(hex: string): boolean {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0f172a';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

/** Parses comma or pipe separated "Label:Value" pairs safely with zero NaN values. */
export function parseChartData(raw: string): DataPoint[] {
  const parts = raw
    .split(/[,|]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed: DataPoint[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    const colon = part.lastIndexOf(':');
    const label = colon >= 0 ? part.slice(0, colon).trim() || `Item ${i + 1}` : `Item ${i + 1}`;
    const valueText = (colon >= 0 ? part.slice(colon + 1) : part).replace(/[^0-9.-]/g, '');
    const value = Number.parseFloat(valueText);
    if (Number.isFinite(value)) parsed.push({ label, value: Math.max(0, value) });
  }
  return parsed.length > 0
    ? parsed
    : [
        { label: 'Q1', value: 42 },
        { label: 'Q2', value: 68 },
        { label: 'Q3', value: 91 },
        { label: 'Q4', value: 124 },
      ];
}

function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe >= 100 ? `${Math.round(safe)}` : Number.isInteger(safe) ? `${safe}` : `${Math.round(safe)}`;
}

function smoothLinePath(points: { x: number; y: number }[]): string {
  const first = points[0];
  if (!first) return '';
  if (points.length === 1) {
    return `M ${r2(first.x)} ${r2(first.y)}`;
  }
  let d = `M ${r2(first.x)} ${r2(first.y)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (!prev || !curr) continue;
    const mx = r2((prev.x + curr.x) / 2);
    d += ` C ${mx} ${r2(prev.y)}, ${mx} ${r2(curr.y)}, ${r2(curr.x)} ${r2(curr.y)}`;
  }
  return d;
}

export function DataChart({ frame, width: frameWidth, height: frameHeight, props }: MotionComponentProps) {
  const uid = `dc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const family = FONTS.includes(str(props.fontFamily, ''))
    ? str(props.fontFamily, 'Plus Jakarta Sans')
    : 'Plus Jakarta Sans';
  const displayFont = useBundledFont(family, 800);
  const bodyFont = useBundledFont(family, 500);

  const chartType = str(props.chartType, 'bar');
  const points = parseChartData(str(props.data, 'Q1:42, Q2:68, Q3:91, Q4:124'));
  const title = str(props.title, 'Quarterly Growth');
  const subtitle = str(props.subtitle, 'Active workspaces across all regions');
  const accent = str(props.accentColor, '#38bdf8');
  const secondary = str(props.secondaryColor, '#818cf8');
  const bgColor = str(props.bgColor, '#0f172a');
  const textColor = str(props.textColor, '#f8fafc');
  const unit = str(props.unit, 'K');
  const cardW = clamp(num(props.width, 1080), 320, 1800);
  const cardH = clamp(num(props.height, 640), 260, 1600);
  const revealFrames = Math.max(1, num(props.revealFrames, 45));
  const showValues = props.showValues !== false;
  const showGrid = props.showGrid !== false;

  const requestedIdx = Math.round(num(props.highlightIndex, 3));
  let maxIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if ((points[i]?.value ?? 0) > (points[maxIdx]?.value ?? 0)) maxIdx = i;
  }
  const hiIdx = requestedIdx < 0 ? maxIdx : clamp(requestedIdx, 0, points.length - 1);
  const fallbackPoint: DataPoint = points[0] ?? { label: 'Q1', value: 0 };
  const hiPoint: DataPoint = points[hiIdx] ?? fallbackPoint;
  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const totalVal = Math.max(
    1,
    points.reduce((sum, p) => sum + p.value, 0),
  );

  const light = isLightHex(bgColor);
  const muted = hexToRgba(textColor, light ? 0.6 : 0.62);
  const gridColor = light ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.09)';
  const borderColor = light ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.14)';
  const chipBg = hexToRgba(accent, light ? 0.12 : 0.18);

  const fitScale = Math.min(1, (frameWidth * 0.9) / cardW, (frameHeight * 0.88) / cardH);
  const cardEnter = easeOutCubic(windowProgress(frame, 0, Math.min(18, revealFrames)));
  const globalP = easeOutCubic(windowProgress(frame, 0, revealFrames));
  const pad = r2(clamp(cardW * 0.05, 28, 56));
  const headerH = subtitle ? 104 : 74;
  const plotW = Math.max(160, cardW - pad * 2);
  const plotH = Math.max(140, cardH - pad * 2 - headerH);

  const staggerT = (idx: number) => {
    const step = points.length > 1 ? 0.42 / (points.length - 1) : 0;
    const start = revealFrames * step * idx;
    const span = Math.max(6, revealFrames * 0.58);
    return windowProgress(frame, start, span);
  };

  const firstVal = points[0]?.value ?? 0;
  const deltaPct = firstVal > 0 ? Math.round(((hiPoint.value - firstVal) / firstVal) * 100) : 0;
  const deltaText = `${deltaPct >= 0 ? '+' : ''}${deltaPct}%`;

  const renderBar = () => {
    const topPad = showValues ? 58 : 24;
    const bottomPad = 48;
    const innerH = Math.max(60, plotH - topPad - bottomPad);
    const slotW = plotW / points.length;
    const barW = r2(clamp(slotW * 0.58, 18, 118));
    const gridLines = [0, 0.25, 0.5, 0.75, 1];
    return (
      <svg
        width={plotW}
        height={plotH}
        viewBox={`0 0 ${plotW} ${plotH}`}
        role="img"
        aria-label={`${title} bar chart`}
        style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}
      >
        <defs>
          <linearGradient id={`${uid}hi`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} />
            <stop offset="100%" stopColor={secondary} />
          </linearGradient>
          <linearGradient id={`${uid}bar`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={hexToRgba(textColor, light ? 0.28 : 0.34)} />
            <stop offset="100%" stopColor={hexToRgba(textColor, light ? 0.08 : 0.1)} />
          </linearGradient>
        </defs>

        {showGrid
          ? gridLines.map((g, i) => {
              const y = r2(topPad + innerH * (1 - g));
              return (
                <line
                  key={i}
                  x1={0}
                  y1={y}
                  x2={plotW}
                  y2={y}
                  stroke={gridColor}
                  strokeWidth={1.5}
                  strokeDasharray={g === 0 ? undefined : '6 6'}
                />
              );
            })
          : null}

        {points.map((pt, i) => {
          const rawT = staggerT(i);
          const spring = Math.max(0, easeOutBack(rawT));
          const eased = easeOutCubic(rawT);
          const h = r2(clamp((pt.value / maxVal) * innerH * spring, 0, innerH + 22));
          const x = r2(slotW * i + (slotW - barW) / 2);
          const y = r2(topPad + innerH - h);
          const isHi = i === hiIdx;
          const displayVal = `${formatNumber(pt.value * eased)}${unit}`;
          return (
            <g key={i}>
              {isHi && eased > 0.05 ? (
                <rect
                  x={r2(x - 6)}
                  y={r2(y - 4)}
                  width={r2(barW + 12)}
                  height={r2(Math.max(4, h + 4))}
                  rx={r2(Math.min(18, barW * 0.24))}
                  fill={accent}
                  opacity={r2(0.18 * eased)}
                />
              ) : null}
              <rect
                x={x}
                y={y}
                width={barW}
                height={r2(Math.max(0, h))}
                rx={r2(Math.min(16, barW * 0.22))}
                fill={isHi ? `url(#${uid}hi)` : `url(#${uid}bar)`}
              />
              {showValues ? (
                isHi ? (
                  <g opacity={r2(clamp(eased * 1.3, 0, 1))}>
                    <rect
                      x={r2(x + barW / 2 - 44)}
                      y={r2(Math.max(0, y - 42))}
                      width={88}
                      height={30}
                      rx={15}
                      fill={accent}
                    />
                    <text
                      x={r2(x + barW / 2)}
                      y={r2(Math.max(20, y - 22))}
                      textAnchor="middle"
                      fontFamily={displayFont}
                      fontWeight={800}
                      fontSize={16}
                      fill="#0f172a"
                    >
                      {displayVal}
                    </text>
                  </g>
                ) : (
                  <text
                    x={r2(x + barW / 2)}
                    y={r2(Math.max(20, y - 14))}
                    textAnchor="middle"
                    fontFamily={displayFont}
                    fontWeight={700}
                    fontSize={20}
                    fill={muted}
                    opacity={r2(clamp(eased * 1.4, 0, 1))}
                  >
                    {displayVal}
                  </text>
                )
              ) : null}
              <text
                x={r2(x + barW / 2)}
                y={r2(topPad + innerH + 34)}
                textAnchor="middle"
                fontFamily={bodyFont}
                fontWeight={isHi ? 700 : 500}
                fontSize={22}
                fill={isHi ? textColor : muted}
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  const renderLine = () => {
    const leftPad = 24;
    const rightPad = 24;
    const topPad = 62;
    const bottomPad = 50;
    const innerW = Math.max(80, plotW - leftPad - rightPad);
    const innerH = Math.max(60, plotH - topPad - bottomPad);
    const coords = points.map((pt, i) => ({
      x: r2(leftPad + (points.length === 1 ? innerW / 2 : (innerW * i) / (points.length - 1))),
      y: r2(topPad + innerH * (1 - pt.value / maxVal)),
      label: pt.label,
      value: pt.value,
    }));
    const lineD = smoothLinePath(coords);
    const first = coords[0] ?? { x: leftPad, y: topPad + innerH, label: '', value: 0 };
    const last = coords[coords.length - 1] ?? first;
    const areaD = `${lineD} L ${r2(last.x)} ${r2(topPad + innerH)} L ${r2(first.x)} ${r2(topPad + innerH)} Z`;
    const revealW = r2(plotW * globalP);
    const hiCoord = coords[hiIdx] ?? first;
    const gridLines = [0, 0.25, 0.5, 0.75, 1];

    return (
      <svg
        width={plotW}
        height={plotH}
        viewBox={`0 0 ${plotW} ${plotH}`}
        role="img"
        aria-label={`${title} line chart`}
        style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}
      >
        <defs>
          <linearGradient id={`${uid}line`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={secondary} />
            <stop offset="100%" stopColor={accent} />
          </linearGradient>
          <linearGradient id={`${uid}area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={light ? 0.28 : 0.36} />
            <stop offset="100%" stopColor={accent} stopOpacity={0} />
          </linearGradient>
          <clipPath id={`${uid}clip`}>
            <rect x={0} y={0} width={revealW} height={plotH} />
          </clipPath>
        </defs>

        {showGrid
          ? gridLines.map((g, i) => (
              <line
                key={i}
                x1={0}
                y1={r2(topPad + innerH * (1 - g))}
                x2={plotW}
                y2={r2(topPad + innerH * (1 - g))}
                stroke={gridColor}
                strokeWidth={1.5}
                strokeDasharray={g === 0 ? undefined : '6 6'}
              />
            ))
          : null}

        <g clipPath={`url(#${uid}clip)`}>
          <path d={areaD} fill={`url(#${uid}area)`} />
          <path
            d={lineD}
            fill="none"
            stroke={`url(#${uid}line)`}
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {coords.map((c, i) => {
          const isHi = i === hiIdx;
          const ptP = Math.max(0, easeOutBack(staggerT(i)));
          const r = r2((isHi ? 11 : 6.5) * ptP);
          return (
            <g key={i}>
              {isHi && ptP > 0.1 ? (
                <>
                  <circle cx={c.x} cy={c.y} r={r2(24 * ptP)} fill={accent} opacity={0.2} />
                  <line
                    x1={c.x}
                    y1={c.y}
                    x2={c.x}
                    y2={r2(topPad + innerH)}
                    stroke={accent}
                    strokeOpacity={0.35}
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                  />
                </>
              ) : null}
              <circle
                cx={c.x}
                cy={c.y}
                r={r}
                fill={isHi ? accent : bgColor}
                stroke={accent}
                strokeWidth={3.5}
              />
              <text
                x={c.x}
                y={r2(topPad + innerH + 34)}
                textAnchor="middle"
                fontFamily={bodyFont}
                fontWeight={isHi ? 700 : 500}
                fontSize={21}
                fill={isHi ? textColor : muted}
              >
                {c.label}
              </text>
            </g>
          );
        })}

        {showValues ? (
          <g opacity={r2(clamp((globalP - 0.15) * 1.4, 0, 1))}>
            <rect
              x={r2(clamp(hiCoord.x - 52, 0, plotW - 104))}
              y={r2(Math.max(4, hiCoord.y - 54))}
              width={104}
              height={34}
              rx={17}
              fill={accent}
            />
            <text
              x={r2(clamp(hiCoord.x, 52, plotW - 52))}
              y={r2(Math.max(26, hiCoord.y - 31))}
              textAnchor="middle"
              fontFamily={displayFont}
              fontWeight={800}
              fontSize={18}
              fill="#0f172a"
            >
              {`${formatNumber(hiCoord.value * globalP)}${unit}`}
            </text>
          </g>
        ) : null}
      </svg>
    );
  };

  const renderDonut = () => {
    const stacked = plotW < 620;
    const size = r2(Math.min(stacked ? plotW * 0.56 : plotW * 0.44, plotH * 0.92));
    const cx = r2(size / 2);
    const cy = r2(size / 2);
    const strokeW = r2(clamp(size * 0.15, 22, 46));
    const r = r2(Math.max(20, (size - strokeW) / 2 - 6));
    const circumference = 2 * Math.PI * r;
    const palette = [
      accent,
      secondary,
      mix(accent, '#34d399', 0.55),
      mix(secondary, '#f472b6', 0.5),
      mix(accent, textColor, 0.35),
    ];

    let cumulative = 0;
    const segments = points.map((pt, i) => {
      const share = pt.value / totalVal;
      const startFrac = cumulative;
      cumulative += share;
      return { pt, share, startFrac, color: palette[i % palette.length] ?? accent };
    });

    const hiPct = Math.round((hiPoint.value / totalVal) * 100 * globalP);
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: stacked ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: 'space-around',
          gap: 32,
          width: '100%',
          height: '100%',
        }}
      >
        <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            role="img"
            aria-label={`${title} donut chart`}
          >
            <circle cx={cx} cy={cy} r={r} fill="none" stroke={gridColor} strokeWidth={strokeW} />
            {segments.map((seg, i) => {
              const isHi = i === hiIdx;
              const segLen = r2(Math.max(0, seg.share * circumference * globalP - 4));
              const dashOffset = r2(-seg.startFrac * circumference);
              return (
                <circle
                  key={i}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={r2(isHi ? strokeW * 1.12 : strokeW)}
                  strokeDasharray={`${segLen} ${r2(circumference)}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              );
            })}
          </svg>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 800,
                fontSize: r2(size * 0.2),
                color: textColor,
                lineHeight: 1,
              }}
            >
              {`${hiPct}%`}
            </div>
            <div
              style={{
                fontFamily: bodyFont,
                fontWeight: 600,
                fontSize: r2(clamp(size * 0.068, 14, 22)),
                color: muted,
                marginTop: 6,
              }}
            >
              {hiPoint.label}
            </div>
          </div>
        </div>

        <div
          style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minWidth: 200, maxWidth: 420 }}
        >
          {segments.map((seg, i) => {
            const isHi = i === hiIdx;
            return (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: 16,
                  background: isHi ? chipBg : 'transparent',
                  border: `1px solid ${isHi ? hexToRgba(accent, 0.38) : borderColor}`,
                  opacity: r2(clamp(easeOutCubic(staggerT(i)) * 1.4, 0.2, 1)),
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ width: 14, height: 14, borderRadius: '50%', background: seg.color }} />
                  <span
                    style={{
                      fontFamily: bodyFont,
                      fontWeight: isHi ? 700 : 500,
                      fontSize: 22,
                      color: textColor,
                    }}
                  >
                    {seg.pt.label}
                  </span>
                </div>
                {showValues ? (
                  <span
                    style={{
                      fontFamily: displayFont,
                      fontWeight: 800,
                      fontSize: 22,
                      color: isHi ? accent : muted,
                    }}
                  >
                    {`${formatNumber(seg.pt.value * globalP)}${unit}`}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderKpi = () => {
    const heroNum = formatNumber(hiPoint.value * globalP);
    const sparkW = plotW;
    const sparkH = Math.max(90, plotH * 0.36);
    const coords = points.map((pt, i) => ({
      x: r2(12 + (points.length === 1 ? (sparkW - 24) / 2 : ((sparkW - 24) * i) / (points.length - 1))),
      y: r2(18 + (sparkH - 36) * (1 - pt.value / maxVal)),
    }));
    const lineD = smoothLinePath(coords);
    const first = coords[0] ?? { x: 12, y: sparkH };
    const last = coords[coords.length - 1] ?? first;
    const areaD = `${lineD} L ${r2(last.x)} ${r2(sparkH)} L ${r2(first.x)} ${r2(sparkH)} Z`;
    const active = coords[hiIdx] ?? last;
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: '100%',
          height: '100%',
          gap: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span
              style={{
                fontFamily: displayFont,
                fontWeight: 800,
                fontSize: r2(clamp(plotH * 0.34, 68, 152)),
                lineHeight: 0.95,
                letterSpacing: '-0.04em',
                color: textColor,
              }}
            >
              {heroNum}
            </span>
            <span
              style={{
                fontFamily: displayFont,
                fontWeight: 800,
                fontSize: r2(clamp(plotH * 0.14, 28, 62)),
                color: accent,
              }}
            >
              {unit}
            </span>
          </div>
          <div
            style={{
              padding: '10px 22px',
              borderRadius: 999,
              background: chipBg,
              border: `1.5px solid ${hexToRgba(accent, 0.45)}`,
              fontFamily: displayFont,
              fontWeight: 800,
              fontSize: 24,
              color: accent,
            }}
          >
            {`${deltaText} vs ${points[0]?.label ?? 'start'}`}
          </div>
        </div>

        <svg
          width={sparkW}
          height={sparkH}
          viewBox={`0 0 ${sparkW} ${sparkH}`}
          role="img"
          aria-label={`${title} sparkline`}
          style={{ width: '100%', display: 'block' }}
        >
          <defs>
            <linearGradient id={`${uid}ka`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.34} />
              <stop offset="100%" stopColor={accent} stopOpacity={0} />
            </linearGradient>
            <clipPath id={`${uid}kc`}>
              <rect x={0} y={0} width={r2(sparkW * globalP)} height={sparkH} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${uid}kc)`}>
            <path d={areaD} fill={`url(#${uid}ka)`} />
            <path d={lineD} fill="none" stroke={accent} strokeWidth={5} strokeLinecap="round" />
          </g>
          <circle cx={active.x} cy={active.y} r={r2(11 * easeOutBack(globalP))} fill={accent} />
        </svg>

        {showValues ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.min(points.length, 6)}, minmax(0, 1fr))`,
              gap: 14,
            }}
          >
            {points.slice(0, 6).map((pt, i) => {
              const isHi = i === hiIdx;
              return (
                <div
                  key={i}
                  style={{
                    padding: '14px 18px',
                    borderRadius: 16,
                    background: isHi ? chipBg : hexToRgba(textColor, light ? 0.04 : 0.05),
                    border: `1px solid ${isHi ? hexToRgba(accent, 0.45) : borderColor}`,
                    opacity: r2(clamp(easeOutCubic(staggerT(i)) * 1.3, 0.15, 1)),
                  }}
                >
                  <div style={{ fontFamily: bodyFont, fontSize: 16, fontWeight: 600, color: muted }}>
                    {pt.label}
                  </div>
                  <div
                    style={{
                      fontFamily: displayFont,
                      fontSize: 28,
                      fontWeight: 800,
                      color: isHi ? accent : textColor,
                      marginTop: 4,
                    }}
                  >
                    {`${formatNumber(pt.value * globalP)}${unit}`}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div
      data-template="dataChart"
      data-chart-type={chartType}
      style={{
        position: 'absolute',
        left: r2(frameWidth / 2 + num(props.x, 0)),
        top: r2(frameHeight / 2 + num(props.y, 0)),
        translate: '-50% -50%',
        width: r2(cardW),
        height: r2(cardH),
        boxSizing: 'border-box',
        borderRadius: 32,
        padding: pad,
        background: bgColor,
        border: `1.5px solid ${borderColor}`,
        boxShadow: light
          ? '0 28px 68px rgba(15, 23, 42, 0.14), 0 4px 16px rgba(15, 23, 42, 0.06)'
          : '0 32px 84px rgba(2, 6, 23, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
        transform: `scale(${r2(fitScale * (0.94 + 0.06 * cardEnter))}) translateY(${r2((1 - cardEnter) * 24)}px)`,
        transformOrigin: 'center',
        opacity: r2(clamp(cardEnter * 1.25, 0, 1)),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {/* Top gradient hairline */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: 5,
          background: `linear-gradient(90deg, ${accent}, ${secondary})`,
        }}
      />

      {/* Card header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 20,
          height: headerH,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontFamily: displayFont,
              fontWeight: 800,
              fontSize: r2(clamp(cardW * 0.036, 26, 44)),
              letterSpacing: '-0.025em',
              color: textColor,
              lineHeight: 1.12,
            }}
          >
            {title}
          </div>
          {subtitle ? (
            <div
              style={{
                fontFamily: bodyFont,
                fontWeight: 500,
                fontSize: r2(clamp(cardW * 0.02, 16, 23)),
                color: muted,
                marginTop: 8,
              }}
            >
              {subtitle}
            </div>
          ) : null}
        </div>
        {chartType !== 'kpi' ? (
          <div
            style={{
              flexShrink: 0,
              padding: '8px 18px',
              borderRadius: 999,
              background: chipBg,
              border: `1px solid ${hexToRgba(accent, 0.4)}`,
              fontFamily: displayFont,
              fontWeight: 800,
              fontSize: 20,
              color: accent,
            }}
          >
            {`${hiPoint.label} · ${formatNumber(hiPoint.value * globalP)}${unit}`}
          </div>
        ) : null}
      </div>

      {/* Chart viewport */}
      <div style={{ position: 'relative', width: '100%', height: plotH }}>
        {chartType === 'line'
          ? renderLine()
          : chartType === 'donut'
            ? renderDonut()
            : chartType === 'kpi'
              ? renderKpi()
              : renderBar()}
      </div>
    </div>
  );
}
