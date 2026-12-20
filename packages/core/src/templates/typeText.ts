import type { Fields } from '../fields';
import type { TemplateManifest } from './types';

/** Fields shared by templates that can draw a hand-drawn stroke around phrases of their text. */
export const annotateFields: Fields = {
  annotate: {
    type: 'enum',
    values: ['none', 'circle', 'underline', 'box'],
    default: 'none',
    label: 'Annotate',
  },
  annotateWords: {
    type: 'text',
    default: '',
    maxLength: 256,
    multiline: false,
    label: 'Annotate phrases (comma-separated, empty = highlight list)',
  },
  annotateColor: { type: 'color', default: '#e5484d', label: 'Annotation colour' },
  annotateWidth: { type: 'number', min: 1, max: 60, step: 1, default: 6, label: 'Annotation stroke width' },
  annotateStart: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 20,
    label: 'Annotation start (frame)',
  },
  annotateFrames: { type: 'number', min: 1, max: 600, step: 1, default: 24, label: 'Annotation draw frames' },
  annotateEraseStart: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 0,
    label: 'Annotation erase start (0 = never)',
  },
  annotateEraseFrames: {
    type: 'number',
    min: 1,
    max: 600,
    step: 1,
    default: 15,
    label: 'Annotation erase frames',
  },
  annotatePadding: { type: 'number', min: 0, max: 100, step: 1, default: 8, label: 'Annotation padding' },
  annotateSeed: { type: 'number', min: 0, max: 9999, step: 1, default: 7, label: 'Annotation seed' },
};

export const secondHighlightFields: Fields = {
  highlight2: {
    type: 'text',
    default: '',
    maxLength: 256,
    multiline: false,
    label: 'Second highlight set',
  },
  highlightColor2: { type: 'color', default: '#4cc9f0', label: 'Second highlight colour' },
};

export const typeText: TemplateManifest = {
  id: 'typeText',
  name: 'Type Text',
  description: 'Frame-driven typing, word reveal, fade, or static text with highlights.',
  category: 'Text',
  defaultDurationInFrames: 120,
  fields: {
    text: { type: 'text', default: 'Make every frame count.', maxLength: 512, multiline: true },
    mode: { type: 'enum', values: ['type', 'words', 'fade', 'none'], default: 'type' },
    startFrame: { type: 'number', min: 0, max: 10000, step: 1, default: 0 },
    charsPerSecond: { type: 'number', min: 0.1, max: 120, step: 0.1, default: 24 },
    stagger: { type: 'number', min: 0, max: 120, step: 1, default: 5 },
    cursor: { type: 'boolean', default: true },
    cursorColor: { type: 'color', default: '#ffffff' },
    color: { type: 'color', default: '#ffffff' },
    highlight: { type: 'text', default: '', maxLength: 256, multiline: false },
    highlightColor: { type: 'color', default: '#ffd166' },
    ...secondHighlightFields,
    highlightUntil: { type: 'number', min: 0, max: 10000, step: 1, default: 0 },
    gradient: { type: 'boolean', default: false },
    gradientFrom: { type: 'color', default: '#7c3aed' },
    gradientTo: { type: 'color', default: '#06b6d4' },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Inter', 'Plus Jakarta Sans', 'Lato'],
      default: 'Figtree',
    },
    fontSize: { type: 'number', min: 8, max: 300, step: 1, default: 64 },
    fontWeight: { type: 'enum', values: ['400', '500', '600', '700'], default: '600' },
    letterSpacing: { type: 'number', min: -10, max: 30, step: 0.1, default: 0 },
    align: { type: 'enum', values: ['left', 'center', 'right'], default: 'center' },
    vertical: { type: 'enum', values: ['top', 'center', 'bottom'], default: 'center' },
    padding: { type: 'number', min: 0, max: 300, step: 1, default: 64 },
    background: { type: 'color', default: '#101014' },
    transparent: { type: 'boolean', default: true },
    ...annotateFields,
  },
};
