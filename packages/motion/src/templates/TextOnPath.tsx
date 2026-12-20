import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, r2 } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'];
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

/** Generates a smooth deterministic SVG path string for each preset geometry around (cx, cy). */
export function buildTextPathD(
  style: string,
  cx: number,
  cy: number,
  radius: number,
  amplitude: number,
  frameWidth: number,
  frame: number,
  fps: number,
): string {
  const safeFps = Math.max(1, fps);
  const t = frame / safeFps;
  if (style === 'circle') {
    const r = r2(clamp(radius, 80, Math.min(frameWidth, 1400) * 0.44));
    // Closed circle starting from 9 o'clock going clockwise so top text reads left-to-right.
    return `M ${r2(cx - r)} ${r2(cy)} A ${r} ${r} 0 1 1 ${r2(cx + r)} ${r2(cy)} A ${r} ${r} 0 1 1 ${r2(cx - r)} ${r2(cy)} Z`;
  }
  if (style === 'wave') {
    const halfSpan = Math.min(frameWidth * 0.62, Math.max(radius * 2.5, 620));
    const steps = 48;
    const phase = t * 0.9;
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = cx - halfSpan + halfSpan * 2 * u;
      const y = cy + Math.sin(u * Math.PI * 2.2 + phase) * amplitude;
      d += `${i === 0 ? 'M' : 'L'} ${r2(x)} ${r2(y)} `;
    }
    return d.trim();
  }
  if (style === 'infinity') {
    const rx = clamp(radius * 1.45, 180, frameWidth * 0.44);
    const ry = clamp(Math.max(amplitude * 1.5, radius * 0.62), 70, 340);
    const steps = 64;
    let d = '';
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const denom = 1 + Math.sin(ang) ** 2;
      const x = cx + (rx * Math.cos(ang)) / denom;
      const y = cy + (ry * Math.sin(ang) * Math.cos(ang) * 1.65) / denom;
      d += `${i === 0 ? 'M' : 'L'} ${r2(x)} ${r2(y)} `;
    }
    return `${d.trim()} Z`;
  }
  if (style === 'ribbon') {
    const halfSpan = Math.min(frameWidth * 0.66, Math.max(radius * 2.8, 720));
    const bow = Math.max(36, amplitude * 1.25);
    return `M ${r2(cx - halfSpan)} ${r2(cy + bow * 0.72)} C ${r2(cx - halfSpan * 0.35)} ${r2(cy - bow * 1.15)}, ${r2(cx + halfSpan * 0.35)} ${r2(cy + bow * 1.15)}, ${r2(cx + halfSpan)} ${r2(cy - bow * 0.72)}`;
  }
  // Default: sweeping 'arc' arch.
  const halfSpan = Math.min(frameWidth * 0.46, Math.max(radius * 1.9, 380));
  const bow = Math.max(40, amplitude * 1.45);
  return `M ${r2(cx - halfSpan)} ${r2(cy + bow * 0.42)} Q ${r2(cx)} ${r2(cy - bow * 1.28)} ${r2(cx + halfSpan)} ${r2(cy + bow * 0.42)}`;
}

export function TextOnPath({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `top${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const pathId = `${uid}p`;
  const gradId = `${uid}g`;
  const family = FONTS.includes(str(props.fontFamily, ''))
    ? str(props.fontFamily, 'Plus Jakarta Sans')
    : 'Plus Jakarta Sans';
  const font = useBundledFont(family, 800);

  const rawText = str(props.text, 'MOTION CRAFTED FRAME BY FRAME').trim() || 'MOTION';
  const pathStyle = str(props.pathStyle, 'arc');
  const fontSize = clamp(num(props.fontSize, 84), 18, 240);
  const color = str(props.color, '#f8fafc');
  const accentColor = str(props.accentColor, '#38bdf8');
  const speed = clamp(num(props.speed, 0.35), -20, 20);
  const waveAmplitude = clamp(num(props.waveAmplitude, 90), 0, 320);
  const radius = clamp(num(props.radius, 260), 80, 700);
  const letterSpacing = clamp(num(props.letterSpacing, 4), -6, 40);
  const repeat = Boolean(props.repeat);
  const showGuidePath = props.showGuidePath !== false;

  const cx = width / 2 + num(props.x, 0);
  const cy = height / 2 + num(props.y, 0);
  const pathD = buildTextPathD(pathStyle, cx, cy, radius, waveAmplitude, width, frame, fps);

  const isClosed = pathStyle === 'circle' || pathStyle === 'infinity';
  const isRibbon = pathStyle === 'ribbon';
  // Wrapped percentage offset keeps the kinetic typography continuously moving from frame 0.
  const baseOffset = repeat ? 0 : 50;
  const rawOffset = baseOffset + frame * speed;
  const offsetPct = r2(((rawOffset % 100) + 100) % 100);
  const repeatedText = repeat ? `${rawText}  •  ${rawText}  •  ${rawText}  •  ` : rawText;

  // Responsive slight scaling if fontSize is huge on a narrow 9:16 frame.
  const responsiveFont = r2(
    Math.min(
      fontSize,
      pathStyle === 'circle' ? Math.max(24, radius * 0.32) : fontSize * (width < height ? 0.78 : 1),
    ),
  );
  const guideWidth = isRibbon ? r2(responsiveFont * 1.48) : 3;

  return (
    <div
      data-template="textOnPath"
      style={{
        position: 'absolute',
        inset: 0,
        width,
        height,
        pointerEvents: 'none',
      }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={rawText}
        style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}
      >
        <defs>
          <path id={pathId} d={pathD} fill="none" />
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={accentColor} stopOpacity={isRibbon ? 0.92 : 0.25} />
            <stop
              offset="50%"
              stopColor={isRibbon ? accentColor : color}
              stopOpacity={isRibbon ? 0.98 : 0.85}
            />
            <stop offset="100%" stopColor={accentColor} stopOpacity={isRibbon ? 0.92 : 0.25} />
          </linearGradient>
        </defs>

        {showGuidePath ? (
          <g data-textpath-guide="">
            <path
              d={pathD}
              fill="none"
              stroke={accentColor}
              strokeOpacity={isRibbon ? 0.26 : 0.2}
              strokeWidth={isRibbon ? r2(guideWidth + 14) : 12}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={pathD}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth={guideWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={isRibbon || isClosed ? undefined : '14 10'}
            />
          </g>
        ) : null}

        <text
          fontFamily={font}
          fontWeight={800}
          fontSize={responsiveFont}
          letterSpacing={r2(letterSpacing)}
          fill={isRibbon && showGuidePath ? '#0f172a' : color}
          dominantBaseline="central"
        >
          {repeat ? (
            <>
              <textPath href={`#${pathId}`} startOffset={`${offsetPct}%`} method="align" spacing="auto">
                {repeatedText}
              </textPath>
              <textPath
                href={`#${pathId}`}
                startOffset={`${r2(offsetPct - 100)}%`}
                method="align"
                spacing="auto"
              >
                {repeatedText}
              </textPath>
            </>
          ) : (
            <textPath
              href={`#${pathId}`}
              startOffset={`${offsetPct}%`}
              textAnchor="middle"
              method="align"
              spacing="auto"
            >
              {rawText}
            </textPath>
          )}
        </text>
      </svg>
    </div>
  );
}
