import { AbsoluteFill } from 'remotion';
import type { MotionComponentProps } from '../index';
import { computeColorGrade } from './colorGradeMath';

export function ColorGrade({ frame, duration, width, height, props }: MotionComponentProps) {
  const grade = computeColorGrade({
    look: typeof props.look === 'string' ? props.look : undefined,
    intensity: props.intensity === undefined ? undefined : Number(props.intensity),
    exposure: props.exposure === undefined ? undefined : Number(props.exposure),
    contrast: props.contrast === undefined ? undefined : Number(props.contrast),
    saturation: props.saturation === undefined ? undefined : Number(props.saturation),
    warmth: props.warmth === undefined ? undefined : Number(props.warmth),
    vignette: props.vignette === undefined ? undefined : Number(props.vignette),
    letterbox: typeof props.letterbox === 'string' ? props.letterbox : undefined,
    letterboxAnimateFrames:
      props.letterboxAnimateFrames === undefined ? undefined : Number(props.letterboxAnimateFrames),
    fadeInFrames: props.fadeInFrames === undefined ? undefined : Number(props.fadeInFrames),
    fadeOutFrames: props.fadeOutFrames === undefined ? undefined : Number(props.fadeOutFrames),
    frame,
    duration,
    width,
    height,
  });

  return (
    <AbsoluteFill
      data-template="colorGrade"
      data-look={grade.look}
      data-letterbox={grade.letterbox}
      style={{ pointerEvents: 'none', overflow: 'hidden' }}
    >
      <div
        data-testid="color-grade-filter"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          backdropFilter: grade.backdropFilter,
          WebkitBackdropFilter: grade.backdropFilter,
        }}
      />
      {grade.overlayOpacity > 0 ? (
        <div
          data-testid="color-grade-wash"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: grade.overlayBackground,
            opacity: grade.overlayOpacity,
            mixBlendMode: grade.overlayBlendMode,
          }}
        />
      ) : null}
      {grade.warmthOpacity > 0 ? (
        <div
          data-testid="color-grade-warmth"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: grade.warmthBackground,
            opacity: grade.warmthOpacity,
            mixBlendMode: 'soft-light',
          }}
        />
      ) : null}
      {grade.vignetteOpacity > 0 ? (
        <div
          data-testid="color-grade-vignette"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: grade.vignetteBackground,
            opacity: grade.vignetteOpacity,
          }}
        />
      ) : null}
      {grade.letterboxBarHeight > 0 ? (
        <>
          <div
            data-testid="color-grade-letterbox-top"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: `${grade.letterboxBarHeight}px`,
              backgroundColor: '#000000',
              opacity: grade.letterboxOpacity,
              pointerEvents: 'none',
            }}
          />
          <div
            data-testid="color-grade-letterbox-bottom"
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: `${grade.letterboxBarHeight}px`,
              backgroundColor: '#000000',
              opacity: grade.letterboxOpacity,
              pointerEvents: 'none',
            }}
          />
        </>
      ) : null}
    </AbsoluteFill>
  );
}
