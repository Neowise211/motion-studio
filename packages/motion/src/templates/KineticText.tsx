/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic tokenized text order */
import type { CSSProperties } from 'react';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';
import { useBundledFont } from './fonts';

const FONTS = ['Plus Jakarta Sans', 'Figtree', 'Inter', 'Lato'];

const easeOutCubic = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;
const easeInOutCubic = (t: number) => {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
};

/** Pure damped spring overshoot curve: 0 at t=0, subtle overshoot near t=0.55, settles cleanly to 1 at t=1. */
function springOvershoot(t: number): number {
  const k = clamp(t, 0, 1);
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  return 1 - Math.exp(-7 * k) * Math.cos(k * Math.PI * 2.6);
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

function normalizeWord(raw: string): string {
  return raw.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
}

type Token = {
  text: string;
  isAccent: boolean;
  index: number;
};

function tokenizeLine(line: string, unit: string, accentSet: Set<string>, startIndex: number): Token[] {
  const words = line.split(/\s+/).filter(Boolean);
  const out: Token[] = [];
  let idx = startIndex;

  if (unit === 'line') {
    const anyAccent = words.some((w) => accentSet.has(normalizeWord(w)));
    out.push({ text: line, isAccent: anyAccent, index: idx++ });
    return out;
  }

  for (let wi = 0; wi < words.length; wi++) {
    const word = words[wi] ?? '';
    const isAccent = accentSet.has(normalizeWord(word));
    if (unit === 'letter') {
      for (const ch of word) {
        out.push({ text: ch, isAccent, index: idx++ });
      }
      if (wi < words.length - 1) {
        out.push({ text: '\u00a0', isAccent: false, index: -1 });
      }
    } else {
      out.push({ text: word, isAccent, index: idx++ });
    }
  }
  return out;
}

function shadowCss(shadow: string, glowColor: string): string | undefined {
  switch (shadow) {
    case 'soft':
      return '0 6px 24px rgba(0,0,0,0.42)';
    case 'deep':
      return '0 14px 44px rgba(0,0,0,0.72), 0 4px 12px rgba(0,0,0,0.5)';
    case 'glow':
      return `0 0 28px ${glowColor}88, 0 0 64px ${glowColor}44`;
    default:
      return undefined;
  }
}

export function KineticText({ frame, width: frameW, height: frameH, props }: MotionComponentProps) {
  const rawFont = str(props.font, 'Plus Jakarta Sans');
  const font = FONTS.includes(rawFont) ? rawFont : 'Plus Jakarta Sans';
  const rawWeight = clamp(Math.round(num(props.fontWeight, 700) / 100) * 100, 400, 900);
  const weight = font === 'Lato' ? (rawWeight >= 600 ? 700 : 400) : rawWeight;
  const fontFamily = useBundledFont(font, weight);

  const text = str(props.text, 'MAKE IT MOVE');
  const fontSize = clamp(num(props.fontSize, 96), 16, 260);
  const color = str(props.color, '#ffffff');
  const accentColor = str(props.accentColor, '#facc15');
  const accentWordsRaw = str(props.accentWords, '');
  const useGradient = props.useGradient === true;
  const gradientFrom = str(props.gradientFrom, '#f472b6');
  const gradientTo = str(props.gradientTo, '#38bdf8');
  const unit = str(props.unit, 'word');
  const reveal = str(props.reveal, 'maskUp');
  const startFrame = num(props.startFrame, 0);
  const stagger = Math.max(0, num(props.stagger, 3));
  const duration = Math.max(1, num(props.duration, 14));
  const exit = str(props.exit, 'none');
  const exitStart = num(props.exitStart, -1);
  const align = str(props.align, 'center') as 'left' | 'center' | 'right';
  const maxWidth = clamp(num(props.maxWidth, 1520), 200, 3000);
  const lineHeight = clamp(num(props.lineHeight, 1.08), 0.8, 2);
  const letterSpacing = clamp(num(props.letterSpacing, -2), -10, 30);
  const outlineOnly = props.outlineOnly === true;
  const shadow = str(props.shadow, 'soft');
  const boxW = clamp(num(props.width, 1920), 200, 3840);
  const boxH = clamp(num(props.height, 1080), 100, 2160);

  const accentSet = new Set(
    accentWordsRaw
      .split(',')
      .map((s) => normalizeWord(s.trim()))
      .filter(Boolean),
  );

  const lines = text.split('\n');
  let cursor = 0;
  const tokenizedLines = lines.map((line) => {
    const tokens = tokenizeLine(line, unit, accentSet, cursor);
    cursor += tokens.filter((tk) => tk.index >= 0).length;
    return tokens;
  });
  const totalUnits = Math.max(1, cursor);
  const midIndex = (totalUnits - 1) / 2;

  const justifyContent = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const baseShadow = outlineOnly ? undefined : shadowCss(shadow, useGradient ? gradientFrom : accentColor);
  const strokePx = r2(Math.max(1.5, fontSize * 0.025));

  return (
    <div
      data-kinetic-text={reveal}
      data-unit={unit}
      style={{
        position: 'absolute',
        left: r2((frameW - boxW) / 2),
        top: r2((frameH - boxH) / 2),
        width: boxW,
        height: boxH,
        display: 'flex',
        alignItems: 'center',
        justifyContent,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          maxWidth,
          width: '100%',
          textAlign: align,
          fontFamily,
          fontWeight: weight,
          fontSize,
          lineHeight,
          letterSpacing,
          display: 'flex',
          flexDirection: 'column',
          alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
          gap: r2(fontSize * 0.06),
        }}
      >
        {tokenizedLines.map((tokens, li) => (
          <div
            key={li}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent,
              alignItems: 'baseline',
              columnGap: unit === 'word' ? r2(fontSize * 0.24) : 0,
            }}
          >
            {tokens.map((tok, ti) => {
              if (tok.index < 0) {
                return (
                  <span key={`sp${li}-${ti}`} style={{ display: 'inline-block', width: r2(fontSize * 0.22) }}>
                    {'\u00a0'}
                  </span>
                );
              }

              const tEnter = clamp((frame - (startFrame + tok.index * stagger)) / duration, 0, 1);
              const eEnter = easeOutCubic(tEnter);
              const sEnter = springOvershoot(tEnter);

              const tExit =
                exit !== 'none' && exitStart >= 0
                  ? clamp(
                      (frame - (exitStart + tok.index * Math.min(2, stagger * 0.5))) / Math.max(1, duration),
                      0,
                      1,
                    )
                  : 0;
              const eExit = easeInOutCubic(tExit);

              let opacity = 1;
              let transform = 'none';
              let filter: string | undefined;
              let tokLetterSpacing = letterSpacing;
              let clipMask = false;

              switch (reveal) {
                case 'maskDown':
                  clipMask = true;
                  opacity = clamp(0.15 + eEnter * 0.85, 0, 1) * (tEnter <= 0 ? 0 : 1);
                  transform = `translateY(${r2((1 - eEnter) * -115)}%)`;
                  break;
                case 'popSpring':
                  opacity = clamp(tEnter * 4, 0, 1);
                  transform = `translateY(${r2((1 - sEnter) * 28)}px) scale(${r2(Math.max(0, sEnter))})`;
                  break;
                case 'blurFocus':
                  opacity = eEnter;
                  transform = `scale(${r2(1.12 - eEnter * 0.12)}) translateY(${r2((1 - eEnter) * 14)}px)`;
                  filter = `blur(${r2((1 - eEnter) * 18)}px)`;
                  break;
                case 'skewSlide':
                  opacity = eEnter;
                  transform = `translateX(${r2((1 - eEnter) * -52)}px) skewX(${r2((1 - eEnter) * -22)}deg)`;
                  break;
                case 'flip3d':
                  opacity = clamp(tEnter * 2.5, 0, 1);
                  transform = `perspective(700px) rotateX(${r2((1 - sEnter) * -90)}deg)`;
                  break;
                case 'trackingExpand':
                  opacity = eEnter;
                  tokLetterSpacing = letterSpacing + (1 - eEnter) * 22;
                  transform = `translateY(${r2((1 - eEnter) * 16)}px)`;
                  break;
                case 'splitCenter': {
                  const dir = tok.index - midIndex;
                  opacity = eEnter;
                  transform = `translateX(${r2(dir * -28 * (1 - eEnter))}px) scaleY(${r2(0.45 + eEnter * 0.55)})`;
                  break;
                }
                default: // maskUp
                  clipMask = true;
                  opacity = clamp(0.15 + eEnter * 0.85, 0, 1) * (tEnter <= 0 ? 0 : 1);
                  transform = `translateY(${r2((1 - eEnter) * 115)}%)`;
                  break;
              }

              if (tExit > 0) {
                if (exit === 'fade') {
                  opacity *= 1 - eExit;
                } else if (exit === 'maskUp') {
                  clipMask = true;
                  opacity *= 1 - eExit * 0.85;
                  transform += ` translateY(${r2(eExit * -120)}%)`;
                } else if (exit === 'scatter') {
                  const dx = (hash01(tok.index, 42, 1) - 0.5) * 260 * eExit;
                  const dy = (hash01(tok.index, 42, 2) - 0.8) * 180 * eExit;
                  const rot = (hash01(tok.index, 42, 3) - 0.5) * 65 * eExit;
                  opacity *= 1 - eExit;
                  transform += ` translate(${r2(dx)}px, ${r2(dy)}px) rotate(${r2(rot)}deg)`;
                }
              }

              const effectiveColor = tok.isAccent ? accentColor : color;
              const applyGradient = useGradient && !outlineOnly && !tok.isAccent;
              const spanStyle: CSSProperties = {
                display: 'inline-block',
                opacity: r2(opacity),
                transform,
                transformOrigin: reveal === 'flip3d' ? '50% 80%' : '50% 50%',
                filter,
                letterSpacing: r2(tokLetterSpacing),
                textShadow: applyGradient ? undefined : baseShadow,
                ...(outlineOnly
                  ? {
                      color: 'transparent',
                      WebkitTextStroke: `${strokePx}px ${effectiveColor}`,
                    }
                  : applyGradient
                    ? {
                        backgroundImage: `linear-gradient(125deg, ${gradientFrom}, ${gradientTo})`,
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                        color: 'transparent',
                      }
                    : { color: effectiveColor }),
              };

              if (clipMask) {
                return (
                  <span
                    key={`${li}-${ti}`}
                    style={{
                      display: 'inline-block',
                      overflow: 'hidden',
                      paddingBottom: r2(fontSize * 0.14),
                      marginBottom: r2(-fontSize * 0.14),
                      paddingTop: r2(fontSize * 0.06),
                      marginTop: r2(-fontSize * 0.06),
                    }}
                  >
                    <span data-kinetic-unit={tok.index} style={spanStyle}>
                      {tok.text}
                    </span>
                  </span>
                );
              }

              return (
                <span key={`${li}-${ti}`} data-kinetic-unit={tok.index} style={spanStyle}>
                  {tok.text}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
