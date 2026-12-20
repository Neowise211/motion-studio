import { channelValueAt, materializeProps } from '@motion-studio/core';
import { TEMPLATES } from '@motion-studio/motion';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

const host = document.createElement('div');
host.id = 'annotation-fixture';
document.body.append(host);
const root = createRoot(host);
const rotation = {
  values: {},
  keys: {
    rotate: [
      { at: 0, value: 0, ease: 'linear' as const },
      { at: 10, value: 45, ease: 'linear' as const },
    ],
  },
};

export function render({
  id = 'typeText',
  text = 'iiii blue',
  mode = 'none',
  frame = 0,
  rotate = false,
  mount = 0,
  width = 900,
} = {}) {
  const definition = TEMPLATES[id];
  if (!definition) throw new Error(id);
  const Component = definition.component;
  const props = materializeProps(definition.fields, {
    ...(id === 'checkbox'
      ? { label: text }
      : { text, mode, cursor: false, charsPerSecond: 30, padding: 0, stagger: 1 }),
    fontSize: 56,
    highlight: 'blue',
    annotate: 'circle',
    annotateStart: 0,
    annotateFrames: 1,
  });
  const angle = rotate ? channelValueAt(rotation, 'rotate', frame) : 0;
  flushSync(() =>
    root.render(
      <div
        key={mount}
        style={{ position: 'relative', width, height: 500, transform: `scale(0.75) rotate(${angle}deg)` }}
      >
        <Component frame={frame} fps={30} width={width} height={500} duration={120} props={props} />
      </div>,
    ),
  );
}
