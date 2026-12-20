/* biome-ignore-all lint/suspicious/noArrayIndexKey: frame-generated lists have stable order */
import type { MotionComponentProps } from '../index';
import { clamp, easeOutCubic, hash01, r2 } from './artMath';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

function starPath(r: number): string {
  const inner = r * 0.24;
  return `M0 ${r2(-r)} L${r2(inner)} ${r2(-inner)} L${r2(r)} 0 L${r2(inner)} ${r2(inner)} L0 ${r2(r)} L${r2(-inner)} ${r2(inner)} L${r2(-r)} 0 L${r2(-inner)} ${r2(-inner)} Z`;
}

export function ParticleBurst({ frame, width, height, duration, props }: MotionComponentProps) {
  const w = Math.max(1, num(width, 1280));
  const h = Math.max(1, num(height, 720));
  const style = str(props.style, 'confetti');
  const ox = clamp(num(props.originX, 0.5), 0, 1) * w;
  const oy = clamp(num(props.originY, 0.5), 0, 1) * h;
  const burstFrame = Math.max(0, num(props.burstFrame, 6));
  const count = Math.round(clamp(num(props.count, 48), 6, 140));
  const spread = clamp(num(props.spread, 0.75), 0.1, 1.5);
  const gravity = clamp(num(props.gravity, 0.55), -1, 2);
  const seed = num(props.seed, 17);
  const palette = [str(props.color1, '#ff6b6b'), str(props.color2, '#ffd166'), str(props.color3, '#4ecdc4')];
  const minDim = Math.min(w, h);
  const elapsed = frame - burstFrame;
  const maxLife = Math.max(24, Math.min(90, Math.max(30, num(duration, 90)) - burstFrame));

  if (elapsed < 0) {
    return (
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
        role="img"
        aria-label="Particle burst"
        data-template="particleBurst"
        data-style={style}
      />
    );
  }

  const elements: React.ReactNode[] = [];

  if (style === 'rings') {
    const ringCount = Math.max(3, Math.min(8, Math.round(count / 8)));
    for (let i = 0; i < ringCount; i++) {
      const delay = i * 4.5;
      const local = elapsed - delay;
      if (local < 0) continue;
      const life = maxLife * (0.45 + 0.15 * hash01(seed, i, 1));
      const p = clamp(local / Math.max(1, life), 0, 1);
      if (p >= 1) continue;
      const eased = easeOutCubic(p);
      const radius = eased * spread * minDim * (0.42 + i * 0.1);
      const strokeW = Math.max(1, (1 - p) * minDim * 0.014 * (0.85 + 0.4 * hash01(seed, i, 2)));
      const opacity = r2((1 - p) ** 1.35 * 0.92);
      const color = palette[i % palette.length] ?? '#ff6b6b';
      elements.push(
        <circle
          key={`r-${i}`}
          cx={r2(ox)}
          cy={r2(oy)}
          r={r2(radius)}
          fill="none"
          stroke={color}
          strokeWidth={r2(strokeW)}
          opacity={opacity}
        />,
      );
    }
    const tickCount = Math.min(36, Math.max(8, Math.round(count * 0.5)));
    for (let i = 0; i < tickCount; i++) {
      const angle = (i / tickCount) * Math.PI * 2 + (hash01(seed, i, 3) - 0.5) * 0.18;
      const life = maxLife * (0.48 + 0.25 * hash01(seed, i, 4));
      const p = clamp(elapsed / Math.max(1, life), 0, 1);
      if (p >= 1) continue;
      const eased = easeOutCubic(p);
      const dist = eased * spread * minDim * (0.36 + 0.34 * hash01(seed, i, 5));
      const len = (1 - p) * minDim * (0.04 + 0.05 * hash01(seed, i, 6));
      const x1 = ox + Math.cos(angle) * dist;
      const y1 = oy + Math.sin(angle) * dist;
      const x2 = ox + Math.cos(angle) * (dist + len);
      const y2 = oy + Math.sin(angle) * (dist + len);
      const color = palette[Math.floor(hash01(seed, i, 7) * palette.length) % palette.length] ?? '#ffd166';
      elements.push(
        <line
          key={`t-${i}`}
          x1={r2(x1)}
          y1={r2(y1)}
          x2={r2(x2)}
          y2={r2(y2)}
          stroke={color}
          strokeWidth={r2(Math.max(1.5, minDim * 0.006 * (1 - p * 0.6)))}
          strokeLinecap="round"
          opacity={r2((1 - p) ** 1.15)}
        />,
      );
    }
  } else if (style === 'sparkles') {
    const flashP = clamp(elapsed / 12, 0, 1);
    if (flashP < 1) {
      elements.push(
        <circle
          key="core-flash"
          cx={r2(ox)}
          cy={r2(oy)}
          r={r2(easeOutCubic(flashP) * minDim * 0.14 * spread)}
          fill={palette[1] ?? '#ffd166'}
          opacity={r2((1 - flashP) ** 2 * 0.48)}
        />,
      );
    }
    for (let i = 0; i < count; i++) {
      const angle = hash01(seed, i, 1) * Math.PI * 2;
      const speed = (0.3 + 0.7 * hash01(seed, i, 2)) * spread * minDim * 0.62;
      const life = maxLife * (0.55 + 0.45 * hash01(seed, i, 3));
      const p = clamp(elapsed / Math.max(1, life), 0, 1);
      if (p >= 1) continue;
      const eased = easeOutCubic(p);
      const driftY = gravity * minDim * 0.24 * p * p;
      const px = ox + Math.cos(angle) * speed * eased;
      const py = oy + Math.sin(angle) * speed * eased + driftY;
      const baseSize = minDim * (0.016 + 0.028 * hash01(seed, i, 4));
      const twinkle = 0.55 + 0.45 * Math.sin(elapsed * (0.45 + 0.35 * hash01(seed, i, 5)) + i * 2.1);
      const scale = Math.max(0.01, twinkle * (1 - p * 0.65));
      const rot = (hash01(seed, i, 6) - 0.5) * 160 + elapsed * (hash01(seed, i, 7) - 0.5) * 8;
      const color = palette[Math.floor(hash01(seed, i, 8) * palette.length) % palette.length] ?? '#ffd166';
      const opacity = r2(p < 0.12 ? p / 0.12 : (1 - (p - 0.12) / 0.88) ** 1.3);
      elements.push(
        <g
          key={`s-${i}`}
          transform={`translate(${r2(px)} ${r2(py)}) rotate(${r2(rot)}) scale(${r2(scale)})`}
          opacity={opacity}
        >
          <path d={starPath(baseSize)} fill={color} />
        </g>,
      );
    }
  } else if (style === 'fireworks') {
    const coreP = clamp(elapsed / 10, 0, 1);
    if (coreP < 1) {
      elements.push(
        <circle
          key="fw-core"
          cx={r2(ox)}
          cy={r2(oy)}
          r={r2(minDim * (0.03 + easeOutCubic(coreP) * 0.11 * spread))}
          fill="#ffffff"
          opacity={r2((1 - coreP) ** 2 * 0.7)}
        />,
      );
    }
    for (let i = 0; i < count; i++) {
      const ringLayer = i % 3 === 0 ? 0.62 : 1;
      const angle = (i / count) * Math.PI * 2 + (hash01(seed, i, 1) - 0.5) * 0.25;
      const speed = (0.45 + 0.55 * hash01(seed, i, 2)) * ringLayer * spread * minDim * 0.66;
      const life = maxLife * (0.62 + 0.38 * hash01(seed, i, 3));
      const p = clamp(elapsed / Math.max(1, life), 0, 1);
      if (p >= 1) continue;
      const pPrev = clamp((elapsed - 2.6) / Math.max(1, life), 0, 1);
      const eNow = easeOutCubic(p);
      const ePrev = easeOutCubic(pPrev);
      const xNow = ox + Math.cos(angle) * speed * eNow;
      const yNow = oy + Math.sin(angle) * speed * eNow + gravity * minDim * 0.38 * p * p;
      const xPrev = ox + Math.cos(angle) * speed * ePrev;
      const yPrev = oy + Math.sin(angle) * speed * ePrev + gravity * minDim * 0.38 * pPrev * pPrev;
      const flicker = p > 0.65 ? 0.5 + 0.5 * Math.sin(elapsed * 1.4 + i * 3.7) : 1;
      const opacity = r2((1 - p) ** 1.2 * flicker);
      const color = palette[Math.floor(hash01(seed, i, 4) * palette.length) % palette.length] ?? '#ff6b6b';
      const headR = Math.max(1.2, minDim * (0.006 + 0.005 * hash01(seed, i, 5)) * (1 - p * 0.55));
      elements.push(
        <g key={`fw-${i}`} opacity={opacity}>
          <line
            x1={r2(xPrev)}
            y1={r2(yPrev)}
            x2={r2(xNow)}
            y2={r2(yNow)}
            stroke={color}
            strokeWidth={r2(headR * 1.2)}
            strokeLinecap="round"
            opacity={0.78}
          />
          <circle cx={r2(xNow)} cy={r2(yNow)} r={r2(headR)} fill="#ffffff" opacity={0.92} />
          <circle cx={r2(xNow)} cy={r2(yNow)} r={r2(headR * 1.45)} fill={color} opacity={0.55} />
        </g>,
      );
    }
  } else {
    // confetti
    for (let i = 0; i < count; i++) {
      const angle = hash01(seed, i, 1) * Math.PI * 2;
      const speed = (0.28 + 0.72 * hash01(seed, i, 2)) * spread * minDim * 0.64;
      const life = maxLife * (0.65 + 0.35 * hash01(seed, i, 3));
      const p = clamp(elapsed / Math.max(1, life), 0, 1);
      if (p >= 1) continue;
      const eased = easeOutCubic(p);
      const flutter = Math.sin(elapsed * (0.22 + 0.14 * hash01(seed, i, 4)) + i * 1.9) * minDim * 0.018 * p;
      const px = ox + Math.cos(angle) * speed * eased + flutter;
      const py = oy + Math.sin(angle) * speed * eased + gravity * minDim * 0.44 * p * p;
      const spin =
        (hash01(seed, i, 5) - 0.5) * 360 +
        elapsed * (hash01(seed, i, 6) > 0.5 ? 1 : -1) * (5 + 9 * hash01(seed, i, 7));
      const flip = Math.cos(elapsed * (0.16 + 0.16 * hash01(seed, i, 8)) + i);
      const scaleY = r2(Math.abs(flip) < 0.14 ? 0.14 : flip);
      const size = minDim * (0.016 + 0.016 * hash01(seed, i, 9));
      const color = palette[Math.floor(hash01(seed, i, 10) * palette.length) % palette.length] ?? '#ff6b6b';
      const opacity = r2(p > 0.72 ? clamp((1 - p) / 0.28, 0, 1) : 1);
      const shapeKind = i % 3;
      elements.push(
        <g
          key={`c-${i}`}
          transform={`translate(${r2(px)} ${r2(py)}) rotate(${r2(spin)}) scale(1 ${scaleY})`}
          opacity={opacity}
        >
          {shapeKind === 0 ? (
            <rect
              x={r2(-size * 0.75)}
              y={r2(-size * 0.34)}
              width={r2(size * 1.5)}
              height={r2(size * 0.68)}
              rx={r2(size * 0.1)}
              fill={color}
            />
          ) : shapeKind === 1 ? (
            <polygon
              points={`0,${r2(-size * 0.65)} ${r2(size * 0.62)},${r2(size * 0.48)} ${r2(-size * 0.62)},${r2(size * 0.48)}`}
              fill={color}
            />
          ) : (
            <rect
              x={r2(-size * 0.42)}
              y={r2(-size * 0.42)}
              width={r2(size * 0.84)}
              height={r2(size * 0.84)}
              rx={r2(size * 0.42)}
              fill={color}
            />
          )}
        </g>,
      );
    }
  }

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
      role="img"
      aria-label="Particle burst"
      data-template="particleBurst"
      data-style={style}
    >
      {elements}
    </svg>
  );
}
