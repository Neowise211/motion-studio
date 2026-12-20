import type { TemplateManifest } from './types';

export const background: TemplateManifest = {
  id: 'background',
  name: 'Background',
  description: 'Full-frame solid colour or gradient fill, for scene backgrounds under other clips.',
  category: 'Shapes',
  defaultDurationInFrames: 90,
  fields: {
    mode: { type: 'enum', values: ['solid', 'linear', 'radial'], default: 'solid', label: 'Fill' },
    color: { type: 'color', default: '#101014', label: 'Colour' },
    color2: { type: 'color', default: '#2a2a40', label: 'Second colour' },
    angle: { type: 'number', min: 0, max: 360, step: 1, default: 180, label: 'Angle (deg)' },
  },
};
