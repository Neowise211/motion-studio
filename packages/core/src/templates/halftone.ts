import type { TemplateManifest } from './types';

export const halftone: TemplateManifest = {
  id: 'halftone',
  name: 'Halftone',
  description:
    'An image as a halftone dot screen, with an animated blend back to the original and a wavy reveal from the bottom.',
  category: 'Image',
  defaultDurationInFrames: 120,
  fields: {
    image: { type: 'image', default: '', label: 'Image' },
    width: { type: 'number', min: 100, max: 1920, step: 10, default: 1280, label: 'Width (px)' },
    height: { type: 'number', min: 100, max: 1920, step: 10, default: 720, label: 'Height (px)' },
    radius: { type: 'number', min: 0, max: 120, step: 1, default: 0, label: 'Corner radius' },
    angle: { type: 'number', min: 0, max: 90, step: 1, default: 45, label: 'Screen angle (deg)' },
    cell: { type: 'number', min: 4, max: 64, step: 1, default: 12, label: 'Cell size (px)' },
    mode: { type: 'enum', values: ['luminance', 'uniform'], default: 'luminance', label: 'Dot size' },
    density: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.5, label: 'Uniform dot size' },
    inkColor: { type: 'color', default: '#111111', label: 'Ink' },
    paperColor: { type: 'color', default: '#f4efe6', label: 'Paper' },
    mix: { type: 'number', min: 0, max: 1, step: 0.05, default: 0, label: 'Mix (0 halftone, 1 original)' },
    mixTo: { type: 'number', min: 0, max: 1, step: 0.05, default: 1, label: 'Mix at end' },
    mixStart: { type: 'number', min: 0, max: 600, step: 1, default: 50, label: 'Mix start' },
    mixFrames: { type: 'number', min: 0, max: 300, step: 1, default: 40, label: 'Mix frames (0 = hold)' },
    reveal: { type: 'enum', values: ['none', 'wave'], default: 'wave', label: 'Reveal' },
    revealStart: { type: 'number', min: 0, max: 600, step: 1, default: 0, label: 'Reveal start' },
    revealFrames: { type: 'number', min: 1, max: 300, step: 1, default: 36, label: 'Reveal frames' },
    waveAmplitude: { type: 'number', min: 0, max: 200, step: 1, default: 40, label: 'Wave amplitude (px)' },
    waveFrequency: { type: 'number', min: 0.5, max: 12, step: 0.5, default: 2, label: 'Wave frequency' },
  },
};
