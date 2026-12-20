import type { TemplateManifest } from './types';

export const pricingCard: TemplateManifest = {
  id: 'pricingCard',
  name: 'Pricing Card',
  description:
    'A SaaS pricing comparison showcase with 1 to 3 tier cards, a highlighted recommended tier with an animated gradient ring and elevated shadow, and staggered checkmark feature reveals. Encode tiers as pipe-separated `Name :: Price :: Period :: Badge :: Features`.',
  category: 'Launch',
  defaultDurationInFrames: 150,
  tags: ['pricing', 'saas', 'tiers', 'plans', 'comparison', 'launch', 'card'],
  examples: [
    {
      title: 'Three-tier launch comparison',
      props: {
        title: 'Simple, transparent pricing',
        highlightIndex: 1,
      },
    },
    {
      title: 'Two-plan starter and pro',
      props: {
        title: 'Choose your plan',
        subtitle: 'Switch plans anytime with no lock-in.',
        highlightIndex: 1,
        tiers:
          'Solo :: $12 :: /mo :: :: 10 projects, 1080p export, Email support | Studio :: $39 :: /mo :: Best Value :: Unlimited projects, 4K export, Brand presets, Priority queue',
        accentColor: '#10b981',
        accentColor2: '#06b6d4',
      },
    },
  ],
  fields: {
    title: {
      type: 'text',
      default: 'Simple, transparent pricing',
      maxLength: 80,
      multiline: false,
      label: 'Title',
      description: 'Headline shown above the pricing cards.',
    },
    subtitle: {
      type: 'text',
      default: 'Start free and scale as your audience grows',
      maxLength: 140,
      multiline: false,
      label: 'Subtitle',
      description: 'Optional supporting copy under the headline.',
    },
    tiers: {
      type: 'text',
      default:
        'Starter :: $0 :: /mo :: :: 3 projects, 1080p export, Standard templates | Pro :: $24 :: /mo :: Recommended :: Unlimited projects, 4K export, Full template pack, Priority rendering | Team :: $79 :: /mo :: :: Shared workspace, Custom brand kit, Dedicated support',
      maxLength: 512,
      multiline: true,
      label: 'Tiers',
      description:
        'Pipe-separated plans formatted as `Name :: Price :: Period :: Badge :: Feature 1, Feature 2` (1 to 3 plans).',
    },
    highlightIndex: {
      type: 'number',
      min: -1,
      max: 2,
      step: 1,
      default: 1,
      label: 'Highlighted tier index',
      description: 'Zero-based index of the recommended card with a glowing ring (-1 for none).',
    },
    ctaLabel: {
      type: 'text',
      default: 'Get started',
      maxLength: 32,
      multiline: false,
      label: 'Button label',
      description: 'Call-to-action button label at the bottom of each card.',
    },
    staggerFrames: {
      type: 'number',
      min: 0,
      max: 30,
      step: 1,
      default: 7,
      label: 'Card stagger (frames)',
      description: 'Delay in frames between consecutive tier cards entering.',
    },
    checkStagger: {
      type: 'number',
      min: 1,
      max: 15,
      step: 1,
      default: 4,
      label: 'Checklist stagger (frames)',
      description: 'Delay in frames between checkmark feature reveals inside each card.',
    },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Inter', 'Plus Jakarta Sans', 'Lato'],
      default: 'Plus Jakarta Sans',
      label: 'Font',
      description: 'Bundled typeface for titles, prices, and features.',
    },
    bgColor: {
      type: 'color',
      default: '#0b0d14',
      label: 'Background colour',
      description: 'Frame background colour when showBackground is enabled.',
    },
    surfaceColor: {
      type: 'color',
      default: '#131722',
      label: 'Card surface colour',
      description: 'Base fill colour for pricing cards.',
    },
    textColor: {
      type: 'color',
      default: '#f8fafc',
      label: 'Text colour',
      description: 'Primary heading, price, and feature text colour.',
    },
    mutedColor: {
      type: 'color',
      default: '#94a3b8',
      label: 'Muted text colour',
      description: 'Subtitle and billing period text colour.',
    },
    accentColor: {
      type: 'color',
      default: '#38bdf8',
      label: 'Primary accent colour',
      description: 'Start colour of the highlighted ring, badge, and checkmark tint.',
    },
    accentColor2: {
      type: 'color',
      default: '#818cf8',
      label: 'Secondary accent colour',
      description: 'End colour of the highlighted gradient ring and CTA button.',
    },
    showBackground: {
      type: 'boolean',
      default: true,
      label: 'Show background',
      description: 'Fill the full frame behind the pricing cards; turn off to layer over footage.',
    },
  },
};
