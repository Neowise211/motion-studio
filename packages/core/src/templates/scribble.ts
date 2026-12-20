import type { TemplateManifest } from './types';

export const scribble: TemplateManifest = {
  id: 'scribble',
  name: 'Scribble',
  description: 'A hand-drawn marker stroke that draws itself on: circle, underline, box or arrow.',
  category: 'Annotate',
  defaultDurationInFrames: 75,
  fields: {
    shape: {
      type: 'enum',
      values: ['ellipse', 'underline', 'box', 'arrow'],
      default: 'ellipse',
      label: 'Shape',
    },
    width: { type: 'number', min: 20, max: 1800, step: 1, default: 520, label: 'Width (px)' },
    height: { type: 'number', min: 20, max: 1800, step: 1, default: 260, label: 'Height (px)' },
    color: { type: 'color', default: '#e5484d', label: 'Colour' },
    strokeWidth: { type: 'number', min: 1, max: 60, step: 1, default: 10, label: 'Stroke width' },
    roughness: { type: 'number', min: 0, max: 1, step: 0.05, default: 0.4, label: 'Roughness' },
    loops: {
      type: 'number',
      min: 1,
      max: 1.4,
      step: 0.05,
      default: 1.15,
      label: 'Loops (ellipse overshoot)',
    },
    rotation: { type: 'number', min: -180, max: 180, step: 1, default: -4, label: 'Rotation (deg)' },
    seed: { type: 'number', min: 0, max: 9999, step: 1, default: 7, label: 'Seed' },
    drawStart: { type: 'number', min: 0, max: 3000, step: 1, default: 6, label: 'Draw start (frame)' },
    drawFrames: { type: 'number', min: 1, max: 600, step: 1, default: 24, label: 'Draw frames' },
    eraseStart: { type: 'number', min: 0, max: 3000, step: 1, default: 0, label: 'Erase start (0 = never)' },
    eraseFrames: { type: 'number', min: 1, max: 600, step: 1, default: 15, label: 'Erase frames' },
  },
};
