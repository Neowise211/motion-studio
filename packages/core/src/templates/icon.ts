import type { TemplateManifest } from './types';

// Keep in sync with ICONS in packages/motion/src/templates/icons.ts (a test checks it).
const NAMES =
  'hash, chevronDown, chevronRight, close, minus, plus, pencil, expand, headphones, mic, micOff, video, screen, hand, smile, more, list, search, star, heart, check, checkSquare, square, doc, canvas, thread, bell, send, user, users, record';

export const icon: TemplateManifest = {
  id: 'icon',
  name: 'Icon',
  description:
    'One simple vector interface icon (chat, call, document and toolbar symbols), optionally on a round or rounded-square background, that can pop in. Drawn in code, so it is crisp at any size and takes any colour. ' +
    `Icon names: ${NAMES}.`,
  category: 'Interface',
  defaultDurationInFrames: 60,
  tags: ['icon', 'symbol', 'ui', 'button', 'interface', 'glyph'],
  examples: [
    { title: 'Microphone on a blue circle', props: { name: 'mic', background: 'circle', size: 96 } },
    {
      title: 'Red record dot, no background',
      props: { name: 'record', color: '#ef4444', size: 72, enter: 'fade' },
    },
  ],
  fields: {
    name: {
      type: 'text',
      default: 'star',
      maxLength: 32,
      multiline: false,
      label: 'Icon name',
      description:
        'Icon to draw; the full list of names is in the template description. Unknown names draw a plain square.',
    },
    color: {
      type: 'color',
      default: '#f4f4f6',
      label: 'Colour',
      description: 'Stroke colour of the icon (also the fill of filled icons and dots).',
    },
    size: {
      type: 'number',
      min: 16,
      max: 1200,
      step: 1,
      default: 64,
      label: 'Size',
      description:
        'Width and height of the icon box in frame pixels (1920x1080 frame; 48-96 is typical), including the background if there is one.',
    },
    x: {
      type: 'number',
      min: -2000,
      max: 2000,
      step: 1,
      default: 0,
      label: 'X offset',
      description: 'Horizontal position in pixels from the frame centre; positive is right.',
    },
    y: {
      type: 'number',
      min: -2000,
      max: 2000,
      step: 1,
      default: 0,
      label: 'Y offset',
      description: 'Vertical position in pixels from the frame centre; positive is down.',
    },
    strokeWidth: {
      type: 'number',
      min: 0.5,
      max: 6,
      step: 0.1,
      default: 2,
      label: 'Stroke width',
      description: 'Line thickness in icon units (the icon is 24 units wide); 1.5 is thin, 3 is bold.',
    },
    filled: {
      type: 'boolean',
      default: false,
      label: 'Filled',
      description:
        'Fill the closed shapes (star, heart, bell, mic) with the icon colour instead of outlining.',
    },
    background: {
      type: 'enum',
      values: ['none', 'circle', 'rounded'],
      default: 'none',
      label: 'Background',
      description: 'Shape drawn behind the icon: none, a circle or a rounded square.',
    },
    backgroundColor: {
      type: 'color',
      default: '#2563eb',
      label: 'Background colour',
      description: 'Fill colour of the background shape; ignored when the background is none.',
    },
    enter: {
      type: 'enum',
      values: ['none', 'pop', 'fade'],
      default: 'pop',
      label: 'Enter animation',
      description: 'How the icon appears: pop (spring scale with overshoot), fade, or none (always visible).',
    },
    enterStart: {
      type: 'number',
      min: 0,
      max: 3000,
      step: 1,
      default: 0,
      label: 'Enter start',
      description: 'Frame (clip-local) where the enter animation starts.',
    },
    enterFrames: {
      type: 'number',
      min: 1,
      max: 120,
      step: 1,
      default: 14,
      label: 'Enter length',
      description: 'Length of the enter animation in frames (30 frames are one second).',
    },
  },
};
