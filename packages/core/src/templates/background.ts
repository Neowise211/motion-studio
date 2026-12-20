import type { TemplateManifest } from './types';

export const background: TemplateManifest = {
  id: 'background',
  name: 'Background',
  description: 'Full-frame solid colour or gradient fill, for scene backgrounds under other clips.',
  category: 'Shapes',
  tags: ['background', 'gradient', 'solid', 'fill', 'color'],
  examples: [
    {
      title: 'Deep blue vertical gradient',
      props: { mode: 'linear', color: '#0b1020', color2: '#2b3a8f', angle: 180 },
    },
    { title: 'Soft radial spotlight', props: { mode: 'radial', color: '#1a1a2e', color2: '#05050a' } },
  ],
  defaultDurationInFrames: 90,
  fields: {
    mode: {
      type: 'enum',
      values: ['solid', 'linear', 'radial'],
      default: 'solid',
      label: 'Fill',
      description:
        'Solid uses one colour, linear blends the two colours along an angle, radial blends outward from the centre.',
    },
    color: {
      type: 'color',
      default: '#101014',
      label: 'Colour',
      description: 'Main fill colour; the start colour of a gradient.',
    },
    color2: {
      type: 'color',
      default: '#2a2a40',
      label: 'Second colour',
      description: 'End colour of a gradient; ignored when Fill is solid.',
    },
    angle: {
      type: 'number',
      min: 0,
      max: 360,
      step: 1,
      default: 180,
      label: 'Angle (deg)',
      description: 'Direction of the linear gradient in degrees, 0 to 360 (180 runs top to bottom).',
    },
  },
};
