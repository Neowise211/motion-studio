import type { TemplateManifest } from './types';
export const waveform: TemplateManifest = {
  id: 'waveform',
  name: 'Waveform',
  description: 'Deterministic audio-style bar visualiser.',
  category: 'Shapes',
  defaultDurationInFrames: 120,
  fields: {
    seed: { type: 'number', min: 0, max: 2147483647, step: 1, default: 7 },
    count: { type: 'number', min: 1, max: 128, step: 1, default: 40 },
    barWidth: { type: 'number', min: 1, max: 100, step: 1, default: 12 },
    gap: { type: 'number', min: 0, max: 100, step: 1, default: 6 },
    height: { type: 'number', min: 1, max: 1000, step: 1, default: 280 },
    radius: { type: 'number', min: 0, max: 100, step: 1, default: 6 },
    colorFrom: { type: 'color', default: '#7c3aed' },
    colorTo: { type: 'color', default: '#06b6d4' },
    amplitude: { type: 'number', min: 0, max: 1, step: 0.01, default: 0.8 },
    speed: { type: 'number', min: 0, max: 10, step: 0.1, default: 1 },
    taper: { type: 'number', min: 0, max: 1, step: 0.01, default: 0.35 },
    mirror: { type: 'boolean', default: true },
  },
};
