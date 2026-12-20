import type { TemplateManifest } from './types';
import { annotateFields } from './typeText';

export const checkbox: TemplateManifest = {
  id: 'checkbox',
  name: 'Checkbox',
  description: 'A to-do line: a checkbox with a text label, whose tick can draw in at a chosen frame.',
  category: 'Annotate',
  defaultDurationInFrames: 75,
  fields: {
    label: {
      type: 'text',
      default: 'Ship the first draft',
      maxLength: 120,
      multiline: false,
      label: 'Label',
    },
    checked: { type: 'boolean', default: true, label: 'Checked (final state)' },
    checkAt: {
      type: 'number',
      min: 0,
      max: 3000,
      step: 1,
      default: 24,
      label: 'Tick at (0 = never animates)',
    },
    boxColor: { type: 'color', default: '#8a8fa3', label: 'Box colour' },
    tickColor: { type: 'color', default: '#ffffff', label: 'Tick colour' },
    fillWhenChecked: { type: 'boolean', default: true, label: 'Fill box when checked' },
    color: { type: 'color', default: '#f4f4f6', label: 'Text colour' },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'],
      default: 'Figtree',
      label: 'Font',
    },
    fontSize: { type: 'number', min: 12, max: 240, step: 1, default: 56, label: 'Font size' },
    fontWeight: { type: 'number', min: 100, max: 900, step: 100, default: 600, label: 'Font weight' },
    highlight: {
      type: 'text',
      default: '',
      maxLength: 120,
      multiline: false,
      label: 'Highlight words (comma-separated)',
    },
    highlightColor: { type: 'color', default: '#ffd166', label: 'Highlight colour' },
    ...annotateFields,
  },
};
