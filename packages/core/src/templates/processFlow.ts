import type { TemplateManifest } from './types';

export const processFlow: TemplateManifest = {
  id: 'processFlow',
  name: 'Process Flow',
  description:
    'Animated 3-to-5 step workflow diagram with sleek rounded cards, self-drawing SVG connector arrows, and sequential step highlight pulses. Lays out horizontally on 16:9 and vertically on 9:16.',
  category: 'Infographic',
  defaultDurationInFrames: 150,
  tags: [
    'process',
    'flow',
    'workflow',
    'steps',
    'diagram',
    'arrows',
    'timeline',
    'roadmap',
    'editorial',
    'infographic',
  ],
  examples: [
    {
      title: 'Four-stage production workflow',
      props: {
        title: 'Production Workflow',
        subtitle: 'From concept to final master in four stages',
      },
    },
    {
      title: 'Three-step quick overview',
      props: {
        title: 'How It Works',
        subtitle: 'Three simple steps from start to finish',
        steps:
          'Plan :: Map your story beats | Build :: Assemble modular scenes | Share :: Export crisp frames',
        accentColor: '#2dd4bf',
        secondaryAccent: '#38bdf8',
      },
    },
  ],
  fields: {
    title: {
      type: 'text',
      default: 'Production Workflow',
      maxLength: 80,
      multiline: false,
      label: 'Title',
      description: 'Headline shown above the workflow diagram.',
    },
    subtitle: {
      type: 'text',
      default: 'From concept to final master in four stages',
      maxLength: 140,
      multiline: false,
      label: 'Subtitle',
      description: 'Short explanatory line beneath the headline.',
    },
    steps: {
      type: 'text',
      default:
        'Brief :: Define goals and key scenes | Design :: Craft layouts and typography | Animate :: Build frame-driven motion | Export :: Render sharp video outputs',
      maxLength: 512,
      multiline: true,
      label: 'Steps',
      description:
        'Pipe-separated 3 to 5 steps formatted as "Title :: Caption". Extra items beyond 5 are ignored.',
    },
    bgColor: {
      type: 'color',
      default: '#0b0e14',
      label: 'Background colour',
      description: 'Backdrop colour behind the diagram.',
    },
    cardColor: {
      type: 'color',
      default: '#151a25',
      label: 'Card colour',
      description: 'Fill colour of each step card.',
    },
    textColor: {
      type: 'color',
      default: '#f8fafc',
      label: 'Text colour',
      description: 'Primary colour for titles and step headings.',
    },
    mutedColor: {
      type: 'color',
      default: '#94a3b8',
      label: 'Muted colour',
      description: 'Secondary colour for subtitle and step captions.',
    },
    accentColor: {
      type: 'color',
      default: '#818cf8',
      label: 'Accent colour',
      description: 'Primary highlight colour for pulses and arrow starts.',
    },
    secondaryAccent: {
      type: 'color',
      default: '#38bdf8',
      label: 'Secondary accent',
      description: 'Gradient end colour for connector arrows and step badges.',
    },
    showNumbers: {
      type: 'boolean',
      default: true,
      label: 'Show step numbers',
      description: 'Display zero-padded step indices (01, 02, ...) inside each card.',
    },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Inter', 'Plus Jakarta Sans', 'Lato'],
      default: 'Inter',
      label: 'Font',
      description: 'Bundled typeface used for all diagram text.',
    },
    startFrame: {
      type: 'number',
      min: 0,
      max: 3000,
      step: 1,
      default: 0,
      label: 'Start frame',
      description: 'Clip-local frame where the first step animates in.',
    },
    stepFrames: {
      type: 'number',
      min: 6,
      max: 90,
      step: 1,
      default: 22,
      label: 'Step interval (frames)',
      description: 'Duration in frames allocated to each step card and its connecting arrow.',
    },
    scale: {
      type: 'number',
      min: 0.5,
      max: 1.5,
      step: 0.05,
      default: 1,
      label: 'Scale',
      description: 'Overall scale multiplier for the workflow layout.',
    },
  },
};
