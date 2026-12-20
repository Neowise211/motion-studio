import type { TemplateManifest } from './types';

export const appWindow: TemplateManifest = {
  id: 'appWindow',
  name: 'App window',
  description:
    'A generic desktop app window mock: title bar, traffic lights, gradient body with an optional image, optional footer bar.',
  category: 'Interface',
  defaultDurationInFrames: 90,
  fields: {
    width: { type: 'number', min: 200, max: 1800, step: 10, default: 1100, label: 'Width (px)' },
    height: { type: 'number', min: 150, max: 1400, step: 10, default: 700, label: 'Height (px)' },
    radius: { type: 'number', min: 0, max: 60, step: 1, default: 22, label: 'Corner radius' },
    title: { type: 'text', default: 'Untitled', maxLength: 60, multiline: false, label: 'Title' },
    titleColor: { type: 'color', default: '#e6e6ee', label: 'Title colour' },
    barColor: { type: 'color', default: '#2b2b36', label: 'Bar colour' },
    barHeight: { type: 'number', min: 24, max: 120, step: 1, default: 56, label: 'Bar height' },
    trafficLights: { type: 'boolean', default: true, label: 'Traffic lights' },
    bodyFrom: { type: 'color', default: '#f6f7fb', label: 'Body from' },
    bodyTo: { type: 'color', default: '#dfe4f2', label: 'Body to' },
    bodyAngle: { type: 'number', min: 0, max: 360, step: 1, default: 160, label: 'Body angle (deg)' },
    image: { type: 'image', default: '', label: 'Body image' },
    shadow: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.5, label: 'Shadow' },
    footer: { type: 'boolean', default: false, label: 'Footer bar' },
    footerButtons: { type: 'number', min: 0, max: 5, step: 1, default: 3, label: 'Footer icon buttons' },
    buttonLabel: {
      type: 'text',
      default: 'Continue',
      maxLength: 30,
      multiline: false,
      label: 'Button label',
    },
    buttonColor: { type: 'color', default: '#3b82f6', label: 'Button colour' },
    entrance: { type: 'enum', values: ['none', 'pop', 'rise'], default: 'pop', label: 'Entrance' },
    enterFrames: { type: 'number', min: 1, max: 90, step: 1, default: 18, label: 'Entrance frames' },
  },
};
