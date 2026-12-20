import {
  type BuiltinManifest,
  type ComponentRef,
  materializeProps,
  type TemplateManifest,
} from '@motion-studio/core';
import { BUILTINS, TEMPLATES } from '@motion-studio/motion';
import { Thumbnail } from '@remotion/player';
import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// Thumbnail 90px + caption (description clamped to 3 lines, one tag line).
const PANEL_HEIGHT = 170;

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

  const definition =
    source.type === 'builtin'
      ? BUILTINS[source.id]
      : source.type === 'template'
        ? TEMPLATES[source.id]
        : undefined;
  if (!position || !definition) return null;
  const duration = definition.defaultDurationInFrames;
  const frame = Math.floor(duration / 2);
  return createPortal(
    <div className="template-preview" style={position} aria-hidden="true">
      <Thumbnail
        key={definition.id}
        component={definition.component}
        inputProps={{
          frame,
          duration,
          fps: 30,
          width: 1920,
          height: 1080,
          props: materializeProps(definition.fields),
        }}
        compositionWidth={1920}
        compositionHeight={1080}
        fps={30}
        durationInFrames={duration}
        frameToDisplay={frame}
        style={{ width: 160, height: 90 }}
      />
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
