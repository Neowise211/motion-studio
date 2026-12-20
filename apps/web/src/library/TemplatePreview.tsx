import {
  type BuiltinManifest,
  type ComponentRef,
  materializeProps,
  type TemplateManifest,
} from '@motion-studio/core';
import { BUILTINS, TEMPLATES } from '@motion-studio/motion';
import { Thumbnail } from '@remotion/player';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  frameForPointerX,
  heroFrameFor,
  pointerRatioForX,
  progressRatioForFrame,
  stepSkimFrame,
} from './skimmerMath';
import './skimmer.css';

// Thumbnail 90px + caption (description clamped to 3 lines, one tag line).
const PANEL_HEIGHT = 170;

type ScrubState = {
  anchor: HTMLElement;
  sourceKey: string;
  frame: number;
  ratio: number;
};

export function TemplatePreview({
  source,
  anchor,
  manifest,
}: {
  source: ComponentRef;
  anchor: HTMLElement;
  manifest?: BuiltinManifest | TemplateManifest;
}) {
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [scrub, setScrub] = useState<ScrubState | null>(null);
  const sourceKey = `${source.type}:${source.id}`;

  const definition =
    source.type === 'builtin'
      ? BUILTINS[source.id]
      : source.type === 'template'
        ? TEMPLATES[source.id]
        : undefined;
  const duration = definition?.defaultDurationInFrames ?? 1;
  const heroFrame = heroFrameFor(duration);
  const materializedProps = useMemo(
    () => (definition ? materializeProps(definition.fields) : {}),
    [definition],
  );

  const isSkimming = Boolean(scrub && scrub.anchor === anchor && scrub.sourceKey === sourceKey);
  const frame = isSkimming && scrub ? scrub.frame : heroFrame;
  const ratio = isSkimming && scrub ? scrub.ratio : progressRatioForFrame(heroFrame, duration);

  const scrubFromPointer = useCallback(
    (clientX: number, rect: DOMRect) => {
      const nextRatio = pointerRatioForX(clientX, rect.left, rect.width);
      const nextFrame = frameForPointerX(clientX, rect.left, rect.width, duration);
      setScrub((prev) =>
        prev &&
        prev.anchor === anchor &&
        prev.sourceKey === sourceKey &&
        prev.frame === nextFrame &&
        prev.ratio === nextRatio
          ? prev
          : { anchor, sourceKey, frame: nextFrame, ratio: nextRatio },
      );
    },
    [anchor, duration, sourceKey],
  );

  const clearScrub = useCallback(() => {
    setScrub((prev) => (prev === null ? prev : null));
  }, []);

  const handleKeyDown = useCallback(
    (event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>) => {
      if (duration <= 1) return;
      let nextFrame: number | undefined;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowLeft' ? -1 : 1);
        nextFrame = stepSkimFrame(frame, step, duration);
      } else if (event.key === 'Home') {
        nextFrame = 0;
      } else if (event.key === 'End') {
        nextFrame = duration - 1;
      }
      if (nextFrame === undefined) return;
      event.preventDefault();
      setScrub({
        anchor,
        sourceKey,
        frame: nextFrame,
        ratio: progressRatioForFrame(nextFrame, duration),
      });
    },
    [anchor, duration, frame, sourceKey],
  );

  useLayoutEffect(() => {
    function place() {
      const rect = anchor.getBoundingClientRect();
      const panel = anchor.closest('.motion-library')?.getBoundingClientRect();
      if (
        rect.bottom <= Math.max(0, panel?.top ?? 0) ||
        rect.top >= Math.min(innerHeight, panel?.bottom ?? innerHeight)
      ) {
        setPosition(undefined);
        return;
      }
      // Beside the desktop sidebar, above or below the full-width mobile row.
      const beside = rect.right + 176 <= innerWidth;
      setPosition({
        left: beside ? rect.right + 8 : Math.max(8, rect.right - 160),
        top: beside
          ? Math.max(8, Math.min(innerHeight - PANEL_HEIGHT - 8, rect.top + rect.height / 2 - 45))
          : rect.top >= PANEL_HEIGHT + 8
            ? rect.top - PANEL_HEIGHT - 8
            : rect.bottom + 8,
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    function onPointerMove(event: PointerEvent) {
      scrubFromPointer(event.clientX, anchor.getBoundingClientRect());
    }
    function onPointerLeave() {
      clearScrub();
    }
    function onKeyDown(event: KeyboardEvent) {
      handleKeyDown(event);
    }
    anchor.addEventListener('pointermove', onPointerMove);
    anchor.addEventListener('pointerleave', onPointerLeave);
    anchor.addEventListener('keydown', onKeyDown);
    return () => {
      anchor.removeEventListener('pointermove', onPointerMove);
      anchor.removeEventListener('pointerleave', onPointerLeave);
      anchor.removeEventListener('keydown', onKeyDown);
    };
  }, [anchor, clearScrub, handleKeyDown, scrubFromPointer]);

  if (!position || !definition) return null;
  return createPortal(
    <div
      className="template-preview"
      style={position}
      aria-hidden="true"
      data-skimming={isSkimming ? 'true' : 'false'}
      data-frame={frame}
    >
      <div
        className="template-preview-skimmer-stage"
        onPointerMove={(event) =>
          scrubFromPointer(event.clientX, event.currentTarget.getBoundingClientRect())
        }
        onPointerLeave={clearScrub}
      >
        <Thumbnail
          key={definition.id}
          component={definition.component}
          inputProps={{
            frame,
            duration,
            fps: 30,
            width: 1920,
            height: 1080,
            props: materializedProps,
          }}
          compositionWidth={1920}
          compositionHeight={1080}
          fps={30}
          durationInFrames={duration}
          frameToDisplay={frame}
          style={{ width: 160, height: 90 }}
        />
        {isSkimming && (
          <>
            <div className="template-preview-skimmer-line" style={{ left: `${ratio * 100}%` }} />
            <div className="template-preview-skimmer-track">
              <div className="template-preview-skimmer-fill" style={{ width: `${ratio * 100}%` }} />
            </div>
            <span className="template-preview-skimmer-pill">{`f${frame} / ${duration}`}</span>
          </>
        )}
      </div>
      {manifest && (
        <div className="template-preview-caption">
          <p>{manifest.description}</p>
          {'tags' in manifest && manifest.tags?.length ? (
            <small>{manifest.tags.map((tag) => `#${tag}`).join(' ')}</small>
          ) : null}
        </div>
      )}
    </div>,
    document.body,
  );
}
