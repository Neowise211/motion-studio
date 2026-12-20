import type { TemplateManifest } from './types';

export const timelineRoadmap: TemplateManifest = {
  id: 'timelineRoadmap',
  name: 'Timeline roadmap',
  description:
    'Animated horizontal (16:9) or vertical (9:16) milestone roadmap with a self-drawing progress connector line, pulsing active milestone node, checkmarks on completed steps, and staggered label reveals.',
  category: 'Interface',
  defaultDurationInFrames: 120,
  tags: ['timeline', 'roadmap', 'milestones', 'launch', 'progress', 'product'],
  examples: [
    {
      title: 'Four-stage launch roadmap',
      props: {
        title: 'Release Roadmap',
        milestones:
          'Alpha :: Core engine live | Beta :: Public preview | RC :: Performance pass | Launch :: General release',
        activeStep: 3,
        theme: 'dark',
      },
    },
    {
      title: 'Light vertical roadmap',
      props: {
        milestones:
          'Q1 :: Research & spec | Q2 :: Prototype build | Q3 :: Pilot rollout | Q4 :: Full release',
        layout: 'vertical',
        activeStep: 2,
        theme: 'light',
        accentColor: '#2563eb',
      },
    },
  ],
  fields: {
    milestones: {
      type: 'text',
      default:
        'Alpha :: Core engine live | Beta :: Public preview | RC :: Performance pass | Launch :: General release',
      maxLength: 512,
      multiline: true,
      label: 'Milestones',
      description: 'Milestones separated by | (or newline), each formatted as Label :: Detail.',
    },
    title: {
      type: 'text',
      default: '',
      maxLength: 80,
      multiline: false,
      label: 'Heading',
      description: 'Optional heading displayed above the roadmap.',
    },
    layout: {
      type: 'enum',
      values: ['auto', 'horizontal', 'vertical'],
      default: 'auto',
      label: 'Layout',
      description: 'Auto uses horizontal in 16:9 and vertical in 9:16.',
    },
    activeStep: {
      type: 'number',
      min: 0,
      max: 6,
      step: 1,
      default: 3,
      label: 'Active step',
      description:
        '1-based index of the pulsing active milestone; earlier steps show checkmarks, 0 marks none.',
    },
    theme: {
      type: 'enum',
      values: ['dark', 'light'],
      default: 'dark',
      label: 'Theme',
      description: 'Surface text and track colour theme.',
    },
    accentColor: {
      type: 'color',
      default: '#38bdf8',
      label: 'Accent colour',
      description: 'Colour for the progress connector line and pulsing active node.',
    },
    completedColor: {
      type: 'color',
      default: '#22c55e',
      label: 'Completed colour',
      description: 'Colour for completed milestone badges and checkmarks.',
    },
    showPulse: {
      type: 'boolean',
      default: true,
      label: 'Pulse active node',
      description: 'Animate a gentle frame-driven pulse ring on the active milestone.',
    },
    startFrame: {
      type: 'number',
      min: 0,
      max: 300,
      step: 1,
      default: 6,
      label: 'Start frame',
      description: 'Frame when the connector line begins drawing.',
    },
    drawFrames: {
      type: 'number',
      min: 6,
      max: 240,
      step: 1,
      default: 72,
      label: 'Draw frames',
      description: 'Frames taken for the connector line to draw through all milestones.',
    },
    x: {
      type: 'number',
      min: -2000,
      max: 2000,
      step: 1,
      default: 0,
      label: 'Horizontal offset (px)',
      description: 'Offset from frame centre in pixels.',
    },
    y: {
      type: 'number',
      min: -2000,
      max: 2000,
      step: 1,
      default: 0,
      label: 'Vertical offset (px)',
      description: 'Offset from frame centre in pixels.',
    },
    width: {
      type: 'number',
      min: 0,
      max: 1800,
      step: 10,
      default: 0,
      label: 'Container width (px)',
      description: 'Roadmap width in pixels; 0 auto-sizes for 16:9 and 9:16.',
    },
  },
};
