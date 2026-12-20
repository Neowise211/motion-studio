import type { TemplateManifest } from './types';

export const imageCard: TemplateManifest = {
  id: 'imageCard',
  name: 'Image card',
  description:
    'An image in a rounded card with border, shadow, optional name tag, entrance and a gentle float.',
  category: 'Image',
  defaultDurationInFrames: 90,
  fields: {
    image: { type: 'image', default: '', label: 'Image' },
    width: { type: 'number', min: 100, max: 1800, step: 10, default: 640, label: 'Width (px)' },
    height: { type: 'number', min: 100, max: 1400, step: 10, default: 480, label: 'Height (px)' },
    radius: { type: 'number', min: 0, max: 120, step: 1, default: 28, label: 'Corner radius' },
    background: { type: 'color', default: '#ffffff', label: 'Background' },
    padding: { type: 'number', min: 0, max: 80, step: 1, default: 12, label: 'Padding' },
    borderColor: { type: 'color', default: '#e5e7eb', label: 'Border colour' },
    borderWidth: { type: 'number', min: 0, max: 24, step: 1, default: 2, label: 'Border width' },
    shadow: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.5, label: 'Shadow' },
    label: { type: 'text', default: 'Name', maxLength: 40, multiline: false, label: 'Label (empty = none)' },
    labelColor: { type: 'color', default: '#ffffff', label: 'Label colour' },
    entrance: { type: 'enum', values: ['none', 'pop', 'rise', 'fade'], default: 'pop', label: 'Entrance' },
    enterStart: { type: 'number', min: 0, max: 600, step: 1, default: 0, label: 'Entrance start' },
    enterFrames: { type: 'number', min: 1, max: 90, step: 1, default: 20, label: 'Entrance frames' },
    float: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.3, label: 'Float' },
  },
};
