import { useId } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';

type PresetValues = {
  grain: number;
  vignette: number;
  chromatic: number;
  scanlines: number;
  halftone: number;
  bloom: number;
  letterbox: number;
  lightLeak: number;
};

const NONE_PRESET: PresetValues = {
  grain: 0,
  vignette: 0,
  chromatic: 0,
  scanlines: 0,
  halftone: 0,
  bloom: 0,
  letterbox: 0,
  lightLeak: 0,
};

const PRESET_RECIPES: Record<string, PresetValues> = {
  none: NONE_PRESET,
  cinema: {
    grain: 0.14,
    vignette: 0.38,
    chromatic: 0,
    scanlines: 0,
    halftone: 0,
    bloom: 0.08,
    letterbox: 0.06,
    lightLeak: 0,
  },
  editorial: {
    grain: 0.18,
    vignette: 0.22,
    chromatic: 0,
    scanlines: 0,
    halftone: 0.08,
    bloom: 0,
    letterbox: 0,
    lightLeak: 0,
  },
  retro: {
    grain: 0.22,
    vignette: 0.48,
    chromatic: 4,
    scanlines: 0.36,
    halftone: 0,
    bloom: 0.14,
    letterbox: 0,
    lightLeak: 0.18,
  },
  halftone: {
    grain: 0.08,
    vignette: 0.25,
    chromatic: 0,
    scanlines: 0,
    halftone: 0.32,
    bloom: 0,
    letterbox: 0,
    lightLeak: 0,
  },
  glitch: {
    grain: 0.16,
    vignette: 0.32,
    chromatic: 10,
    scanlines: 0.28,
    halftone: 0,
    bloom: 0,
    letterbox: 0,
    lightLeak: 0,
  },
  dreamy: {
    grain: 0.09,
    vignette: 0.2,
    chromatic: 0,
    scanlines: 0,
    halftone: 0,
    bloom: 0.45,
    letterbox: 0,
    lightLeak: 0.3,
  },
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#000000';
  const n = Number.parseInt(clean.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${r2(clamp(alpha, 0, 1))})`;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback);

export function PostFx({ frame, fps, width, height, props }: MotionComponentProps) {
  const uid = `pfx${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const preset = str(props.preset, 'cinema');
  const recipe = Object.hasOwn(PRESET_RECIPES, preset)
    ? (PRESET_RECIPES[preset] as PresetValues)
    : NONE_PRESET;
  const seed = Math.round(num(props.seed, 1));
  const grainAnimated = props.grainAnimated !== false;

  const grain = clamp(Math.max(num(props.grain, 0.12), recipe.grain), 0, 1);
  const vignette = clamp(Math.max(num(props.vignette, 0.35), recipe.vignette), 0, 1);
  const vignetteColor = str(props.vignetteColor, '#09090b');
  const chromaticBase = clamp(Math.max(num(props.chromatic, 0), recipe.chromatic), 0, 20);
  const scanlines = clamp(Math.max(num(props.scanlines, 0), recipe.scanlines), 0, 1);
  const halftone = clamp(Math.max(num(props.halftone, 0), recipe.halftone), 0, 1);
  const halftoneColor = str(props.halftoneColor, '#0f172a');
  const halftoneScale = clamp(num(props.halftoneScale, 12), 6, 40);
  const bloom = clamp(Math.max(num(props.bloom, 0), recipe.bloom), 0, 1);
  const bloomColor = str(props.bloomColor, '#fde68a');
  const letterbox = clamp(Math.max(num(props.letterbox, 0), recipe.letterbox), 0, 0.25);
  const lightLeak = clamp(Math.max(num(props.lightLeak, 0), recipe.lightLeak), 0, 1);
  const lightLeakColor = str(props.lightLeakColor, '#fb923c');

  const t = frame / Math.max(1, fps);
  const grainSeed = grainAnimated ? Math.abs(seed + Math.floor(frame) * 13) % 9999 : seed;

  const isGlitch = preset === 'glitch';
  const glitchTick = Math.floor(frame / 2);
  const glitchPulse = isGlitch ? (hash01(seed, glitchTick, 3) > 0.72 ? 1.65 : 0.65) : 1;
  const glitchShift = isGlitch ? (hash01(seed, glitchTick, 7) - 0.5) * chromaticBase * 1.4 : 0;
  const chromatic = r2(chromaticBase * glitchPulse);

  const leakX = r2(18 + Math.sin(t * 0.75 + seed) * 24);
  const leakY = r2(32 + Math.cos(t * 0.52 + seed * 0.7) * 22);
  const leakX2 = r2(84 + Math.cos(t * 0.63 + seed * 1.3) * 16);
  const leakY2 = r2(74 + Math.sin(t * 0.41 + seed) * 18);
  const leakBreath = r2(0.75 + 0.25 * Math.sin(t * 1.1 + seed));

  const bloomX = r2(50 + Math.sin(t * 0.45 + seed * 0.5) * 12);
  const bloomY = r2(42 + Math.cos(t * 0.35 + seed) * 10);

  const rollPos = r2(((t * 42) % 140) - 20);
  const glitchBarTop = r2(hash01(seed, glitchTick, 11) * 84);
  const glitchBarH = r2(2 + hash01(seed, glitchTick, 13) * 7);
  const showGlitchBar = isGlitch && hash01(seed, glitchTick, 17) > 0.62;

  return (
    <div
      data-postfx={preset}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {bloom > 0 ? (
        <div
          data-postfx-layer="bloom"
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(ellipse 68% 60% at ${bloomX}% ${bloomY}%, ${hexToRgba(bloomColor, bloom * 0.48)} 0%, ${hexToRgba(bloomColor, bloom * 0.16)} 44%, rgba(0,0,0,0) 78%), radial-gradient(circle at 50% 50%, rgba(255,255,255,${r2(bloom * 0.18)}) 0%, rgba(255,255,255,0) 62%)`,
            mixBlendMode: 'screen',
          }}
        />
      ) : null}

      {lightLeak > 0 ? (
        <div
          data-postfx-layer="lightLeak"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: r2(lightLeak * leakBreath),
            background: `radial-gradient(ellipse 56% 72% at ${leakX}% ${leakY}%, ${hexToRgba(lightLeakColor, 0.72)} 0%, ${hexToRgba(lightLeakColor, 0.24)} 42%, rgba(0,0,0,0) 74%), radial-gradient(ellipse 46% 58% at ${leakX2}% ${leakY2}%, ${hexToRgba('#fef08a', 0.45)} 0%, ${hexToRgba(lightLeakColor, 0.22)} 38%, rgba(0,0,0,0) 70%)`,
            mixBlendMode: 'screen',
          }}
        />
      ) : null}

      {chromatic > 0 ? (
        <div
          data-postfx-layer="chromatic"
          style={{
            position: 'absolute',
            inset: 0,
            boxShadow: `inset ${r2(chromatic)}px 0 ${r2(chromatic * 1.4)}px rgba(255,42,95,${r2(clamp(chromatic / 22, 0.1, 0.42))}), inset ${r2(-chromatic)}px 0 ${r2(chromatic * 1.4)}px rgba(0,229,255,${r2(clamp(chromatic / 22, 0.1, 0.42))})`,
            background: `linear-gradient(90deg, rgba(255,42,95,${r2(clamp(chromatic / 60, 0.04, 0.22))}) 0%, rgba(255,42,95,0) 14%, rgba(0,229,255,0) 86%, rgba(0,229,255,${r2(clamp(chromatic / 60, 0.04, 0.22))}) 100%)`,
            transform: isGlitch ? `translateX(${r2(glitchShift)}px)` : undefined,
            mixBlendMode: 'screen',
          }}
        />
      ) : null}

      {showGlitchBar ? (
        <div
          data-postfx-layer="glitchBar"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: `${glitchBarTop}%`,
            height: `${glitchBarH}%`,
            background: `linear-gradient(90deg, rgba(255,42,95,0.16) 0%, rgba(255,255,255,0.12) 48%, rgba(0,229,255,0.18) 100%)`,
            transform: `translateX(${r2(glitchShift * 1.8)}px)`,
            mixBlendMode: 'screen',
          }}
        />
      ) : null}

      {scanlines > 0 ? (
        <div
          data-postfx-layer="scanlines"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: r2(scanlines),
            backgroundImage: `repeating-linear-gradient(180deg, rgba(0,0,0,0.42) 0px, rgba(0,0,0,0.42) 1px, rgba(0,0,0,0) 1px, rgba(0,0,0,0) 3px), linear-gradient(180deg, rgba(255,255,255,0) ${r2(rollPos - 8)}%, rgba(255,255,255,0.1) ${r2(rollPos)}%, rgba(255,255,255,0) ${r2(rollPos + 8)}%)`,
          }}
        />
      ) : null}

      {halftone > 0 ? (
        <svg
          data-postfx-layer="halftone"
          aria-hidden="true"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid slice"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: r2(halftone * 0.6),
            mixBlendMode: 'multiply',
          }}
        >
          <defs>
            <pattern
              id={`${uid}ht`}
              width={halftoneScale}
              height={halftoneScale}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(22.5)"
            >
              <circle
                cx={halftoneScale / 2}
                cy={halftoneScale / 2}
                r={r2(halftoneScale * 0.2)}
                fill={halftoneColor}
              />
            </pattern>
          </defs>
          <rect width={width} height={height} fill={`url(#${uid}ht)`} />
        </svg>
      ) : null}

      {grain > 0 ? (
        <svg
          data-postfx-layer="grain"
          data-grain-seed={grainSeed}
          aria-hidden="true"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: r2(grain * 0.55),
            mixBlendMode: 'overlay',
          }}
        >
          <defs>
            <filter id={`${uid}gr`} x="0%" y="0%" width="100%" height="100%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.72"
                numOctaves={2}
                seed={grainSeed}
                stitchTiles="stitch"
              />
              <feColorMatrix type="saturate" values="0" />
            </filter>
          </defs>
          <rect width={width} height={height} filter={`url(#${uid}gr)`} />
        </svg>
      ) : null}

      {vignette > 0 ? (
        <div
          data-postfx-layer="vignette"
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(ellipse 74% 68% at 50% 50%, rgba(0,0,0,0) 40%, ${hexToRgba(vignetteColor, vignette * 0.42)} 74%, ${hexToRgba(vignetteColor, vignette * 0.92)} 100%)`,
          }}
        />
      ) : null}

      {letterbox > 0 ? (
        <>
          <div
            data-postfx-layer="letterbox-top"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: `${r2(letterbox * 100)}%`,
              background: '#000000',
            }}
          />
          <div
            data-postfx-layer="letterbox-bottom"
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: `${r2(letterbox * 100)}%`,
              background: '#000000',
            }}
          />
        </>
      ) : null}
    </div>
  );
}
