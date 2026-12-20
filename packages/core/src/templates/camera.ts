import type { TemplateManifest } from './types';

export const camera: TemplateManifest = {
  id: 'camera',
  name: 'Camera',
  description: 'Moves every layer below this clip as one camera group.',
  category: 'Camera',
  defaultDurationInFrames: 90,
  fields: {
    originX: { type: 'number', min: -10000, max: 10000, step: 1, default: 0, label: 'Origin X (px)' },
    originY: { type: 'number', min: -10000, max: 10000, step: 1, default: 0, label: 'Origin Y (px)' },
    motionBlur: { type: 'boolean', default: false, label: 'Motion blur' },
  },
};
