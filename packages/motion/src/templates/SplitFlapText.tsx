/* biome-ignore-all lint/suspicious/noArrayIndexKey: deterministic frame-generated flap tiles */
import type { CSSProperties } from 'react';
import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { clamp, hash01, r2 } from './artMath';
import { useBundledFont } from './fonts';

const FLAP_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#+-/';

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

type TileState = {
  topChar: string;
  bottomChar: string;
  flipChar: string;
  flipPhase: 'none' | 'top' | 'bottom';
  flipAngleDeg: number;
  flipShade: number;
  locked: boolean;
};

function pickFlapChar(seed: number, tileIndex: number, step: number, target: string): string {
  const idx = Math.floor(hash01(seed, tileIndex * 131 + step, 7) * FLAP_ALPHABET.length);
  const picked = FLAP_ALPHABET[idx] ?? 'X';
  if (picked === target) {
    return FLAP_ALPHABET[(idx + 7) % FLAP_ALPHABET.length] ?? 'Z';
  }
  return picked;
}

function computeTileState(
  frame: number,
  tileIndex: number,
  targetChar: string,
  startFrame: number,
  staggerFrames: number,
  cycleFrames: number,
  stepFrames: number,
  seed: number,
): TileState {
  const tileStart = startFrame + tileIndex * staggerFrames;
  const tileEnd = tileStart + cycleFrames;
  const safeStep = Math.max(1, stepFrames);

  if (frame < tileStart) {
    return {
      topChar: ' ',
      bottomChar: ' ',
      flipChar: ' ',
      flipPhase: 'none',
      flipAngleDeg: 0,
      flipShade: 0,
      locked: false,
    };
  }

  if (frame >= tileEnd) {
    return {
      topChar: targetChar,
      bottomChar: targetChar,
      flipChar: targetChar,
      flipPhase: 'none',
      flipAngleDeg: 0,
      flipShade: 0,
      locked: true,
    };
  }

  const local = frame - tileStart;
  const totalSteps = Math.max(1, Math.ceil(cycleFrames / safeStep));
  const step = Math.floor(local / safeStep);
  const rawProgress = (local - step * safeStep) / safeStep;
  const p = clamp(rawProgress, 0, 1);

  const prevChar = step === 0 ? ' ' : pickFlapChar(seed, tileIndex, step - 1, targetChar);
  const nextChar = step >= totalSteps - 1 ? targetChar : pickFlapChar(seed, tileIndex, step, targetChar);

  if (p < 0.5) {
    const t = p * 2;
    const eased = t * t;
    return {
      topChar: nextChar,
      bottomChar: prevChar,
      flipChar: prevChar,
      flipPhase: 'top',
      flipAngleDeg: r2(-90 * eased),
      flipShade: r2(0.45 * eased),
      locked: false,
    };
  }

  const t = (p - 0.5) * 2;
  const eased = 1 - (1 - t) * (1 - t);
  return {
    topChar: nextChar,
    bottomChar: prevChar,
    flipChar: nextChar,
    flipPhase: 'bottom',
    flipAngleDeg: r2(90 * (1 - eased)),
    flipShade: r2(0.32 * (1 - eased)),
    locked: false,
  };
}

function FlapTile({
  state,
  tileWidth,
  tileHeight,
  fontSize,
  fontFamily,
  tileColor,
  textColor,
  seamColor,
  accentColor,
  tileRadius,
  showHinge,
}: {
  state: TileState;
  tileWidth: number;
  tileHeight: number;
  fontSize: number;
  fontFamily: string;
  tileColor: string;
  textColor: string;
  seamColor: string;
  accentColor: string;
  tileRadius: number;
  showHinge: boolean;
}) {
  const halfHeight = tileHeight / 2;
  const seamHeight = Math.max(2, Math.round(fontSize * 0.025));

  const glyphStyle = (offsetY: number): CSSProperties => ({
    position: 'absolute',
    left: 0,
    right: 0,
    top: offsetY,
    height: tileHeight,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily,
    fontSize,
    fontWeight: 700,
    lineHeight: 1,
    color: textColor,
    fontVariantNumeric: 'tabular-nums',
    userSelect: 'none',
  });

  const topHalfBase: CSSProperties = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: halfHeight,
    overflow: 'hidden',
    background: `linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0.08) 100%), ${tileColor}`,
    borderTopLeftRadius: tileRadius,
    borderTopRightRadius: tileRadius,
  };

  const bottomHalfBase: CSSProperties = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: halfHeight,
    height: halfHeight,
    overflow: 'hidden',
    background: `linear-gradient(180deg, rgba(0,0,0,0.18) 0%, rgba(255,255,255,0.02) 100%), ${tileColor}`,
    borderBottomLeftRadius: tileRadius,
    borderBottomRightRadius: tileRadius,
  };

  const pinSize = Math.max(3, Math.round(fontSize * 0.055));

  return (
    <div
      data-locked={state.locked ? 'true' : 'false'}
      style={{
        position: 'relative',
        width: tileWidth,
        height: tileHeight,
        borderRadius: tileRadius,
        perspective: Math.max(220, tileHeight * 4.5),
        boxShadow: '0 10px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
        flexShrink: 0,
      }}
    >
      {/* Static upper half showing incoming char */}
      <div style={topHalfBase}>
        <div style={glyphStyle(0)}>{state.topChar === ' ' ? '\u00A0' : state.topChar}</div>
      </div>

      {/* Static lower half showing outgoing char */}
      <div style={bottomHalfBase}>
        <div style={glyphStyle(-halfHeight)}>{state.bottomChar === ' ' ? '\u00A0' : state.bottomChar}</div>
      </div>

      {/* Active falling top flap */}
      {state.flipPhase === 'top' && (
        <div
          style={{
            ...topHalfBase,
            transformOrigin: 'center bottom',
            transform: `rotateX(${state.flipAngleDeg}deg)`,
            backfaceVisibility: 'hidden',
            zIndex: 3,
          }}
        >
          <div style={glyphStyle(0)}>{state.flipChar === ' ' ? '\u00A0' : state.flipChar}</div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `rgba(0,0,0,${state.flipShade})`,
            }}
          />
        </div>
      )}

      {/* Active unfolding bottom flap */}
      {state.flipPhase === 'bottom' && (
        <div
          style={{
            ...bottomHalfBase,
            transformOrigin: 'center top',
            transform: `rotateX(${state.flipAngleDeg}deg)`,
            backfaceVisibility: 'hidden',
            zIndex: 3,
          }}
        >
          <div style={glyphStyle(-halfHeight)}>{state.flipChar === ' ' ? '\u00A0' : state.flipChar}</div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `rgba(255,255,255,${r2(state.flipShade * 0.4)})`,
            }}
          />
        </div>
      )}

      {/* Centre hinge seam and side pivot pins */}
      {showHinge && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: halfHeight - seamHeight / 2,
              height: seamHeight,
              background: seamColor,
              boxShadow: '0 1px 0 rgba(255,255,255,0.08)',
              zIndex: 4,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 2,
              top: halfHeight - pinSize / 2,
              width: pinSize,
              height: pinSize,
              borderRadius: '50%',
              background: state.locked ? accentColor : 'rgba(255,255,255,0.22)',
              zIndex: 5,
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 2,
              top: halfHeight - pinSize / 2,
              width: pinSize,
              height: pinSize,
              borderRadius: '50%',
              background: state.locked ? accentColor : 'rgba(255,255,255,0.22)',
              zIndex: 5,
            }}
          />
        </>
      )}

      {/* Subtle locked bottom accent hairline */}
      <div
        style={{
          position: 'absolute',
          left: Math.max(4, tileRadius),
          right: Math.max(4, tileRadius),
          bottom: 3,
          height: 2,
          borderRadius: 2,
          background: accentColor,
          opacity: state.locked && targetNotSpace(state.topChar) ? 0.55 : 0,
          zIndex: 4,
        }}
      />
    </div>
  );
}

const targetNotSpace = (c: string) => c.trim().length > 0;

export function SplitFlapText({ frame, width, props }: MotionComponentProps) {
  const raw = str(props.text, 'NOW BOARDING');
  const displayText = props.uppercase === false ? raw : raw.toUpperCase();
  const fontSize = clamp(num(props.fontSize, 88), 24, 220);
  const stack = useBundledFont(str(props.fontFamily, 'Inter'), 700);
  const tileColor = str(props.tileColor, '#16181d');
  const textColor = str(props.textColor, '#f4f4f5');
  const seamColor = str(props.seamColor, '#050608');
  const accentColor = str(props.accentColor, '#f59e0b');
  const tileRadius = clamp(num(props.tileRadius, 10), 0, 32);
  const gap = clamp(num(props.gap, 10), 0, 48);
  const startFrame = Math.max(0, num(props.startFrame, 4));
  const staggerFrames = Math.max(0, num(props.staggerFrames, 4));
  const cycleFrames = Math.max(1, num(props.cycleFrames, 24));
  const stepFrames = Math.max(1, num(props.stepFrames, 3));
  const seed = num(props.seed, 42);
  const showHinge = props.showHinge !== false;
  const align = str(props.align, 'center');
  const padding = clamp(num(props.padding, 64), 0, 300);
  const transparent = props.transparent !== false;
  const background = str(props.background, '#0b0d12');

  const tileWidth = Math.round(fontSize * 0.78);
  const tileHeight = Math.round(fontSize * 1.18);
  const spaceWidth = Math.round(fontSize * 0.42);
  const rowGap = Math.round(Math.max(14, fontSize * 0.22));
  const maxBoardWidth = Math.max(tileWidth, width - padding * 2);

  // Group characters into words so wrapping on 9:16 portrait frames stays clean.
  type IndexedChar = { char: string; index: number };
  const words: IndexedChar[][] = [];
  let current: IndexedChar[] = [];
  for (let i = 0; i < displayText.length; i++) {
    const ch = displayText[i] ?? ' ';
    if (ch === ' ') {
      if (current.length > 0) {
        words.push(current);
        current = [];
      }
    } else {
      current.push({ char: ch, index: i });
    }
  }
  if (current.length > 0) words.push(current);

  const justifyContent = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';

  return (
    <AbsoluteFill
      data-template="splitFlapText"
      data-seed={String(seed)}
      style={{
        background: transparent ? 'transparent' : background,
        padding,
        justifyContent: 'center',
        alignItems: justifyContent,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent,
          alignItems: 'center',
          columnGap: spaceWidth,
          rowGap,
          maxWidth: maxBoardWidth,
        }}
      >
        {words.map((word, wIdx) => (
          <div
            key={`w-${wIdx}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap,
              flexWrap: 'nowrap',
            }}
          >
            {word.map(({ char, index }) => (
              <FlapTile
                key={`t-${index}`}
                state={computeTileState(
                  frame,
                  index,
                  char,
                  startFrame,
                  staggerFrames,
                  cycleFrames,
                  stepFrames,
                  seed,
                )}
                tileWidth={tileWidth}
                tileHeight={tileHeight}
                fontSize={fontSize}
                fontFamily={stack}
                tileColor={tileColor}
                textColor={textColor}
                seamColor={seamColor}
                accentColor={accentColor}
                tileRadius={tileRadius}
                showHinge={showHinge}
              />
            ))}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}
