import type { TemplateManifest } from './types';

export const CAPTION_CARD_STYLES = ['karaoke', 'pill', 'editorial', 'kineticPop'] as const;
export type CaptionCardStyle = (typeof CAPTION_CARD_STYLES)[number];

export const CAPTION_CARD_POSITIONS = ['bottom', 'center', 'top'] as const;
export type CaptionCardPosition = (typeof CAPTION_CARD_POSITIONS)[number];

export const captionCard: TemplateManifest = {
  id: 'captionCard',
  name: 'Caption card',
  description:
    'Styled, frame-driven social and promo captions with four presets: karaoke word highlight, bold pill, editorial lower-third, and kinetic pop.',
  category: 'Text',
  defaultDurationInFrames: 90,
  tags: ['caption', 'subtitle', 'karaoke', 'social', 'reels', 'shorts', 'srt', 'vtt'],
  examples: [
    {
      title: 'Karaoke highlight for vertical Reels',
      props: {
        text: 'Ship crisp motion in half the time',
        style: 'karaoke',
        fontSize: 64,
        position: 'bottom',
        wordsPerLine: 4,
      },
      durationInFrames: 90,
    },
    {
      title: 'Editorial lower-third caption',
      props: {
        text: 'Every frame renders deterministically from the timeline clock',
        style: 'editorial',
        fontSize: 44,
        highlightColor: '#38bdf8',
        align: 'left',
        position: 'bottom',
        wordsPerLine: 6,
      },
      durationInFrames: 120,
    },
    {
      title: 'Kinetic pop for Shorts hooks',
      props: {
        text: 'Stop scrolling and watch this',
        style: 'kineticPop',
        fontSize: 78,
        highlightColor: '#facc15',
        position: 'center',
        wordsPerLine: 3,
      },
      durationInFrames: 75,
    },
  ],
  fields: {
    text: {
      type: 'text',
      default: 'Make every frame count',
      maxLength: 500,
      multiline: true,
      label: 'Caption text',
      description: 'Caption copy shown on screen, up to 500 characters. Explicit line breaks are preserved.',
    },
    style: {
      type: 'enum',
      values: [...CAPTION_CARD_STYLES],
      default: 'karaoke',
      label: 'Preset style',
      description: 'Visual preset: karaoke word highlight, pill, editorial bar, or kineticPop.',
    },
    fontSize: {
      type: 'number',
      min: 18,
      max: 160,
      step: 1,
      default: 64,
      label: 'Font size',
      description: 'Caption font size in pixels, from 18 to 160.',
    },
    textColor: {
      type: 'color',
      default: '#ffffff',
      label: 'Text colour',
      description: 'Colour of inactive or standard caption words.',
    },
    highlightColor: {
      type: 'color',
      default: '#facc15',
      label: 'Highlight colour',
      description: 'Accent colour used for the active word pill, rule, or kinetic pop highlight.',
    },
    bgColor: {
      type: 'color',
      default: '#0f172a',
      label: 'Background colour',
      description: 'Base colour of the caption pill or backdrop container.',
    },
    activeTextColor: {
      type: 'color',
      default: '#0f172a',
      label: 'Active word text',
      description: 'Text colour drawn over the highlight pill in karaoke mode.',
    },
    maxWidth: {
      type: 'number',
      min: 20,
      max: 100,
      step: 1,
      default: 88,
      label: 'Max width (%)',
      description: 'Maximum caption container width as a percentage of the frame width.',
    },
    align: {
      type: 'enum',
      values: ['left', 'center', 'right'],
      default: 'center',
      label: 'Alignment',
      description: 'Horizontal text alignment inside the caption container.',
    },
    position: {
      type: 'enum',
      values: [...CAPTION_CARD_POSITIONS],
      default: 'bottom',
      label: 'Vertical position',
      description: 'Safe-area anchor position: bottom, center, or top.',
    },
    wordsPerLine: {
      type: 'number',
      min: 1,
      max: 12,
      step: 1,
      default: 5,
      label: 'Words per line',
      description: 'Maximum number of words grouped onto each displayed line.',
    },
  },
};
