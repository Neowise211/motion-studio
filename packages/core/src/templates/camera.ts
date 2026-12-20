import type { TemplateManifest } from './types';

export const camera: TemplateManifest = {
  id: 'camera',
  name: 'Camera',
  description: 'Moves every layer below this clip as one camera group.',
  category: 'Camera',
  tags: ['camera', 'pan', 'zoom', 'move', 'blur'],
  examples: [
    { title: 'Zoom and rotate around a point left of centre', props: { originX: -200, originY: 0 } },
    { title: 'Camera move with motion blur', props: { motionBlur: true } },
  ],
  defaultDurationInFrames: 90,
  fields: {
    originX: {
      type: 'number',
      min: -10000,
      max: 10000,
      step: 1,
      default: 0,
      label: 'Origin X (px)',
      description:
        'Horizontal pivot for the camera zoom and rotation, in pixels from the frame centre; negative is left.',
    },
    originY: {
      type: 'number',
      min: -10000,
      max: 10000,
      step: 1,
      default: 0,
      label: 'Origin Y (px)',
      description:
        'Vertical pivot for the camera zoom and rotation, in pixels from the frame centre; negative is up.',
    },
    motionBlur: {
      type: 'boolean',
      default: false,
      label: 'Motion blur',
      description: 'Smear fast camera moves for a more natural feel; slightly slower to render.',
    },
  },
};
