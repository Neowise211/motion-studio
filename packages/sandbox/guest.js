// Guest only. Bundle the implementation modules behind the pinned remotion/no-react
// and remotion exports so the rest of Remotion (including React) never enters QuickJS.

import { Easing } from 'helpers/easing.js';
import { interpolate } from 'helpers/interpolate.js';
import { interpolateColors } from 'helpers/interpolate-colors.js';
import { random } from 'helpers/random.js';
import { spring } from 'helpers/spring/index.js';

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
const helpers = Object.freeze({ AbsoluteFill, interpolate, random, spring, Easing, interpolateColors });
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
