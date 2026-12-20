import type { SceneInput, SceneNode } from '@motion-studio/core';
import { createCachedSceneRunner, type SceneRunner } from '@motion-studio/sandbox/runner';
import { createElement, type ReactNode, useCallback, useId, useLayoutEffect, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, Img, Internals, useRemotionEnvironment } from 'remotion';

type Assets = Record<string, string>;
export type GeneratedClipProps = SceneInput & { compiled: string; assetUrls: Assets; clipId?: string };
export class GeneratedClipError extends Error {
  constructor(
    readonly clipId: string,
    readonly frame: number,
    message: string,
  ) {
    super(`Generated clip ${clipId} at frame ${frame} failed. ${message}`);
  }
}
let loaded: SceneRunner | null | undefined;
let loading: Promise<void> | undefined;
let delay: number | undefined;
let compositionFrame: number | undefined;

function useRunner(rendering: boolean) {
  const [ready, setReady] = useState(loaded !== undefined);
  if (!ready && rendering) delay ??= delayRender('Loading the scene sandbox');
  useLayoutEffect(() => {
    if (ready) {
      if (delay !== undefined) {
        continueRender(delay);
        delay = undefined;
      }
      return;
    }
    let active = true;
    loading ??= createCachedSceneRunner().then(
      (runner) => {
        loaded = runner;
      },
      () => {
        loaded = null;
      },
    );
    loading.then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [ready]);
  return ready ? loaded : undefined;
}

// Hold this frame until the replacement is ready. The layout cleanup
// releases the handle when React commits the retry or removes the clip.
function Recovering({ runner, retry }: { runner: SceneRunner; retry: (success: boolean) => void }) {
  useLayoutEffect(() => {
    const handle = delayRender('Recovering the scene sandbox');
    let active = true;
    runner.ready().then(
      () => {
        if (active) retry(true);
      },
      () => {
        if (active) retry(false);
      },
    );
    return () => {
      active = false;
      continueRender(handle);
    };
  }, [runner, retry]);
  return null;
}

function local(value: unknown, prefix: string) {
  return typeof value === 'string' && value.startsWith('url(#') ? `url(#${prefix}${value.slice(5)}` : value;
}

// This renderer only accepts validated scene nodes. Resolve references after
// the cache lookup so two simultaneous uses never share an SVG id or asset map.
export function sceneElement(node: SceneNode, assets: Assets, prefix: string, key = 0): ReactNode {
  const props: Record<string, unknown> = { key };
  let style: Record<string, unknown> | undefined;
  for (const [name, value] of Object.entries(node.props)) {
    if (name === 'style' && typeof value === 'object') {
      style = style ?? {};
      for (const [property, entry] of Object.entries(value)) style[property] = local(entry, prefix);
    } else if (name === 'mixBlendMode') {
      style = style ?? {};
      if (!Object.hasOwn(style, 'mixBlendMode')) style.mixBlendMode = value;
    } else if (name === 'src') {
      const id = String(value).slice(6);
      if (!Object.hasOwn(assets, id) || !assets[id]) throw new Error('Missing scene asset.');
      props.src = assets[id];
    } else if (name === 'id') props.id = prefix + value;
    else if (name === 'href' || name === 'xlinkHref' || name === 'xlink:href')
      props[name === 'href' ? 'href' : 'xlinkHref'] = `#${prefix}${String(value).slice(1)}`;
    else props[name === 'stop-color' ? 'stopColor' : name] = local(value, prefix);
  }
  if (style) props.style = style;
  if (node.type === 'img') {
    if (typeof props.src !== 'string') throw new Error('Missing scene asset.');
    return createElement(Img, props as { src: string });
  }
  const tag = node.type === 'AbsoluteFill' ? AbsoluteFill : node.type;
  const children = node.children.map((child, index) =>
    typeof child === 'object' ? sceneElement(child, assets, prefix, index) : child,
  );
  return createElement(tag, props, ...children);
}

export function GeneratedClip({ compiled, assetUrls, clipId, ...input }: GeneratedClipProps) {
  const prefix = `scene-${useId().replace(/[^\w-]/g, '_')}-`;
  const { isRendering } = useRemotionEnvironment();
  // Remotion 4.0.550 exposes only Sequence-relative useCurrentFrame() here.
  // input.frame also includes the clip's trim offset. Neither identifies the
  // shared composition frame for sibling budgets and export diagnostics.
  // Retire Internals when the composition passes its root useCurrentFrame()
  // down through the Sequence, or Remotion exposes an absolute frame hook.
  const frame = Internals.useTimelinePosition();
  const runner = useRunner(isRendering);
  const [recovery, setRecovery] = useState({ failed: false, attempt: 0 });
  const retry = useCallback((success: boolean) => {
    setRecovery(({ attempt }) => ({ failed: !success, attempt: attempt + 1 }));
  }, []);
  // A paused inspector edit or React retry can commit another pass at the
  // same frame number. Siblings have all rendered before layout effects run.
  useLayoutEffect(() => {
    compositionFrame = undefined;
  });
  if (runner === undefined) return null;
  let message = 'Could not load the scene sandbox.';
  if (runner && !recovery.failed) {
    if (frame !== compositionFrame) {
      compositionFrame = frame;
      runner.beginFrame();
    }
    const { frame: sourceFrame, duration, fps, width, height, props } = input;
    const result = runner.render(compiled, { frame: sourceFrame, duration, fps, width, height, props });
    if (result.ok) {
      try {
        return sceneElement(result.value, assetUrls, prefix);
      } catch {
        message = 'Could not resolve a scene asset.';
      }
    } else if (isRendering && result.error.recovering) {
      return <Recovering key={recovery.attempt} runner={runner} retry={retry} />;
    } else message = result.error.message;
  }
  if (isRendering) throw new GeneratedClipError(clipId ?? prefix, frame, message);
  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#850c20',
        color: '#fff',
        fontSize: 40,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      {message}
    </AbsoluteFill>
  );
}
