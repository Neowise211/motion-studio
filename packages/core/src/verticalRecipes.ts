// Dedicated 9:16 vertical (1080x1920) starter recipes for Reels & Shorts.
// Every recipe builds strictly validated Commands committed through the single writer (R1).
import { z } from 'zod';
import { type Command, CommandSchema } from './commands';
import { type Channel, FPS, PRESET_SIZE, type Transition } from './model';
import { newId } from './writer';

const VERTICAL = PRESET_SIZE['9:16'];

/** Mobile UI safe bounds on a 1080x1920 canvas (offsets from frame centre: X -540..540, Y -960..960). */
export const VERTICAL_SAFE_ZONE = Object.freeze({
  width: VERTICAL.width,
  height: VERTICAL.height,
  fps: FPS,
  topRatio: 0.14,
  bottomRatio: 0.22,
  topPx: Math.ceil(VERTICAL.height * 0.14),
  bottomPx: Math.ceil(VERTICAL.height * 0.22),
  sidePx: 64,
  /** Highest safe offset from frame centre (top 14% cleared). */
  minY: -VERTICAL.height / 2 + Math.ceil(VERTICAL.height * 0.14),
  /** Lowest safe offset from frame centre (bottom 22% cleared). */
  maxY: VERTICAL.height / 2 - Math.ceil(VERTICAL.height * 0.22),
  /** Vertical midpoint of the unobstructed safe band. */
  centerY: Math.round(
    (-VERTICAL.height / 2 +
      Math.ceil(VERTICAL.height * 0.14) +
      (VERTICAL.height / 2 - Math.ceil(VERTICAL.height * 0.22))) /
      2,
  ),
});

export const VERTICAL_RECIPE_IDS = [
  'verticalHookReel',
  'verticalProductSpotlight',
  'verticalAudiogram',
  'verticalChecklist',
  'verticalPosterDrop',
] as const;

export const VerticalRecipeIdSchema = z.enum(VERTICAL_RECIPE_IDS);
export type VerticalRecipeId = z.infer<typeof VerticalRecipeIdSchema>;

export type VerticalRecipeIdPrefix = 'trk' | 'clip' | 'trn' | 'mrk';
export type VerticalRecipeIdFactory = (prefix: VerticalRecipeIdPrefix) => string;

export const VerticalRecipeSummarySchema = z.strictObject({
  id: VerticalRecipeIdSchema,
  name: z.string().min(1).max(100),
  tagline: z.string().min(1).max(160),
  description: z.string().min(1).max(400),
  preset: z.literal('9:16'),
  width: z.literal(VERTICAL.width),
  height: z.literal(VERTICAL.height),
  fps: z.literal(FPS),
  durationSeconds: z.number().positive(),
  durationFrames: z.number().int().positive(),
  templates: z.array(z.string()).min(1),
  tags: z.array(z.string()).min(1),
});
export type VerticalRecipeSummary = z.infer<typeof VerticalRecipeSummarySchema>;

export const VERTICAL_RECIPES: readonly VerticalRecipeSummary[] = Object.freeze([
  {
    id: 'verticalHookReel',
    name: 'Hook Reel',
    tagline: '3-beat hook, punchy value points, closing CTA pill',
    description:
      'High-contrast 12-second vertical reel paced for mobile retention: bold opening hook, three quick value beats with smooth transitions, an interactive CTA pill, and a continuous top-track camera push.',
    preset: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    durationSeconds: 12,
    durationFrames: 360,
    templates: ['background', 'shape', 'typeText', 'pill', 'camera'],
    tags: ['reel', 'shorts', 'hook', 'cta', 'fast'],
  },
  {
    id: 'verticalProductSpotlight',
    name: 'Product Spotlight',
    tagline: 'Hero headline, UI card demo with pointer click, zoom & CTA',
    description:
      '15-second vertical product showcase that opens with a bold hero title, reveals a spacious UI card driven by a multi-stop pointer click and camera zoom, and closes on an animated CTA pill.',
    preset: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    durationSeconds: 15,
    durationFrames: 450,
    templates: ['background', 'typeText', 'uiPanel', 'pointer', 'pill', 'camera'],
    tags: ['product', 'demo', 'ui', 'spotlight', 'launch'],
  },
  {
    id: 'verticalAudiogram',
    name: 'Editorial Audiogram',
    tagline: 'Cream backdrop, dark card, avatar, waveform & kinetic quote',
    description:
      '12-second editorial vertical audiogram pairing a warm cream backdrop with a dark rounded card, speaker avatar, speaking indicator, animated waveform bars, and a centered kinetic quote.',
    preset: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    durationSeconds: 12,
    durationFrames: 360,
    templates: ['background', 'shape', 'avatar', 'speakingIndicator', 'waveform', 'typeText', 'camera'],
    tags: ['audiogram', 'podcast', 'quote', 'waveform', 'editorial'],
  },
  {
    id: 'verticalChecklist',
    name: 'Vertical Checklist',
    tagline: 'Split-band header, animated checkboxes & hand-drawn scribble',
    description:
      '12-second tip-list format with a bold split-band header, three sequential animated checkboxes sized for phone readability, and a hand-drawn marker scribble underlining the key takeaway.',
    preset: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    durationSeconds: 12,
    durationFrames: 360,
    templates: ['background', 'shape', 'typeText', 'checkbox', 'scribble', 'camera'],
    tags: ['checklist', 'tips', 'tutorial', 'list', 'scribble'],
  },
  {
    id: 'verticalPosterDrop',
    name: 'Poster Drop',
    tagline: 'Rotating spiral poster art, crop marks & oversized headline',
    description:
      '10-second announcement piece showcasing a rotating procedural spiral poster framed by animated printer crop marks and topped with an oversized kinetic headline.',
    preset: '9:16',
    width: 1080,
    height: 1920,
    fps: 30,
    durationSeconds: 10,
    durationFrames: 300,
    templates: ['background', 'posterArt', 'cropMarks', 'typeText', 'camera'],
    tags: ['poster', 'drop', 'announcement', 'art', 'kinetic'],
  },
]);

export function listVerticalRecipes(): VerticalRecipeSummary[] {
  return [...VERTICAL_RECIPES];
}

export function getVerticalRecipe(id: string): VerticalRecipeSummary | undefined {
  return VERTICAL_RECIPES.find((recipe) => recipe.id === id);
}

type Builder = {
  commands: Command[];
  id: VerticalRecipeIdFactory;
  addTrack: (kind: 'video' | 'overlay', name: string, index?: number) => string;
  addTemplate: (
    trackId: string,
    templateId: string,
    start: number,
    length: number,
    props: Record<string, string | number | boolean>,
    values?: Partial<Record<Channel, number>>,
  ) => string;
  addTransition: (
    left: string,
    right: string,
    frames: number,
    kind: Transition['kind'],
    options?: Transition['options'],
  ) => string;
  addKey: (
    clipId: string,
    channel: Channel,
    at: number,
    value: number,
    ease?: 'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut' | 'backOut',
  ) => void;
  addMarker: (at: number, label: string) => void;
};

function createBuilder(idFactory: VerticalRecipeIdFactory): Builder {
  const commands: Command[] = [];
  return {
    commands,
    id: idFactory,
    addTrack(kind, name, index) {
      const id = idFactory('trk');
      commands.push({ op: 'track.add', id, kind, name, ...(index !== undefined ? { index } : {}) });
      return id;
    },
    addTemplate(trackId, templateId, start, length, props, values = {}) {
      const id = idFactory('clip');
      commands.push({
        op: 'clip.add',
        clip: {
          id,
          trackId,
          kind: 'motion',
          start,
          length,
          in: 0,
          designDurationInFrames: length,
          component: { type: 'template', id: templateId },
          props,
          values,
          keys: {},
        },
      });
      return id;
    },
    addTransition(left, right, frames, kind, options) {
      const id = idFactory('trn');
      commands.push({
        op: 'transition.set',
        transition: { id, left, right, frames, kind, ...(options ? { options } : {}) },
      });
      return id;
    },
    addKey(clipId, channel, at, value, ease = 'linear') {
      commands.push({ op: 'key.set', id: clipId, channel, key: { at, value, ease } });
    },
    addMarker(at, label) {
      commands.push({ op: 'marker.set', id: idFactory('mrk'), at, label });
    },
  };
}

function buildHookReel(b: Builder) {
  const bgTrack = b.addTrack('video', 'Reel Backdrop', 0);
  const gfxTrack = b.addTrack('overlay', 'Reel Graphics');
  const typeTrack = b.addTrack('overlay', 'Reel Type');
  const camTrack = b.addTrack('overlay', 'Reel Camera');

  const bg1 = b.addTemplate(bgTrack, 'background', 0, 120, {
    mode: 'linear',
    color: '#09090b',
    color2: '#1e1b4b',
    angle: 165,
  });
  const bg2 = b.addTemplate(bgTrack, 'background', 106, 160, {
    mode: 'linear',
    color: '#111827',
    color2: '#0f172a',
    angle: 180,
  });
  const bg3 = b.addTemplate(bgTrack, 'background', 252, 108, {
    mode: 'radial',
    color: '#1e1b4b',
    color2: '#09090b',
  });
  b.addTransition(bg1, bg2, 14, 'fade', { easing: 'easeInOut' });
  b.addTransition(bg2, bg3, 14, 'zoom', { easing: 'easeInOut' });

  b.addTemplate(gfxTrack, 'shape', 0, 120, {
    kind: 'roundedRect',
    x: 0,
    y: 110,
    width: 240,
    height: 12,
    radius: 6,
    fill: '#f59e0b',
    enter: 'wipe',
    enterStart: 12,
    enterFrames: 18,
  });
  b.addTemplate(gfxTrack, 'pill', 260, 100, {
    x: 0,
    y: 140,
    scale: 1.45,
    fontSize: 40,
    label: 'Try it now',
    labelAfter: 'Link in bio',
    switchAt: 36,
    pressAt: 32,
    dot: true,
    dotColorOff: '#f59e0b',
    dotColorOn: '#22c55e',
    background: '#ffffff',
    color: '#09090b',
    borderColor: '#f59e0b',
    fontFamily: 'Plus Jakarta Sans',
    padding: 28,
  });

  const hook = b.addTemplate(
    typeTrack,
    'typeText',
    0,
    120,
    {
      text: 'Three seconds\nto earn the watch.',
      highlight: 'Three seconds',
      highlightColor: '#f59e0b',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 88,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'rise',
      enterStagger: 4,
      enterFrames: 16,
      exit: 'up',
      exitStart: 92,
      exitFrames: 14,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -120 },
  );
  const v1 = b.addTemplate(
    typeTrack,
    'typeText',
    106,
    60,
    {
      text: '01\nHook fast',
      highlight: '01',
      highlightColor: '#f59e0b',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 92,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'pop',
      enterStagger: 3,
      enterFrames: 12,
      exit: 'fade',
      exitStart: 46,
      exitFrames: 10,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -90 },
  );
  const v2 = b.addTemplate(
    typeTrack,
    'typeText',
    156,
    60,
    {
      text: '02\nKeep it bold',
      highlight: '02',
      highlightColor: '#38bdf8',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 92,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'pop',
      enterStagger: 3,
      enterFrames: 12,
      exit: 'fade',
      exitStart: 46,
      exitFrames: 10,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -90 },
  );
  const v3 = b.addTemplate(
    typeTrack,
    'typeText',
    206,
    60,
    {
      text: '03\nEnd with action',
      highlight: '03',
      highlightColor: '#34d399',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 84,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'pop',
      enterStagger: 3,
      enterFrames: 12,
      exit: 'up',
      exitStart: 44,
      exitFrames: 12,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -90 },
  );
  const cta = b.addTemplate(
    typeTrack,
    'typeText',
    252,
    108,
    {
      text: 'Ready to\nship yours?',
      highlight: 'ship yours?',
      highlightColor: '#f59e0b',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 86,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'rise',
      enterStagger: 4,
      enterFrames: 14,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -120 },
  );
  b.addTransition(hook, v1, 14, 'slide', { direction: 'up', easing: 'easeOut' });
  b.addTransition(v1, v2, 10, 'push', { direction: 'left', easing: 'easeOut' });
  b.addTransition(v2, v3, 10, 'push', { direction: 'left', easing: 'easeOut' });
  b.addTransition(v3, cta, 14, 'fade', { easing: 'easeInOut' });

  const cam = b.addTemplate(camTrack, 'camera', 0, 360, {
    originX: 0,
    originY: -80,
    motionBlur: false,
  });
  b.addKey(cam, 'scale', 0, 1.0, 'linear');
  b.addKey(cam, 'scale', 110, 1.06, 'easeOut');
  b.addKey(cam, 'scale', 240, 1.02, 'easeInOut');
  b.addKey(cam, 'scale', 359, 1.1, 'easeInOut');
  b.addKey(cam, 'y', 0, 0, 'linear');
  b.addKey(cam, 'y', 120, -18, 'easeOut');
  b.addKey(cam, 'y', 252, 0, 'easeInOut');

  b.addMarker(0, 'Hook');
  b.addMarker(106, 'Value 1');
  b.addMarker(156, 'Value 2');
  b.addMarker(206, 'Value 3');
  b.addMarker(252, 'Closing CTA');
}

function buildProductSpotlight(b: Builder) {
  const bgTrack = b.addTrack('video', 'Spotlight Backdrop', 0);
  const cardTrack = b.addTrack('overlay', 'Spotlight Card');
  const typeTrack = b.addTrack('overlay', 'Spotlight Type');
  const pointerTrack = b.addTrack('overlay', 'Spotlight Pointer');
  const camTrack = b.addTrack('overlay', 'Spotlight Camera');

  b.addTemplate(bgTrack, 'background', 0, 450, {
    mode: 'radial',
    color: '#172554',
    color2: '#0b1120',
  });

  const uiCard = b.addTemplate(cardTrack, 'uiPanel', 108, 234, {
    chrome: 'window',
    title: 'Release Board',
    width: 780,
    height: 0,
    x: 0,
    y: -20,
    scale: 1.12,
    radius: 28,
    padding: 36,
    shadow: 0.7,
    background: '#ffffff',
    textColor: '#0f172a',
    mutedColor: '#64748b',
    accentColor: '#2563eb',
    borderColor: '#e2e8f0',
    titleBarColor: '#f1f5f9',
    fontFamily: 'Inter',
    fontSize: 30,
    enter: 'rise',
    enterStart: 0,
    enterFrames: 20,
    revealStagger: 8,
    highlightRow: 6,
    highlightAt: 96,
    content:
      '# Launch Checklist\n~Version 2.0 ready~\n---\n[x] Design review approved\n[x] Performance audit passed\n[ ] Publish release notes\n(Preview) (*Publish*)',
  });
  const ctaPill = b.addTemplate(cardTrack, 'pill', 330, 120, {
    x: 0,
    y: 120,
    scale: 1.45,
    fontSize: 40,
    label: 'See the demo',
    labelAfter: 'Live now',
    switchAt: 36,
    pressAt: 32,
    dot: true,
    dotColorOff: '#38bdf8',
    dotColorOn: '#22c55e',
    background: '#f8fafc',
    color: '#0f172a',
    borderColor: '#38bdf8',
    fontFamily: 'Plus Jakarta Sans',
    padding: 28,
  });
  b.addTransition(uiCard, ctaPill, 12, 'fade', { easing: 'easeInOut' });

  const hero = b.addTemplate(
    typeTrack,
    'typeText',
    0,
    120,
    {
      text: 'One workspace.\nZero friction.',
      highlight: 'Zero friction.',
      highlightColor: '#38bdf8',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 88,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'rise',
      enterStagger: 5,
      enterFrames: 18,
      exit: 'up',
      exitStart: 92,
      exitFrames: 14,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -110 },
  );
  const kicker = b.addTemplate(
    typeTrack,
    'typeText',
    108,
    234,
    {
      text: 'Ship faster together',
      highlight: 'faster',
      highlightColor: '#38bdf8',
      color: '#f8fafc',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 68,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'rise',
      enterStagger: 4,
      enterFrames: 16,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -460 },
  );
  const closing = b.addTemplate(
    typeTrack,
    'typeText',
    330,
    120,
    {
      text: 'Built for\nmodern teams.',
      highlight: 'modern teams.',
      highlightColor: '#38bdf8',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 86,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'pop',
      enterStagger: 4,
      enterFrames: 16,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -130 },
  );
  b.addTransition(hero, kicker, 12, 'fade', { easing: 'easeInOut' });
  b.addTransition(kicker, closing, 12, 'fade', { easing: 'easeInOut' });

  b.addTemplate(pointerTrack, 'pointer', 140, 180, {
    style: 'hand',
    color: '#ffffff',
    outline: '#0f172a',
    size: 68,
    path: '-240,290@0; 60,95@42 click; 180,185@96 click',
    curve: 0.3,
    ripple: true,
    rippleColor: '#38bdf8',
    enter: 8,
    exit: 10,
  });

  const cam = b.addTemplate(camTrack, 'camera', 0, 450, {
    originX: 0,
    originY: 0,
    motionBlur: false,
  });
  b.addKey(cam, 'scale', 0, 1.0, 'linear');
  b.addKey(cam, 'scale', 115, 1.04, 'easeOut');
  b.addKey(cam, 'scale', 225, 1.2, 'easeInOut');
  b.addKey(cam, 'scale', 295, 1.22, 'linear');
  b.addKey(cam, 'scale', 340, 1.0, 'easeInOut');
  b.addKey(cam, 'scale', 449, 1.06, 'easeOut');
  b.addKey(cam, 'y', 0, 0, 'linear');
  b.addKey(cam, 'y', 225, -24, 'easeInOut');
  b.addKey(cam, 'y', 340, 0, 'easeInOut');

  b.addMarker(0, 'Hero Title');
  b.addMarker(108, 'UI Card Reveal');
  b.addMarker(225, 'Pointer Click & Zoom');
  b.addMarker(330, 'Closing CTA');
}

function buildAudiogram(b: Builder) {
  const bgTrack = b.addTrack('video', 'Audiogram Backdrop', 0);
  const cardTrack = b.addTrack('overlay', 'Audiogram Card');
  const speakerTrack = b.addTrack('overlay', 'Audiogram Speaker');
  const indicatorTrack = b.addTrack('overlay', 'Audiogram Indicator');
  const waveTrack = b.addTrack('overlay', 'Audiogram Waveform');
  const quoteTrack = b.addTrack('overlay', 'Audiogram Quote');
  const camTrack = b.addTrack('overlay', 'Audiogram Camera');

  b.addTemplate(bgTrack, 'background', 0, 360, {
    mode: 'linear',
    color: '#faf6ef',
    color2: '#ede4d3',
    angle: 180,
  });

  b.addTemplate(cardTrack, 'shape', 0, 360, {
    kind: 'roundedRect',
    x: 0,
    y: -70,
    width: 900,
    height: 980,
    radius: 44,
    fill: '#141418',
    gradient: 'linear',
    color2: '#231f2e',
    angle: 160,
    shadow: 0.55,
    enter: 'fade',
    enterStart: 0,
    enterFrames: 18,
  });

  b.addTemplate(speakerTrack, 'avatar', 0, 360, {
    initials: 'SN',
    color: '#f97316',
    initialsColor: '#ffffff',
    shape: 'circle',
    size: 136,
    x: -70,
    y: -410,
    border: 6,
    borderColor: '#faf6ef',
    shadow: 0.4,
    name: 'Studio Notes',
    nameStyle: 'below',
    nameColor: '#e5e7eb',
    fontFamily: 'Plus Jakarta Sans',
    speaking: 'none',
    enter: 'pop',
    enterStart: 0,
    enterFrames: 16,
    idle: 3,
  });

  b.addTemplate(indicatorTrack, 'speakingIndicator', 0, 360, {
    bars: 5,
    barWidth: 10,
    gap: 8,
    height: 76,
    colorFrom: '#fbbf24',
    colorTo: '#f97316',
    x: 85,
    y: -410,
    amplitude: 0.95,
    speed: 1.2,
    seed: 12,
    activeStart: 12,
    activeFrames: 0,
    restVisible: true,
  });

  b.addTemplate(
    waveTrack,
    'waveform',
    0,
    360,
    {
      style: 'bars',
      seed: 19,
      count: 34,
      barWidth: 12,
      gap: 8,
      height: 170,
      radius: 6,
      colorFrom: '#fbbf24',
      colorTo: '#f97316',
      amplitude: 0.85,
      speed: 1.4,
      taper: 0.35,
      mirror: true,
      align: 'center',
      grow: 'fromCenter',
      growStart: 8,
      growFrames: 24,
      lineMode: false,
    },
    { y: 270 },
  );

  b.addTemplate(
    quoteTrack,
    'typeText',
    0,
    360,
    {
      text: 'Good design removes\nnoise until only\nthe story stays.',
      highlight: 'the story',
      highlightColor: '#fbbf24',
      color: '#faf6ef',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 70,
      fontWeight: '700',
      mode: 'words',
      stagger: 6,
      cursor: false,
      align: 'center',
      vertical: 'center',
      padding: 130,
    },
    { y: -40 },
  );

  const cam = b.addTemplate(camTrack, 'camera', 0, 360, {
    originX: 0,
    originY: -70,
    motionBlur: false,
  });
  b.addKey(cam, 'scale', 0, 1.0, 'linear');
  b.addKey(cam, 'scale', 359, 1.06, 'easeInOut');

  b.addMarker(0, 'Card & Speaker');
  b.addMarker(60, 'Quote Peak');
  b.addMarker(240, 'Outro Hold');
}

function buildChecklist(b: Builder) {
  const bgTrack = b.addTrack('video', 'Checklist Backdrop', 0);
  const bandTrack = b.addTrack('overlay', 'Checklist Header Band');
  const headerTrack = b.addTrack('overlay', 'Checklist Header');
  const item1Track = b.addTrack('overlay', 'Checklist Item 1');
  const item2Track = b.addTrack('overlay', 'Checklist Item 2');
  const item3Track = b.addTrack('overlay', 'Checklist Item 3');
  const scribbleTrack = b.addTrack('overlay', 'Checklist Scribble');
  const camTrack = b.addTrack('overlay', 'Checklist Camera');

  b.addTemplate(bgTrack, 'background', 0, 360, {
    mode: 'solid',
    color: '#f8fafc',
  });

  b.addTemplate(bandTrack, 'shape', 0, 360, {
    kind: 'band',
    y: -590,
    height: 360,
    fill: '#1e1b4b',
    gradient: 'linear',
    color2: '#312e81',
    angle: 135,
    enter: 'wipe',
    enterStart: 0,
    enterFrames: 18,
  });

  b.addTemplate(
    headerTrack,
    'typeText',
    0,
    360,
    {
      text: 'Launch Checklist',
      highlight: 'Checklist',
      highlightColor: '#38bdf8',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 78,
      fontWeight: '700',
      mode: 'none',
      cursor: false,
      enter: 'rise',
      enterStagger: 5,
      enterFrames: 16,
      align: 'center',
      vertical: 'center',
      padding: 80,
    },
    { y: -530 },
  );

  b.addTemplate(
    item1Track,
    'checkbox',
    20,
    340,
    {
      label: 'Hook in 3 seconds',
      checked: true,
      checkAt: 40,
      boxColor: '#10b981',
      tickColor: '#ffffff',
      fillWhenChecked: true,
      color: '#0f172a',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 700,
      highlight: '3 seconds',
      highlightColor: '#4f46e5',
    },
    { x: 0, y: -190 },
  );

  b.addTemplate(
    item2Track,
    'checkbox',
    70,
    290,
    {
      label: 'Keep text readable',
      checked: true,
      checkAt: 45,
      boxColor: '#10b981',
      tickColor: '#ffffff',
      fillWhenChecked: true,
      color: '#0f172a',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 700,
      highlight: 'readable',
      highlightColor: '#4f46e5',
    },
    { x: 0, y: 10 },
  );

  b.addTemplate(
    item3Track,
    'checkbox',
    120,
    240,
    {
      label: 'Ship every week',
      checked: true,
      checkAt: 50,
      boxColor: '#10b981',
      tickColor: '#ffffff',
      fillWhenChecked: true,
      color: '#0f172a',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 700,
      highlight: 'every week',
      highlightColor: '#e5484d',
    },
    { x: 0, y: 210 },
  );

  b.addTemplate(
    scribbleTrack,
    'scribble',
    195,
    165,
    {
      shape: 'underline',
      width: 660,
      height: 56,
      color: '#e5484d',
      strokeWidth: 12,
      roughness: 0.45,
      rotation: -2,
      seed: 14,
      drawStart: 0,
      drawFrames: 24,
      cursor: 'marker',
      cursorAfter: 'wiggle',
      cursorSize: 58,
    },
    { x: 0, y: 288 },
  );

  const cam = b.addTemplate(camTrack, 'camera', 0, 360, {
    originX: 0,
    originY: -40,
    motionBlur: false,
  });
  b.addKey(cam, 'scale', 0, 1.0, 'linear');
  b.addKey(cam, 'scale', 180, 1.04, 'easeInOut');
  b.addKey(cam, 'scale', 359, 1.07, 'easeOut');

  b.addMarker(0, 'Split Header');
  b.addMarker(20, 'Item 1');
  b.addMarker(70, 'Item 2');
  b.addMarker(120, 'Item 3');
  b.addMarker(195, 'Scribble Emphasis');
}

function buildPosterDrop(b: Builder) {
  const bgTrack = b.addTrack('video', 'Poster Backdrop', 0);
  const artTrack = b.addTrack('overlay', 'Poster Art');
  const marksTrack = b.addTrack('overlay', 'Poster Crop Marks');
  const typeTrack = b.addTrack('overlay', 'Poster Headline');
  const camTrack = b.addTrack('overlay', 'Poster Camera');

  b.addTemplate(bgTrack, 'background', 0, 300, {
    mode: 'radial',
    color: '#231a18',
    color2: '#0d0d10',
  });

  b.addTemplate(artTrack, 'posterArt', 0, 300, {
    pattern: 'spiral',
    colorA: '#7a0c12',
    colorB: '#e8501c',
    colorC: '#ffcf33',
    paper: '#f7d94c',
    fins: 14,
    twist: 260,
    centerX: 0.5,
    centerY: 0.6,
    scale: 1.3,
    finWidth: 1.05,
    rotateSpeed: 18,
    seed: 11,
    grain: 0.25,
    width: 660,
    height: 820,
    x: 0,
    y: 40,
    radius: 8,
    shadow: 0.65,
    title: 'ISSUE 08',
    subtitle: 'Design / Motion',
    titleColor: '#2b0a0c',
    fontFamily: 'Plus Jakarta Sans',
  });

  b.addTemplate(marksTrack, 'cropMarks', 12, 288, {
    width: 660,
    height: 820,
    x: 0,
    y: 40,
    offset: 18,
    length: 42,
    strokeWidth: 3,
    color: '#ffcf33',
    drawStart: 0,
    drawFrames: 24,
    bleed: 12,
  });

  b.addTemplate(
    typeTrack,
    'typeText',
    0,
    300,
    {
      text: 'DROP 01',
      highlight: '01',
      highlightColor: '#ffcf33',
      color: '#ffffff',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 96,
      fontWeight: '700',
      letterSpacing: 4,
      mode: 'none',
      cursor: false,
      enter: 'unfold',
      enterUnit: 'letter',
      enterStagger: 2,
      enterFrames: 18,
      align: 'center',
      vertical: 'center',
      padding: 64,
    },
    { y: -510 },
  );

  const cam = b.addTemplate(camTrack, 'camera', 0, 300, {
    originX: 0,
    originY: 40,
    motionBlur: false,
  });
  b.addKey(cam, 'scale', 0, 1.0, 'linear');
  b.addKey(cam, 'scale', 90, 1.05, 'easeOut');
  b.addKey(cam, 'scale', 210, 1.02, 'easeInOut');
  b.addKey(cam, 'scale', 299, 1.1, 'easeInOut');
  b.addKey(cam, 'rotate', 0, -1.5, 'linear');
  b.addKey(cam, 'rotate', 150, 0, 'easeInOut');
  b.addKey(cam, 'rotate', 299, 1.0, 'easeInOut');

  b.addMarker(0, 'Poster Reveal');
  b.addMarker(12, 'Crop Marks Draw');
  b.addMarker(150, 'Peak Hold');
}

const BUILDERS: Record<VerticalRecipeId, (builder: Builder) => void> = {
  verticalHookReel: buildHookReel,
  verticalProductSpotlight: buildProductSpotlight,
  verticalAudiogram: buildAudiogram,
  verticalChecklist: buildChecklist,
  verticalPosterDrop: buildPosterDrop,
};

/**
 * Returns a validated batch of `Command`s (`track.add`, `clip.add`, `transition.set`, `key.set`, `marker.set`)
 * ready to commit onto a fresh `9:16` project via `commit()`.
 */
export function buildVerticalRecipeCommands(
  recipeId: VerticalRecipeId,
  idFactory: VerticalRecipeIdFactory = newId,
): Command[] {
  const parsedId = VerticalRecipeIdSchema.parse(recipeId);
  const builder = createBuilder(idFactory);
  BUILDERS[parsedId](builder);
  return builder.commands.map((command) => CommandSchema.parse(command));
}
