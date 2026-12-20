/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

export function SpeedLines({ frame, width, height, props }: MotionComponentProps) {
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const style = str(props.style, 'radial');
  const density = Math.round(clamp(num(props.density, 64), 8, 160));
  const color = str(props.color, '#ffffff');
  const innerRadius = clamp(num(props.innerRadius, 0.44), 0.1, 0.95);
  const speed = clamp(num(props.speed, 1.2), 0, 4);
  const opacity = clamp(num(props.opacity, 0.72), 0, 1);
  const seed = num(props.seed, 23);
  const minDim = Math.min(w, h);
  const diag = Math.hypot(w, h);
  const phase = frame * speed;

  const elements: React.ReactNode[] = [];

  if (style === 'horizontal') {
    for (let i = 0; i < density; i++) {
      const bandBias = hash01(seed, i, 1);
      // Slightly denser near the top & bottom edges to keep the middle punchy and clear.
      const normY = bandBias < 0.5 ? bandBias * 0.72 : 0.64 + (bandBias - 0.5) * 0.72;
      const y = normY * h;
      const lineLen = w * (0.14 + 0.34 * hash01(seed, i, 2));
      const travel = w + lineLen * 2;
      const lineSpeed = 24 + 52 * hash01(seed, i, 3);
      const xStart = ((hash01(seed, i, 4) * travel + phase * lineSpeed) % travel) - lineLen;
      const thickness = Math.max(1.5, minDim * (0.002 + 0.007 * hash01(seed, i, 5)));
      const lineAlpha = r2(0.35 + 0.65 * hash01(seed, i, 6));
      const d = `M${r2(xStart)} ${r2(y)} L${r2(xStart + lineLen * 0.85)} ${r2(y - thickness * 0.5)} L${r2(xStart + lineLen)} ${r2(y)} L${r2(xStart + lineLen * 0.85)} ${r2(y + thickness * 0.5)} Z`;
      elements.push(<path key={`h-${i}`} d={d} fill={color} opacity={lineAlpha} />);
    }
  } else if (style === 'diagonal') {
    const angleDeg = -22;
    const spanW = diag * 1.25;
    const spanH = diag * 1.15;
    const groupNodes: React.ReactNode[] = [];
    for (let i = 0; i < density; i++) {
      const y = (hash01(seed, i, 1) - 0.5) * spanH;
      const lineLen = spanW * (0.12 + 0.3 * hash01(seed, i, 2));
      const travel = spanW + lineLen * 2;
      const lineSpeed = 28 + 60 * hash01(seed, i, 3);
      const xStart = ((hash01(seed, i, 4) * travel + phase * lineSpeed) % travel) - spanW * 0.5 - lineLen;
      const thickness = Math.max(1.5, minDim * (0.0022 + 0.008 * hash01(seed, i, 5)));
      const lineAlpha = r2(0.3 + 0.7 * hash01(seed, i, 6));
      const d = `M${r2(xStart)} ${r2(y)} L${r2(xStart + lineLen * 0.82)} ${r2(y - thickness * 0.5)} L${r2(xStart + lineLen)} ${r2(y)} L${r2(xStart + lineLen * 0.82)} ${r2(y + thickness * 0.5)} Z`;
      groupNodes.push(<path key={`d-${i}`} d={d} fill={color} opacity={lineAlpha} />);
    }
    elements.push(
      <g key="diag-group" transform={`translate(${r2(w / 2)} ${r2(h / 2)}) rotate(${angleDeg})`}>
        {groupNodes}
      </g>,
    );
  } else {
    // radial
    const cx = w / 2;
    const cy = h / 2;
    const outerR = diag * 0.62;
    const baseInnerR = innerRadius * minDim * 0.52;
    const step = Math.floor(phase * 0.45);
    for (let i = 0; i < density; i++) {
      const baseAngle = (i / density) * Math.PI * 2;
      const jitter = (hash01(seed + step, i, 1) - 0.5) * ((Math.PI * 2) / density) * 0.55;
      const angle = baseAngle + jitter + phase * 0.0025;
      const rPulse = 0.82 + 0.34 * hash01(seed + step, i, 2);
      const startR = baseInnerR * rPulse + Math.sin(phase * 0.25 + i * 1.7) * minDim * 0.015;
      const spreadAngle = (0.008 + 0.026 * hash01(seed + step, i, 3)) * (64 / Math.max(24, density)) ** 0.4;
      const tipX = cx + Math.cos(angle) * startR;
      const tipY = cy + Math.sin(angle) * startR;
      const leftX = cx + Math.cos(angle - spreadAngle) * outerR;
      const leftY = cy + Math.sin(angle - spreadAngle) * outerR;
      const rightX = cx + Math.cos(angle + spreadAngle) * outerR;
      const rightY = cy + Math.sin(angle + spreadAngle) * outerR;
      const lineAlpha = r2(0.32 + 0.68 * hash01(seed + step, i, 4));
      elements.push(
        <polygon
          key={`rad-${i}`}
          points={`${r2(tipX)},${r2(tipY)} ${r2(leftX)},${r2(leftY)} ${r2(rightX)},${r2(rightY)}`}
          fill={color}
          opacity={lineAlpha}
        />,
      );
    }
  }

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: r2(opacity),
      }}
      role="img"
      aria-label="Speed lines"
      data-template="speedLines"
      data-style={style}
    >
      {elements}
    </svg>
  );
}
