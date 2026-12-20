import type { TemplateManifest } from './types';

export const pill: TemplateManifest = {
  id: 'pill',
  name: 'Pill',
  description:
    'A rounded label chip with an optional status dot and chevron. The label and dot can switch at a frame, with a press effect.',
  category: 'Interface',
  defaultDurationInFrames: 90,
  fields: {
    label: { type: 'text', default: 'Auto', maxLength: 40, multiline: false, label: 'Label' },
    labelAfter: { type: 'text', default: 'On', maxLength: 40, multiline: false, label: 'Label after switch' },
    switchAt: {
      type: 'number',
      min: 0,
      max: 900,
      step: 1,
      default: 45,
      label: 'Switch at frame (0 = never)',
    },
    dot: { type: 'boolean', default: true, label: 'Dot' },
    dotColorOff: { type: 'color', default: '#9ca3af', label: 'Dot colour (off)' },
    dotColorOn: { type: 'color', default: '#22c55e', label: 'Dot colour (on)' },
    chevron: { type: 'boolean', default: false, label: 'Chevron' },
    background: { type: 'color', default: '#ffffff', label: 'Background' },
    color: { type: 'color', default: '#111827', label: 'Text colour' },
    borderColor: { type: 'color', default: '#e5e7eb', label: 'Border colour' },
    fontSize: { type: 'number', min: 10, max: 160, step: 1, default: 36, label: 'Font size' },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'],
      default: 'Inter',
      label: 'Font',
    },
    padding: { type: 'number', min: 4, max: 120, step: 1, default: 22, label: 'Padding' },
    pressAt: { type: 'number', min: 0, max: 900, step: 1, default: 42, label: 'Press at frame (0 = none)' },
  },
};
