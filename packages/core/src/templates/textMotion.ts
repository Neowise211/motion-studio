import type { Fields } from '../fields';
import type { TemplateExample } from './types';

/**
 * Kinetic-typography fields for `typeText`: a per-word (or per-letter) enter move, an exit move and an
 * emphasis move. The defaults (`enter: inherit`, `exit: none`, `emphasisScale: 1`) leave a project unchanged.
 * The maths lives in `packages/motion/src/templates/textMotion.ts`.
 */
export const ENTER_MOVES = ['inherit', 'rise', 'pop', 'bounce', 'unfold', 'blur'] as const;
export const EXIT_MOVES = ['none', 'fade', 'up', 'down', 'collapse', 'spread', 'scatter', 'fall'] as const;

export const textMotionFields: Fields = {
  enter: {
    type: 'enum',
    values: [...ENTER_MOVES],
    default: 'inherit',
    label: 'Enter move',
    description:
      'inherit = use Mode; rise = slide up from a masked baseline; pop = scale from 0 with overshoot; bounce = drop in; unfold = grow out of a thin line; blur = blur to sharp. Anything but inherit replaces Mode and the cursor.',
  },
  enterUnit: {
    type: 'enum',
    values: ['word', 'letter'],
    default: 'word',
    label: 'Enter unit',
    description: 'Whether the enter move runs per word or per letter.',
  },
  enterStagger: {
    type: 'number',
    min: 0,
    max: 60,
    step: 1,
    default: 4,
    label: 'Enter stagger (frames)',
    description:
      'Frames between the start of one word (or letter) and the next, from 0 (all together) to 60; use 1 for letters.',
  },
  enterFrames: {
    type: 'number',
    min: 1,
    max: 300,
    step: 1,
    default: 18,
    label: 'Enter frames',
    description: 'How many frames the enter move of one word takes, from 1 to 300.',
  },
  exit: {
    type: 'enum',
    values: [...EXIT_MOVES],
    default: 'none',
    label: 'Exit move',
    description:
      'none; fade; up/down = slide out through a mask; collapse = squash to a line that retracts; spread = move apart from the centre; scatter = drift and fade with seeded offsets; fall = drop with gravity.',
  },
  exitUnit: {
    type: 'enum',
    values: ['word', 'letter'],
    default: 'word',
    label: 'Exit unit',
    description: 'Whether the exit move runs per word or per letter.',
  },
  exitStart: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 90,
    label: 'Exit start (frame)',
    description: 'Frame (clip-local) where the first word starts to leave.',
  },
  exitFrames: {
    type: 'number',
    min: 1,
    max: 300,
    step: 1,
    default: 18,
    label: 'Exit frames',
    description: 'How many frames the exit move of one word takes, from 1 to 300.',
  },
  exitStagger: {
    type: 'number',
    min: 0,
    max: 60,
    step: 1,
    default: 2,
    label: 'Exit stagger (frames)',
    description: 'Frames between the start of one word (or letter) leaving and the next, from 0 to 60.',
  },
  exitDistance: {
    type: 'number',
    min: 0,
    max: 2000,
    step: 1,
    default: 240,
    label: 'Exit distance (px)',
    description:
      'Pixels travelled by the spread, scatter and fall exits (spread: each side moves this far from the centre).',
  },
  motionSeed: {
    type: 'number',
    min: 0,
    max: 9999,
    step: 1,
    default: 7,
    label: 'Motion seed',
    description:
      'Seed for the random offsets of the scatter and fall exits; the same seed gives the same motion.',
  },
  emphasisWords: {
    type: 'text',
    default: '',
    maxLength: 256,
    multiline: false,
    label: 'Emphasis words (comma-separated)',
    description:
      'Words or phrases that grow big while the rest of the line makes room; empty = no emphasis. Matching ignores case.',
  },
  emphasisScale: {
    type: 'number',
    min: 0.5,
    max: 4,
    step: 0.05,
    default: 1,
    label: 'Emphasis scale',
    description:
      'Size of the emphasised words relative to normal, from 0.5 to 4; 1 = no emphasis, 1.5 to 3 reads well.',
  },
  emphasisAt: {
    type: 'number',
    min: 0,
    max: 10000,
    step: 1,
    default: 20,
    label: 'Emphasis start (frame)',
    description: 'Frame (clip-local) where the emphasised words start to grow.',
  },
  emphasisFrames: {
    type: 'number',
    min: 1,
    max: 300,
    step: 1,
    default: 18,
    label: 'Emphasis frames',
    description: 'How many frames the growth takes, including a small overshoot that settles, from 1 to 300.',
  },
  emphasisFirst: {
    type: 'boolean',
    default: false,
    label: 'Emphasis words enter first',
    description:
      'When on, the emphasised words enter first and the rest of the sentence forms around them after they have grown.',
  },
};

export const textMotionExamples: TemplateExample[] = [
  {
    title: 'Words rise from a masked baseline, then fall away',
    props: {
      text: 'Ship the whole story in one take.',
      mode: 'none',
      enter: 'rise',
      enterStagger: 5,
      exit: 'fall',
      exitStart: 90,
    },
  },
  {
    title: 'One word grows big, the sentence forms around it',
    props: {
      text: 'Make every frame count.',
      enter: 'pop',
      emphasisWords: 'every',
      emphasisScale: 1.8,
      emphasisFirst: true,
    },
  },
  {
    title: 'Words unfold from a line and collapse back into it',
    props: { text: 'Fold it open.', enter: 'unfold', exit: 'collapse', exitStart: 80 },
  },
];
