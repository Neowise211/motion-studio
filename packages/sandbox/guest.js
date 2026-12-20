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
// JSX evaluates from the leaves up. Track the height of each subtree
// privately so even a loop constructing elements cannot overflow QuickJS
// during serialization or teardown. Host validation still enforces depth 24.
const maxDepth = 64;
const elementTypes = new Set([
  'AbsoluteFill',
  'div',
  'span',
  'img',
  'svg',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'path',
  'polygon',
  'polyline',
  'text',
  'linearGradient',
  'radialGradient',
  'stop',
  'defs',
]);
const depths = new WeakMap();
const depthOf = depths.get.bind(depths);
const remember = depths.set.bind(depths);
let tooDeep = false;
let callDepth = 0;
function overflow() {
  tooDeep = true;
  throw new RangeError('Element nesting limit exceeded');
}
// Never recurse through guest arrays. Keep one cursor per level, even
// for wide lists, and visit siblings in JSX order.
const isArray = Array.isArray;
function flatten(values) {
  const result = [];
  const stack = [{ values, index: 0 }];
  while (stack.length) {
    const cursor = stack[stack.length - 1];
    if (cursor.index >= cursor.values.length) {
      stack.pop();
      continue;
    }
    const value = cursor.values[cursor.index++];
    if (isArray(value)) {
      if (stack.length > maxDepth) overflow();
      stack.push({ values: value, index: 0 });
    } else if (value != null && typeof value !== 'boolean') {
      result.push(value);
    }
  }
  return result;
}

// Plain objects can bypass h(). Walk enumerable data before native
// serialization without invoking accessors twice. The runtime stack cap
// also covers dynamic values from getters, proxies and toJSON.
const keys = Object.keys;
const describe = Object.getOwnPropertyDescriptor;
globalThis.checkOutputDepth = (root) => {
  const stack = [];
  let value = root;
  while (true) {
    if (value !== null && typeof value === 'object') {
      if (stack.length >= maxDepth) overflow();
      stack.push({ value, keys: keys(value), index: 0 });
    }
    while (stack.length && stack[stack.length - 1].index >= stack[stack.length - 1].keys.length) stack.pop();
    if (!stack.length) return;
    const cursor = stack[stack.length - 1];
    value = describe(cursor.value, cursor.keys[cursor.index++])?.value;
  }
};
function Fragment({ children }) {
  return { type: 'div', props: { style: { display: 'contents' } }, children };
}
function h(type, attrs, ...nested) {
  if (typeof type === 'string' && !elementTypes.has(type)) throw new Error(`Unknown scene element: ${type}`);
  const { key: _key, children: supplied, ...props } = attrs ?? {};
  const children = flatten(nested.length ? nested : [supplied]);
  if (typeof type === 'function' && type !== Fragment) {
    if (callDepth >= maxDepth) overflow();
    callDepth++;
    try {
      return type({ ...props, children: children.length !== 1 ? children : children[0] });
    } finally {
      callDepth--;
    }
  }
  let depth = 1;
  for (let i = 0; i < children.length; i++) {
    const childDepth = depthOf(children[i]);
    if (childDepth >= depth) depth = childDepth + 1;
  }
  if (depth > maxDepth) overflow();
  const node = type === Fragment ? Fragment({ children }) : { type, props, children };
  remember(node, depth);
  return node;
}
Object.assign(globalThis, {
  ...helpers,
  h,
  Fragment,
  __msJsx: h,
  __msFragment: Fragment,
  exports: {},
  require(name) {
    if (name !== 'remotion') throw new Error('Unknown module');
    return helpers;
  },
});

// Computed lookups can miss the host's prelude selection hint. Keep a
// private record even if the scene catches the error or replaces the getter.
let missing = false;
const getters = new Set();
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
  getters.add(descriptor.get);
  Object.defineProperty(helpers, name, descriptor);
  Object.defineProperty(globalThis, name, descriptor);
}
Object.freeze(helpers);
// A descriptor exposes the lazy getter without calling it. Detect that
// getter by identity, including when the property key was computed.
if (getters.size) {
  const isPlaceholder = getters.has.bind(getters);
  const own = Object.hasOwn;
  for (const api of [Object, Reflect]) {
    const read = api.getOwnPropertyDescriptor;
    api.getOwnPropertyDescriptor = (target, key) => {
      const descriptor = read(target, key);
      if (descriptor && own(descriptor, 'get') && isPlaceholder(descriptor.get)) missing = true;
      return descriptor;
    };
  }
  const readAll = Object.getOwnPropertyDescriptors;
  Object.getOwnPropertyDescriptors = (target) => {
    if (target === helpers || target === globalThis) missing = true;
    return readAll(target);
  };
}
globalThis.takeProbe = () => {
  delete globalThis.takeProbe;
  return () => (tooDeep ? maxDepth : missing);
};
