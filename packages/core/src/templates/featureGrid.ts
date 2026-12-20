import type { TemplateManifest } from './types';

export const featureGrid: TemplateManifest = {
  id: 'featureGrid',
  name: 'Feature Grid',
  description:
    'An animated 2x2 or 3-column bento feature grid with staggered overshoot card pop-ins, elevated borders, optional spotlight cycling by frame, and automatic portrait stacking in 9:16. Encode 2 to 6 cards as pipe-separated `icon :: Title :: Description` entries.',
  category: 'Launch',
  defaultDurationInFrames: 150,
  tags: ['features', 'bento', 'grid', 'cards', 'launch', 'product', 'highlights'],
  examples: [
    {
      title: 'Four-card product bento with spotlight',
      props: {
        title: 'Built for momentum',
        spotlight: true,
        spotlightInterval: 30,
      },
    },
    {
      title: 'Three-column launch highlights',
      props: {
        title: 'What is new in 2.0',
        subtitle: 'Faster rendering, cleaner controls, zero guesswork.',
        columns: '3',
        items:
          'star :: Instant preview :: Scrub frames with zero lag across long timelines | check :: Exact exports :: Frame-accurate renders that match every preview | users :: Shared kits :: Keep colors, type, and layouts in sync',
      },
    },
  ],
  fields: {
    title: {
      type: 'text',
      default: 'Built for speed',
      maxLength: 80,
      multiline: false,
      label: 'Title',
      description: 'Headline shown above the feature grid.',
    },
    subtitle: {
      type: 'text',
      default: 'Everything your team needs to ship faster',
      maxLength: 140,
      multiline: false,
      label: 'Subtitle',
      description: 'Optional supporting line under the headline.',
    },
    items: {
      type: 'text',
      default:
        'star :: Instant sync :: Real-time updates across every workspace | check :: Frame accurate :: Deterministic output on every single render | bell :: Smart alerts :: Catch layout regressions before launch day | users :: Team ready :: Shared libraries with clean role permissions',
      maxLength: 512,
      multiline: true,
      label: 'Feature items',
      description: 'Pipe-separated cards formatted as `icon :: Title :: Description` (2 to 6 items).',
    },
    columns: {
      type: 'enum',
      values: ['auto', '2', '3'],
      default: 'auto',
      label: 'Columns (landscape)',
      description: 'Landscape column count. Portrait 9:16 stacks to 1 or 2 columns automatically.',
    },
    spotlight: {
      type: 'boolean',
      default: true,
      label: 'Spotlight cycle',
      description: 'Cycle an active highlight border and glow across cards by frame.',
    },
    spotlightInterval: {
      type: 'number',
      min: 10,
      max: 180,
      step: 1,
      default: 30,
      label: 'Spotlight interval (frames)',
      description: 'Frames each card stays highlighted before moving to the next.',
    },
    staggerFrames: {
      type: 'number',
      min: 0,
      max: 30,
      step: 1,
      default: 6,
      label: 'Card stagger (frames)',
      description: 'Delay between consecutive card entrance pop-ins.',
    },
    enterFrames: {
      type: 'number',
      min: 6,
      max: 60,
      step: 1,
      default: 18,
      label: 'Enter duration (frames)',
      description: 'Duration of each card pop-in animation in frames.',
    },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Inter', 'Plus Jakarta Sans', 'Lato'],
      default: 'Plus Jakarta Sans',
      label: 'Font',
      description: 'Bundled typeface for titles and descriptions.',
    },
    bgColor: {
      type: 'color',
      default: '#09090b',
      label: 'Background colour',
      description: 'Frame background colour when showBackground is enabled.',
    },
    surfaceColor: {
      type: 'color',
      default: '#14141a',
      label: 'Card surface colour',
      description: 'Base fill colour for feature cards.',
    },
    textColor: {
      type: 'color',
      default: '#f4f4f5',
      label: 'Text colour',
      description: 'Primary heading and card title colour.',
    },
    mutedColor: {
      type: 'color',
      default: '#a1a1aa',
      label: 'Muted text colour',
      description: 'Subtitle and card description colour.',
    },
    accentColor: {
      type: 'color',
      default: '#6366f1',
      label: 'Accent colour',
      description: 'Icon badge tint, header dot, and spotlight glow colour.',
    },
    borderColor: {
      type: 'color',
      default: '#27272a',
      label: 'Card border colour',
      description: 'Resting hairline border colour for inactive cards.',
    },
    showBackground: {
      type: 'boolean',
      default: true,
      label: 'Show background',
      description: 'Fill the full frame behind the grid; turn off to layer over footage.',
    },
  },
};
