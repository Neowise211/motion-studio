import type { TemplateManifest } from './types';

export const speedLines: TemplateManifest = {
  id: 'speedLines',
  name: 'Speed lines',
  description:
    'An energetic comic-promo overlay of radial, horizontal, or diagonal speed lines for punch-ins, reveals, and high-tempo beats.',
  category: 'Effects',
  defaultDurationInFrames: 60,
  tags: ['speed', 'lines', 'action', 'comic', 'radial', 'energy', 'reveal', 'kinetic'],
  fields: {
    style: {
      type: 'enum',
      values: ['radial', 'horizontal', 'diagonal'],
      default: 'radial',
      label: 'Style',
      description: 'Direction pattern of the speed lines.',
    },
    density: {
      type: 'number',
      min: 8,
      max: 160,
      step: 2,
      default: 64,
      label: 'Density',
      description: 'Total number of speed lines drawn across the frame.',
    },
    color: {
      type: 'color',
      default: '#ffffff',
      label: 'Colour',
      description: 'Fill colour of the speed lines.',
    },
    innerRadius: {
      type: 'number',
      min: 0.1,
      max: 0.95,
      step: 0.02,
      default: 0.44,
      label: 'Inner clear zone',
      description: 'Clear centre size as a fraction of the frame so the subject stays readable.',
    },
    speed: {
      type: 'number',
      min: 0,
      max: 4,
      step: 0.1,
      default: 1.2,
      label: 'Speed',
      description: 'Animation pace multiplier; 0 holds the lines still.',
    },
    opacity: {
      type: 'number',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.72,
      label: 'Opacity',
      description: 'Overall opacity of the speed-line overlay.',
    },
    seed: {
      type: 'number',
      min: 0,
      max: 9999,
      step: 1,
      default: 23,
      label: 'Seed',
      description: 'Deterministic seed controlling line spacing, lengths, and thickness.',
    },
  },
  examples: [
    { title: 'Radial punch-in speed lines', props: {} },
    {
      title: 'Horizontal rush streaks',
      props: { style: 'horizontal', density: 44, speed: 1.8, color: '#38bdf8' },
    },
    {
      title: 'Diagonal promo slash lines',
      props: { style: 'diagonal', density: 48, opacity: 0.6, color: '#facc15' },
    },
  ],
};
