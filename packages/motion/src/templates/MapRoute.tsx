/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic grid dots and radar rings have stable order */
import { useId, useMemo } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, r2, windowProgress } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38bdf8';
  const n = Number.parseInt(clean.slice(1, 7), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${r2(clamp(alpha, 0, 1))})`;
}

// Stylized abstract continental clusters in normalized [0..100] x [0..100] map coordinates.
// Pure geometry — no external map files or copyrighted assets.
const LAND_BLOBS: readonly [cx: number, cy: number, rx: number, ry: number][] = [
  // Western north
  [18, 30, 11, 13],
  [24, 38, 7, 8],
  [13, 22, 6, 5],
  // Western south
  [28, 63, 7, 14],
  [31, 56, 5, 7],
  // Center north
  [50, 28, 9, 9],
  [54, 21, 7, 5],
  // Center south
  [52, 54, 8, 15],
  [48, 44, 7, 7],
  // Eastern main
  [71, 31, 16, 12],
  [66, 40, 10, 8],
  [78, 44, 7, 9],
  // Far southeast
  [82, 70, 7, 6],
  // Northern island
  [37, 15, 5, 4],
];

function isLandDot(px: number, py: number): boolean {
  for (const [cx, cy, rx, ry] of LAND_BLOBS) {
    const dx = (px - cx) / rx;
    const dy = (py - cy) / ry;
    if (dx * dx + dy * dy <= 1) return true;
  }
  return false;
}

export type Point2D = { x: number; y: number };

export function routeBezierControl(from: Point2D, to: Point2D, liftPx: number): Point2D {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  return { x: r2(mx), y: r2(my - Math.abs(liftPx)) };
}

export function quadPoint(p0: Point2D, p1: Point2D, p2: Point2D, t: number): Point2D {
  const u = clamp(t, 0, 1);
  const inv = 1 - u;
  return {
    x: r2(inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x),
    y: r2(inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y),
  };
}

export function quadTangentAngle(p0: Point2D, p1: Point2D, p2: Point2D, t: number): number {
  const u = clamp(t, 0, 1);
  const dx = 2 * (1 - u) * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
  const dy = 2 * (1 - u) * (p1.y - p0.y) + 2 * u * (p2.y - p1.y);
  if (dx === 0 && dy === 0) return 0;
  return r2((Math.atan2(dy, dx) * 180) / Math.PI);
}

type GridDot = { x: number; y: number; land: boolean };

const MAP_VB_W = 1200;
const MAP_VB_H = 620;

export function MapRoute({ frame, width, height, props }: MotionComponentProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1920);
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1080);
  const isPortrait = safeHeight > safeWidth;
  const unit = Math.min(safeWidth, safeHeight) / 1080;

  const family = FONTS.includes(String(props.fontFamily)) ? String(props.fontFamily) : 'Inter';
  const stack = useBundledFont(family, 600);

  const title = String(props.title ?? 'Global Relay Path');
  const subtitle = String(props.subtitle ?? '');
  const fromLabel = String(props.fromLabel ?? 'WEST HUB');
  const toLabel = String(props.toLabel ?? 'EAST HUB');
  const distanceLabel = String(props.distanceLabel ?? '');

  const fromX = clamp(Number(props.fromX ?? 22), 5, 95);
  const fromY = clamp(Number(props.fromY ?? 44), 10, 90);
  const toX = clamp(Number(props.toX ?? 76), 5, 95);
  const toY = clamp(Number(props.toY ?? 36), 10, 90);
  const arcLift = clamp(Number(props.arcLift ?? 22), 0, 45);
  const markerKind = String(props.marker ?? 'plane') === 'pulse' ? 'pulse' : 'plane';

  const bgColor = String(props.bgColor ?? '#090d16');
  const dotColor = String(props.dotColor ?? '#1e293b');
  const landDotColor = String(props.landDotColor ?? '#4b607f');
  const textColor = String(props.textColor ?? '#f8fafc');
  const mutedColor = String(props.mutedColor ?? '#94a3b8');
  const accentColor = String(props.accentColor ?? '#38bdf8');
  const destinationColor = String(props.destinationColor ?? '#f59e0b');

  const startFrame = Number(props.startFrame ?? 0) || 0;
  const travelFrames = Math.max(10, Number(props.travelFrames ?? 60) || 60);

  const headerT = easeOutCubic(windowProgress(frame, startFrame, 18));
  const mapT = easeOutCubic(windowProgress(frame, startFrame + 4, 20));
  const drawStart = startFrame + 14;
  const drawT = easeOutCubic(windowProgress(frame, drawStart, travelFrames));
  const arrivalFrame = drawStart + travelFrames * 0.85;
  const destPinT = easeOutCubic(windowProgress(frame, arrivalFrame - 4, 14));
  const badgeT = easeOutCubic(windowProgress(frame, drawStart + travelFrames * 0.48, 16));

  const dots = useMemo<GridDot[]>(() => {
    const out: GridDot[] = [];
    const cols = 48;
    const rows = 25;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = ((c + 0.5) / cols) * 100;
        const py = ((r + 0.5) / rows) * 100;
        out.push({
          x: r2((px / 100) * MAP_VB_W),
          y: r2((py / 100) * MAP_VB_H),
          land: isLandDot(px, py),
        });
      }
    }
    return out;
  }, []);

  const from: Point2D = { x: r2((fromX / 100) * MAP_VB_W), y: r2((fromY / 100) * MAP_VB_H) };
  const to: Point2D = { x: r2((toX / 100) * MAP_VB_W), y: r2((toY / 100) * MAP_VB_H) };
  const liftPx = (arcLift / 100) * MAP_VB_H;
  const control = routeBezierControl(from, to, liftPx);
  const arcD = `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`;

  const markerPos = quadPoint(from, control, to, drawT);
  const markerAngle = quadTangentAngle(from, control, to, drawT);
  const peakPos = quadPoint(from, control, to, 0.5);

  const originPulsePhase = ((((frame - startFrame) % 45) + 45) % 45) / 45;
  const cardW = r2(isPortrait ? Math.min(safeWidth * 0.92, 980) : Math.min(safeWidth * 0.86, 1520));
  const titleSize = r2((isPortrait ? 58 : 54) * unit);
  const subtitleSize = r2((isPortrait ? 26 : 24) * unit);
  const labelSize = isPortrait ? 24 : 18;
  const badgeFontSize = isPortrait ? 22 : 16;

  return (
    <div
      data-template="mapRoute"
      data-testid="map-route"
      data-orientation={isPortrait ? 'vertical' : 'horizontal'}
      style={{
        position: 'absolute',
        inset: 0,
        width: safeWidth,
        height: safeHeight,
        background: `radial-gradient(ellipse 80% 60% at 50% 52%, ${hexToRgba(accentColor, 0.1)}, ${bgColor} 74%)`,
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
          width: cardW,
          display: 'flex',
          flexDirection: 'column',
          gap: r2((isPortrait ? 40 : 28) * unit),
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: isPortrait ? 'center' : 'flex-start',
            textAlign: isPortrait ? 'center' : 'left',
            gap: r2(10 * unit),
            opacity: r2(headerT),
            transform: `translateY(${r2((1 - headerT) * 18)}px)`,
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

        {/* Framed dotted map viewport */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: `${MAP_VB_W} / ${MAP_VB_H}`,
            borderRadius: r2(28 * unit),
            background: hexToRgba('#0e1524', 0.85),
            border: `1.5px solid ${hexToRgba(textColor, 0.08)}`,
            boxShadow: `0 ${r2(28 * unit)}px ${r2(72 * unit)}px rgba(0, 0, 0, 0.45)`,
            overflow: 'hidden',
            opacity: r2(mapT),
            transform: `scale(${r2(0.97 + 0.03 * mapT)})`,
          }}
        >
          <svg
            data-testid="map-route-svg"
            width="100%"
            height="100%"
            viewBox={`0 0 ${MAP_VB_W} ${MAP_VB_H}`}
            role="img"
            aria-label={`Route from ${fromLabel} to ${toLabel}`}
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            <defs>
              <linearGradient
                id={`mr-arc-${uid}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor={accentColor} />
                <stop offset="100%" stopColor={destinationColor} />
              </linearGradient>
              <filter id={`mr-glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle latitude / longitude grid hairlines */}
            {[0.25, 0.5, 0.75].map((frac, i) => (
              <line
                key={`lat-${i}`}
                x1={0}
                y1={r2(MAP_VB_H * frac)}
                x2={MAP_VB_W}
                y2={r2(MAP_VB_H * frac)}
                stroke={mutedColor}
                strokeOpacity={0.1}
                strokeWidth={1}
                strokeDasharray="4 10"
              />
            ))}
            {[0.2, 0.4, 0.6, 0.8].map((frac, i) => (
              <line
                key={`lon-${i}`}
                x1={r2(MAP_VB_W * frac)}
                y1={0}
                x2={r2(MAP_VB_W * frac)}
                y2={MAP_VB_H}
                stroke={mutedColor}
                strokeOpacity={0.08}
                strokeWidth={1}
                strokeDasharray="4 10"
              />
            ))}

            {/* Dotted world grid */}
            <g data-testid="map-dots">
              {dots.map((dot, i) => (
                <circle
                  key={i}
                  cx={dot.x}
                  cy={dot.y}
                  r={dot.land ? 4.2 : 1.7}
                  fill={dot.land ? landDotColor : dotColor}
                  opacity={dot.land ? 0.9 : 0.45}
                />
              ))}
            </g>

            {/* Faint dashed guide arc */}
            <path
              d={arcD}
              fill="none"
              stroke={mutedColor}
              strokeOpacity={0.28}
              strokeWidth={2}
              strokeDasharray="6 8"
            />

            {/* Soft outer glow trail */}
            <path
              d={arcD}
              fill="none"
              stroke={`url(#mr-arc-${uid})`}
              strokeWidth={10}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={r2(1 - drawT)}
              opacity={drawT > 0 ? 0.28 : 0}
            />

            {/* Crisp animated curved arc */}
            <path
              data-testid="map-route-arc"
              d={arcD}
              fill="none"
              stroke={`url(#mr-arc-${uid})`}
              strokeWidth={4}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={r2(1 - drawT)}
              opacity={drawT > 0 ? 1 : 0}
            />

            {/* Origin pin + gentle breathing ring */}
            <g data-testid="map-origin-pin" transform={`translate(${from.x} ${from.y})`}>
              <circle
                r={r2(10 + originPulsePhase * 26)}
                fill="none"
                stroke={accentColor}
                strokeWidth={2}
                opacity={r2((1 - originPulsePhase) * 0.55 * mapT)}
              />
              <circle r={11} fill={accentColor} fillOpacity={0.22} />
              <circle r={6.5} fill={accentColor} stroke={bgColor} strokeWidth={2.5} />
              {fromLabel ? (
                <g transform="translate(0 30)">
                  <rect
                    x={r2(-Math.max(44, fromLabel.length * (labelSize * 0.37) + 14))}
                    y={r2(-labelSize * 0.8)}
                    width={r2(Math.max(88, fromLabel.length * (labelSize * 0.74) + 28))}
                    height={r2(labelSize * 1.6)}
                    rx={8}
                    fill={hexToRgba(bgColor, 0.84)}
                    stroke={hexToRgba(accentColor, 0.4)}
                    strokeWidth={1.2}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={textColor}
                    fontSize={labelSize}
                    fontWeight={700}
                    letterSpacing="0.06em"
                    fontFamily={stack}
                  >
                    {fromLabel}
                  </text>
                </g>
              ) : null}
            </g>

            {/* Destination pin + expanding arrival radar rings */}
            <g data-testid="map-destination-pin" transform={`translate(${to.x} ${to.y})`}>
              {[0, 1, 2].map((ringIdx) => {
                const age = frame - arrivalFrame - ringIdx * 14;
                if (age <= 0) return null;
                const phase = (age % 54) / 54;
                return (
                  <circle
                    key={ringIdx}
                    data-testid="map-radar-ring"
                    r={r2(10 + phase * 64)}
                    fill="none"
                    stroke={destinationColor}
                    strokeWidth={r2(3 * (1 - phase * 0.55))}
                    opacity={r2((1 - phase) * 0.8)}
                  />
                );
              })}
              <circle r={12} fill={destinationColor} fillOpacity={0.24} opacity={r2(destPinT)} />
              <circle
                r={r2(7.5 * destPinT)}
                fill={destinationColor}
                stroke={bgColor}
                strokeWidth={2.5}
                opacity={destPinT > 0 ? 1 : 0}
              />
              {toLabel ? (
                <g transform="translate(0 32)" opacity={r2(Math.max(0.35, destPinT))}>
                  <rect
                    x={r2(-Math.max(44, toLabel.length * (labelSize * 0.37) + 14))}
                    y={r2(-labelSize * 0.8)}
                    width={r2(Math.max(88, toLabel.length * (labelSize * 0.74) + 28))}
                    height={r2(labelSize * 1.6)}
                    rx={8}
                    fill={hexToRgba(bgColor, 0.84)}
                    stroke={hexToRgba(destinationColor, destPinT > 0.2 ? 0.5 : 0.25)}
                    strokeWidth={1.2}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={textColor}
                    fontSize={labelSize}
                    fontWeight={700}
                    letterSpacing="0.06em"
                    fontFamily={stack}
                  >
                    {toLabel}
                  </text>
                </g>
              ) : null}
            </g>

            {/* Floating route badge near arc peak */}
            {distanceLabel && badgeT > 0 ? (
              <g
                data-testid="map-distance-badge"
                transform={`translate(${peakPos.x} ${r2(peakPos.y - 34)})`}
                opacity={r2(badgeT)}
              >
                <rect
                  x={r2(-Math.max(42, distanceLabel.length * (badgeFontSize * 0.34) + 16))}
                  y={r2(-badgeFontSize * 0.9)}
                  width={r2(Math.max(84, distanceLabel.length * (badgeFontSize * 0.68) + 32))}
                  height={r2(badgeFontSize * 1.8)}
                  rx={999}
                  fill={hexToRgba('#141c2f', 0.94)}
                  stroke={hexToRgba(accentColor, 0.45)}
                  strokeWidth={1.3}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={textColor}
                  fontSize={badgeFontSize}
                  fontWeight={700}
                  fontFamily={stack}
                >
                  {distanceLabel}
                </text>
              </g>
            ) : null}

            {/* Moving marker (plane or pulse) */}
            {drawT > 0.001 ? (
              <g
                data-testid="map-marker"
                data-marker={markerKind}
                transform={`translate(${markerPos.x} ${markerPos.y}) rotate(${markerAngle})`}
                filter={`url(#mr-glow-${uid})`}
              >
                {markerKind === 'plane' ? (
                  <path
                    d="M 16 0 L 2 -4.5 L -7 -13.5 L -11 -13.5 L -5.5 -4 L -13 -3.5 L -16.5 -8 L -19 -8 L -16.5 0 L -19 8 L -16.5 8 L -13 3.5 L -5.5 4 L -11 13.5 L -7 13.5 L 2 4.5 Z"
                    fill={textColor}
                    stroke={bgColor}
                    strokeWidth={0.8}
                    strokeLinejoin="round"
                  />
                ) : (
                  <>
                    <circle r={16} fill={accentColor} fillOpacity={0.28} />
                    <circle r={8} fill={textColor} stroke={accentColor} strokeWidth={3} />
                  </>
                )}
              </g>
            ) : null}
          </svg>
        </div>
      </div>
    </div>
  );
}
