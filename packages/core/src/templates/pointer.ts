import type { TemplateManifest } from './types';

export const pointer: TemplateManifest = {
  id: 'pointer',
  name: 'Pointer',
  description: 'A mouse pointer (arrow, hand, pencil or text cursor) that moves along a path and clicks.',
  category: 'Annotate',
  defaultDurationInFrames: 75,
  fields: {
    style: { type: 'enum', values: ['arrow', 'hand', 'pencil', 'text'], default: 'arrow', label: 'Style' },
    color: { type: 'color', default: '#ffffff', label: 'Colour' },
    outline: { type: 'color', default: '#111111', label: 'Outline' },
    size: { type: 'number', min: 12, max: 400, step: 1, default: 64, label: 'Size (px)' },
    fromX: { type: 'number', min: -3000, max: 3000, step: 1, default: -300, label: 'From X (px)' },
    fromY: { type: 'number', min: -3000, max: 3000, step: 1, default: 200, label: 'From Y (px)' },
    toX: { type: 'number', min: -3000, max: 3000, step: 1, default: 80, label: 'To X (px)' },
    toY: { type: 'number', min: -3000, max: 3000, step: 1, default: -60, label: 'To Y (px)' },
    moveStart: { type: 'number', min: 0, max: 3000, step: 1, default: 6, label: 'Move start (frame)' },
    moveFrames: { type: 'number', min: 1, max: 600, step: 1, default: 30, label: 'Move frames' },
    curve: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.3, label: 'Curve' },
    clickAt: { type: 'number', min: 0, max: 3000, step: 1, default: 44, label: 'Click at (0 = no click)' },
  },
};
