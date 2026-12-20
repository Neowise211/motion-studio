import type { Field, Fields } from '../fields';
import type { TemplateManifest } from './types';

const COLORS = ['#6366f1', '#f97316', '#10b981', '#ec4899', '#0ea5e9'];
const INITIALS = ['AL', 'JR', 'MK', 'SO', 'TB'];

const perAvatar: Fields = {};
for (let i = 1; i <= 5; i++) {
  const field = (f: Field) => f;
  perAvatar[`image${i}`] = field({
    type: 'image',
    default: '',
    label: `Image ${i}`,
    description: `Image asset id for avatar ${i}; leave empty to draw its initials.`,
  });
  perAvatar[`initials${i}`] = field({
    type: 'text',
    default: INITIALS[i - 1] as string,
    maxLength: 3,
    multiline: false,
    label: `Initials ${i}`,
    description: `One to three letters for avatar ${i} when it has no image.`,
  });
  perAvatar[`color${i}`] = field({
    type: 'color',
    default: COLORS[i - 1] as string,
    label: `Colour ${i}`,
    description: `Fill colour of avatar ${i} behind its initials.`,
  });
}

export const avatarStack: TemplateManifest = {
  id: 'avatarStack',
  name: 'Avatar Stack',
  description:
    'Two to five overlapping round or rounded-square avatars (images or coloured initials) with an optional count badge such as "+3". They pop in one after another.',
  category: 'People',
  tags: ['avatar', 'avatars', 'stack', 'team', 'people', 'users', 'group', 'collaborators', 'badge'],
  defaultDurationInFrames: 90,
  examples: [
    { title: 'Four overlapping circles with a "+3" badge', props: {} },
    {
      title: 'Three rounded squares, no badge, slow stagger',
      props: { avatars: 3, shape: 'roundedSquare', count: '', stagger: 10 },
    },
  ],
  fields: {
    avatars: {
      type: 'number',
      min: 2,
      max: 5,
      step: 1,
      default: 4,
      label: 'Avatars',
      description: 'How many avatars to show, 2 to 5, using fields 1 to N.',
    },
    ...perAvatar,
    shape: {
      type: 'enum',
      values: ['circle', 'roundedSquare'],
      default: 'circle',
      label: 'Shape',
      description: 'Round avatars or rounded squares.',
    },
    size: {
      type: 'number',
      min: 24,
      max: 800,
      step: 1,
      default: 160,
      label: 'Size (px)',
      description: 'Width and height of each avatar in pixels.',
    },
    overlap: {
      type: 'number',
      min: 0,
      max: 0.8,
      step: 0.01,
      default: 0.2,
      label: 'Overlap',
      description: 'Fraction of each avatar covered by the next one, from 0 (touching) to 0.8.',
    },
    borderWidth: {
      type: 'number',
      min: 0,
      max: 24,
      step: 1,
      default: 4,
      label: 'Border (px)',
      description: 'Border width in pixels; 2 to 4 looks right.',
    },
    borderColor: {
      type: 'color',
      default: '#101014',
      label: 'Border colour',
      description: 'Border colour; match the background so avatars look cut out of each other.',
    },
    initialsColor: {
      type: 'color',
      default: '#ffffff',
      label: 'Initials colour',
      description: 'Text colour of initials and of the count badge.',
    },
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'],
      default: 'Figtree',
      label: 'Font',
      description: 'Bundled font for initials and the badge.',
    },
    count: {
      type: 'text',
      default: '+3',
      maxLength: 6,
      multiline: false,
      label: 'Count badge',
      description: 'Text of the last badge circle, for example "+3" or "12". Empty hides the badge.',
    },
    badgeColor: {
      type: 'color',
      default: '#334155',
      label: 'Badge colour',
      description: 'Fill colour of the count badge.',
    },
    x: {
      type: 'number',
      min: -3000,
      max: 3000,
      step: 1,
      default: 0,
      label: 'X (px)',
      description:
        'Horizontal position of the stack centre in pixels from the frame centre; positive is right.',
    },
    y: {
      type: 'number',
      min: -3000,
      max: 3000,
      step: 1,
      default: 0,
      label: 'Y (px)',
      description: 'Vertical position of the stack centre in pixels from the frame centre; positive is down.',
    },
    start: {
      type: 'number',
      min: 0,
      max: 6000,
      step: 1,
      default: 0,
      label: 'Start (frame)',
      description: 'Clip-local frame where the first avatar pops in.',
    },
    stagger: {
      type: 'number',
      min: 0,
      max: 60,
      step: 1,
      default: 5,
      label: 'Stagger (frames)',
      description: 'Frames between one avatar popping in and the next.',
    },
    popFrames: {
      type: 'number',
      min: 1,
      max: 120,
      step: 1,
      default: 14,
      label: 'Pop frames',
      description: 'Length of each avatar pop-in, with overshoot, in frames.',
    },
    shadow: {
      type: 'number',
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.4,
      label: 'Shadow',
      description: 'Strength of the soft drop shadow from 0 (none) to 1 (strong).',
    },
  },
};
