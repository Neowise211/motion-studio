// Guest only. Bundle the implementation modules behind the pinned remotion/no-react
// and remotion exports so the rest of Remotion (including React) never enters QuickJS.

import { random } from 'helpers/random.js';

for (const name of [
  'Date',
  'Promise',
  'WebAssembly',
  'setTimeout',
  'setInterval',
  'queueMicrotask',
  'performance',
  'WeakRef',
  'FinalizationRegistry',
  'Atomics',
  'SharedArrayBuffer',
  'console',
  'Intl',
  'Temporal',
]) {
  delete globalThis[name];
}
Math.random = () => {
  throw new Error('Use random(seed)');
};
const AbsoluteFill = 'AbsoluteFill';
const helpers = { AbsoluteFill, random };
if (WITH_MOTION) {
  helpers.interpolate = require('helpers/interpolate.js').interpolate;
  helpers.spring = require('helpers/spring/index.js').spring;
  helpers.Easing = require('helpers/easing.js').Easing;
}
if (WITH_COLORS) helpers.interpolateColors = require('helpers/interpolate-colors.js').interpolateColors;
function Fragment({ children }) {
  return { type: 'div', props: { style: { display: 'contents' } }, children };
}
function h(type, attrs, ...nested) {
  const { key: _key, children: supplied, ...props } = attrs ?? {};
  const children = (nested.length ? nested : [supplied])
    .flat(Infinity)
    .filter((x) => x != null && typeof x !== 'boolean');
  if (typeof type === 'function')
    return type({ ...props, children: type === Fragment || children.length !== 1 ? children : children[0] });
  return { type, props, children };
}
Object.assign(globalThis, {
  ...helpers,
  h,
  Fragment,
  exports: {},
  require(name) {
    if (name !== 'remotion') throw new Error('Unknown module');
    return helpers;
  },
});

// Computed lookups can miss the host's prelude selection hint. Keep a
// private record even if the scene catches the error or replaces the getter.
let missing = false;
for (const name of ['interpolate', 'spring', 'Easing', 'interpolateColors']) {
  if (Object.hasOwn(helpers, name)) continue;
  const descriptor = {
    configurable: true,
    enumerable: true,
    get() {
      missing = true;
      throw new Error('Missing helper');
    },
  };
  Object.defineProperty(helpers, name, descriptor);
  Object.defineProperty(globalThis, name, descriptor);
}
Object.freeze(helpers);
globalThis.takeProbe = () => {
  delete globalThis.takeProbe;
  return () => missing;
};
