// Bundled open-licence fonts (OFL), served from the bundle itself: no network access in the editor or in export.
// The CSS files come from @fontsource packages; webpack (Remotion bundler) and Vite emit the woff2 files as assets.
// CSS is loaded only in browser bundles. Keeping it out of the Node server import graph lets the export server start.
if (typeof document !== 'undefined') {
  void import('@fontsource-variable/figtree/wght.css');
  void import('@fontsource-variable/inter/wght.css');
  void import('@fontsource-variable/plus-jakarta-sans/wght.css');
  void import('@fontsource/lato/400.css');
  void import('@fontsource/lato/700.css');
}

import { useLayoutEffect, useState } from 'react';
import { cancelRender, continueRender, delayRender } from 'remotion';

/** Display name -> CSS font-family stack. Generated scenes may use these family names too. */
export const FONT_FAMILIES: Record<string, string> = Object.freeze({
  Figtree: "'Figtree Variable', Figtree, system-ui, sans-serif",
  Inter: "'Inter Variable', Inter, system-ui, sans-serif",
  'Plus Jakarta Sans': "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', system-ui, sans-serif",
  Lato: 'Lato, system-ui, sans-serif',
});

export function fontStack(name: string): string {
  return Object.hasOwn(FONT_FAMILIES, name)
    ? (FONT_FAMILIES[name] as string)
    : (FONT_FAMILIES.Figtree as string);
}

function canLoad() {
  return typeof document !== 'undefined' && Boolean(document.fonts);
}

const loading = new Map<string, Promise<unknown>>();
const done = new Set<string>();

function loadFont(stack: string, weight: number): Promise<unknown> {
  const spec = `${weight} 32px ${stack}`;
  let promise = loading.get(spec);
  if (!promise) {
    promise = !canLoad()
      ? Promise.resolve()
      : document.fonts.load(spec, 'Aa').then(() => {
          done.add(spec);
        });
    loading.set(spec, promise);
  }
  return promise;
}

/**
 * Holds the render (delayRender) until the font is loaded, so frame 0 never shows a fallback face.
 * Cheap after the first load: a resolved promise is cached per family and weight.
 */
export function useBundledFont(name: string, weight: number) {
  const stack = fontStack(name);
  const spec = `${weight} 32px ${stack}`;
  const [, bump] = useState(0);
  const ready = done.has(spec) || !canLoad();
  useLayoutEffect(() => {
    if (ready) return;
    const handle = delayRender(`Loading font ${name} ${weight}`);
    let live = true;
    loadFont(stack, weight).then(
      () => {
        if (live) bump((n) => n + 1);
        continueRender(handle);
      },
      (error) => cancelRender(error),
    );
    return () => {
      live = false;
      continueRender(handle);
    };
  }, [ready, name, stack, weight]);
  return stack;
}
