import type { Fields } from '../fields';
import type { TemplateExample } from './types';

/**
 * Fields of the `typeText` template for word-anchored effects (glitch, shimmer, bouncing dot), the text fill
 * (colour, gradient or a picture inside the letters) and the cursor style (bar or speech waveform).
 * Effects follow the measured word boxes, so they track any font, size and alignment.
 */
export const wordFxFields: Fields = {
  fx: {
    type: 'enum',
    values: ['none', 'glitch', 'shimmer', 'bounceDot'],
    default: 'none',
    label: 'Word effect',
    description:
      'Effect on the chosen words: glitch (digital tear with red/cyan split), shimmer (light band and ripple sweeping through) or bounceDot (a dot hopping along the word).',
  },
  fxWords: {
    type: 'text',
    default: '',
    maxLength: 256,
    multiline: false,
    label: 'Effect phrases',
    description:
      'Comma-separated words or phrases that get the effect, e.g. "faster, now". Empty uses the highlight list.',
  },
  fxStart: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 20,
    label: 'Effect start (frame)',
    description:
      'Frame (clip-local) where the effect starts; the word must already be typed or revealed by then.',
  },
  fxFrames: {
    type: 'number',
    min: 1,
    max: 600,
    step: 1,
    default: 24,
    label: 'Effect frames',
    description:
      'How many frames one run of the effect lasts, from 1 to 600. The word ends clean afterwards.',
  },
  fxColor: {
    type: 'color',
    default: '#7dd3fc',
    label: 'Effect colour',
    description: 'Colour of the glitch strike line, the shimmer light band and the bouncing dot.',
  },
  fxIntensity: {
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.8,
    label: 'Effect intensity',
    description:
      'Strength from 0 (invisible) to 1 (extreme): tear distance, ripple height, squash and stretch.',
  },
  fxRepeat: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 0,
    label: 'Effect repeat (frames)',
    description: 'Runs the effect again every this many frames after the start; 0 plays it once.',
  },
  fxHops: {
    type: 'number',
    min: 1,
    max: 12,
    step: 1,
    default: 4,
    label: 'Dot hops',
    description:
      'Number of hops of the bouncing dot inside the effect frames, from 1 to 12 (bounceDot only).',
  },
  fxSeed: {
    type: 'number',
    min: 0,
    max: 9999,
    step: 1,
    default: 11,
    label: 'Effect seed',
    description: 'Seed for the glitch pattern; the same seed always draws the same tears.',
  },
  fill: {
    type: 'enum',
    values: ['color', 'gradient', 'image'],
    default: 'color',
    label: 'Text fill',
    description:
      'What fills the letters: the text colour, the two-colour gradient, or a picture (fillImage) showing through the letters. "color" still uses the gradient when the gradient switch is on.',
  },
  fillImage: {
    type: 'image',
    default: '',
    label: 'Fill image',
    description:
      'Image asset shown inside the letters when Text fill is image. Empty falls back to the colour.',
  },
  fillImageScale: {
    type: 'number',
    min: 1,
    max: 5,
    step: 0.05,
    default: 1,
    label: 'Fill image scale',
    description: 'Zoom of the fill picture: 1 just covers the text block, 5 is five times larger.',
  },
  fillImageX: {
    type: 'number',
    min: -100,
    max: 100,
    step: 1,
    default: 0,
    label: 'Fill image pan X',
    description:
      'Horizontal pan of the fill picture in percent of its spare room: -100 left edge, 0 centred, 100 right edge.',
  },
  fillImageY: {
    type: 'number',
    min: -100,
    max: 100,
    step: 1,
    default: 0,
    label: 'Fill image pan Y',
    description:
      'Vertical pan of the fill picture in percent of its spare room: -100 top edge, 0 centred, 100 bottom edge.',
  },
  cursorStyle: {
    type: 'enum',
    values: ['bar', 'waveform'],
    default: 'bar',
    label: 'Cursor style',
    description:
      'bar is the plain typing caret; waveform adds a small animated speech waveform right after the caret.',
  },
  cursorBars: {
    type: 'number',
    min: 5,
    max: 9,
    step: 1,
    default: 7,
    label: 'Waveform bars',
    description: 'Number of bars of the cursor waveform, from 5 to 9.',
  },
};

export const wordFxTags = [
  'glitch',
  'shimmer',
  'bounce',
  'dot',
  'texture',
  'waveform',
  'speaking',
  'word effect',
];

export const wordFxExamples: TemplateExample[] = [
  {
    title: 'Glitch strike on a highlighted word',
    props: {
      text: 'Ship it before the glitch gets away.',
      mode: 'none',
      cursor: false,
      highlight: 'glitch',
      fx: 'glitch',
      fxStart: 15,
      fxFrames: 20,
      fxRepeat: 60,
    },
    durationInFrames: 120,
  },
  {
    title: 'Shimmer sweeping through a word',
    props: {
      text: 'Everything feels a little brighter.',
      mode: 'none',
      cursor: false,
      fx: 'shimmer',
      fxWords: 'brighter',
      fxStart: 12,
      fxFrames: 30,
    },
  },
  {
    title: 'Typing with a speech waveform cursor and a dot hopping over a word',
    props: {
      text: 'Say it out loud, then hop.',
      cursorStyle: 'waveform',
      fx: 'bounceDot',
      fxWords: 'hop',
      fxStart: 70,
      fxFrames: 18,
      fxHops: 3,
    },
  },
];
