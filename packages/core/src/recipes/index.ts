// Pure, command-driven starter project & scene recipes (R1: every edit is a Command[] batch).
import { z } from 'zod';
import type { Command } from '../commands';
import { type Channel, type Clip, type Easing, PresetSchema, type Project, type Transition } from '../model';

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const RecipeCategorySchema = z.enum([
  'Promo',
  'Launch',
  'Social',
  'Walkthrough',
  'Editorial',
  'Bumper',
]);
export type RecipeCategory = z.infer<typeof RecipeCategorySchema>;

export const RecipeOptionsSchema = z.strictObject({
  title: z.string().min(1).max(160).optional(),
  subtitle: z.string().min(1).max(120).optional(),
  brandColor: z.string().regex(HEX_COLOR_RE, 'Use a hex color such as #4f46e5.').optional(),
});
export type RecipeOptions = z.infer<typeof RecipeOptionsSchema>;

export const RecipeSummarySchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(100),
  description: z.string().min(1).max(400),
  category: RecipeCategorySchema,
  preset: PresetSchema,
  durationInFrames: z.number().int().positive(),
  tags: z.array(z.string().min(1).max(40)),
});
export type RecipeSummary = z.infer<typeof RecipeSummarySchema>;

export type ProjectRecipe = RecipeSummary & {
  build(project: Project, opts?: RecipeOptions): Command[];
};

export const CreateProjectFromRecipeBodySchema = z.strictObject({
  recipeId: z.string().min(1).max(64),
  name: z.string().min(1).max(100).optional(),
  preset: PresetSchema.optional(),
  title: z.string().min(1).max(160).optional(),
  subtitle: z.string().min(1).max(120).optional(),
  brandColor: z.string().regex(HEX_COLOR_RE, 'Use a hex color such as #4f46e5.').optional(),
});
export type CreateProjectFromRecipeBody = z.infer<typeof CreateProjectFromRecipeBodySchema>;

type TrackRig = {
  videoId: string;
  uiId: string;
  artId: string;
  textId: string;
  fxId: string;
  cameraId: string;
  commands: Command[];
};

/**
 * Resolve or add a clean back-to-front visual track stack while leaving audio/caption tracks above it:
 *   video (background) < overlay (ui) < overlay (art) < overlay (text) < overlay (annotations) < overlay (camera)
 */
function ensureTrackRig(project: Project, slug: string): TrackRig {
  const commands: Command[] = [];
  const audioIdx = project.tracks.findIndex((t) => t.kind === 'audio' || t.kind === 'caption');
  let insertAt = audioIdx >= 0 ? audioIdx : project.tracks.length;

  let videoId = project.tracks.find((t) => t.kind === 'video' && !t.locked)?.id;
  if (!videoId) {
    videoId = `trk_${slug}-bg`;
    commands.push({ op: 'track.add', id: videoId, kind: 'video', name: 'Background', index: 0 });
    insertAt += 1;
  }

  let uiId = project.tracks.find((t) => t.kind === 'overlay' && !t.locked)?.id;
  if (!uiId) {
    uiId = `trk_${slug}-ui`;
    commands.push({ op: 'track.add', id: uiId, kind: 'overlay', name: 'UI', index: insertAt });
    insertAt += 1;
  }

  const addOverlay = (suffix: string, name: string) => {
    const id = `trk_${slug}-${suffix}`;
    commands.push({ op: 'track.add', id, kind: 'overlay', name, index: insertAt });
    insertAt += 1;
    return id;
  };

  const artId = addOverlay('art', 'Art');
  const textId = addOverlay('text', 'Text');
  const fxId = addOverlay('fx', 'Annotations');
  const cameraId = addOverlay('cam', 'Camera');

  return { videoId, uiId, artId, textId, fxId, cameraId, commands };
}

function addMotion(
  id: string,
  trackId: string,
  start: number,
  length: number,
  templateId: string,
  props: Record<string, string | number | boolean>,
  values: Partial<Record<Channel, number>> = {},
): Command {
  const clip: Clip = {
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
  };
  return { op: 'clip.add', clip };
}

function addTransition(
  id: string,
  left: string,
  right: string,
  frames: number,
  kind: Transition['kind'],
  options?: Transition['options'],
): Command {
  return {
    op: 'transition.set',
    transition: { id, left, right, frames, kind, ...(options ? { options } : {}) },
  };
}

function addMarker(id: string, at: number, label: string): Command {
  return { op: 'marker.set', id, at, label };
}

function addKey(
  id: string,
  channel: Channel,
  at: number,
  value: number,
  ease: Easing = 'easeInOut',
): Command {
  return { op: 'key.set', id, channel, key: { at, value, ease } };
}

/** Pick the last word (stripped of punctuation) so default/custom titles highlight cleanly. */
function highlightWord(text: string): string {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter((w) => w.length > 0);
  return words.at(-1) ?? '';
}

function resolveOpts(
  opts: RecipeOptions | undefined,
  defaults: { title: string; subtitle: string; brandColor: string },
) {
  const title = opts?.title?.trim() || defaults.title;
  const subtitle = opts?.subtitle?.trim() || defaults.subtitle;
  const brandColor =
    opts?.brandColor && HEX_COLOR_RE.test(opts.brandColor) ? opts.brandColor : defaults.brandColor;
  return { title, subtitle, brandColor };
}

const productPromo15s: ProjectRecipe = {
  id: 'productPromo15s',
  name: 'Product Promo (15s)',
  description:
    'Energetic 4-beat 1080p promo with a typed headline, waveform collapse, cream UI showcase with pointer clicks, dual poster split with crop marks and camera push-in, and CTA end card.',
  category: 'Promo',
  preset: '16:9',
  durationInFrames: 450,
  tags: ['promo', '16:9', 'product', 'ui', 'poster', 'camera'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Build stories that move.',
      subtitle: 'studio.example',
      brandColor: '#4f46e5',
    });
    const rig = ensureTrackRig(project, 'p15');
    const c = rig.commands;

    // Beat 1 (0-120): Deep radial hook with typed headline + collapsing waveform.
    const bg1 = 'clip_p15-bg1';
    const bg2 = 'clip_p15-bg2';
    const bg3 = 'clip_p15-bg3';
    const bg4 = 'clip_p15-bg4';
    c.push(
      addMotion(bg1, rig.videoId, 0, 120, 'background', {
        mode: 'radial',
        color: '#1e1b4b',
        color2: '#090d1a',
      }),
      addMotion(bg2, rig.videoId, 105, 150, 'background', {
        mode: 'solid',
        color: '#f7f3eb',
      }),
      addMotion(bg3, rig.videoId, 240, 120, 'background', {
        mode: 'linear',
        color: '#0b1120',
        color2: '#1e293b',
        angle: 135,
      }),
      addMotion(bg4, rig.videoId, 345, 105, 'background', {
        mode: 'linear',
        color: '#0f172a',
        color2: brandColor,
        angle: 135,
      }),
      addTransition('trn_p15-1', bg1, bg2, 15, 'wave', {
        direction: 'up',
        edge: 'halftone',
        edgeColor: brandColor,
        waves: 3,
        amplitude: 60,
      }),
      addTransition('trn_p15-2', bg2, bg3, 15, 'slide', { direction: 'left', edge: 'soft' }),
      addTransition('trn_p15-3', bg3, bg4, 15, 'iris', {
        centerX: 0.5,
        centerY: 0.5,
        edge: 'glow',
        edgeColor: brandColor,
      }),
    );

    // Beat 1 content
    c.push(
      addMotion(
        'clip_p15-hook',
        rig.textId,
        0,
        110,
        'typeText',
        {
          text: title,
          mode: 'type',
          charsPerSecond: 26,
          fontSize: 98,
          fontWeight: '600',
          color: '#f8fafc',
          highlight: highlightWord(title),
          highlightColor: '#fbbf24',
          annotate: 'underline',
          annotateColor: '#fbbf24',
          annotateStart: 42,
          annotateFrames: 18,
          exit: 'up',
          exitStart: 92,
          exitFrames: 16,
        },
        { y: -50 },
      ),
      addMotion(
        'clip_p15-wave',
        rig.uiId,
        0,
        106,
        'waveform',
        {
          count: 44,
          barWidth: 10,
          gap: 8,
          height: 160,
          colorFrom: brandColor,
          colorTo: '#38bdf8',
          grow: 'toFlat',
          growStart: 76,
          growFrames: 24,
        },
        { y: 220 },
      ),
    );

    // Beat 2 content: Cream UI showcase + animated pointer.
    c.push(
      addMotion('clip_p15-ui', rig.uiId, 122, 120, 'uiPanel', {
        width: 1160,
        fontSize: 32,
        chrome: 'window',
        title: 'Launch Workspace',
        accentColor: brandColor,
        content:
          ':hash: **launch-day** ~32 members~\n---\n@avatar:2 **Maya** ~10:12 AM~ | Storyboard and timing are locked.\n@avatar:5 **Owen** ~10:14 AM~ | Reviewing the final render now.\n[card :canvas: **Promo cut v3** ~1920x1080 · 30 fps~]',
        enter: 'rise',
        enterFrames: 18,
        revealStagger: 8,
        highlightRow: 3,
        highlightAt: 52,
      }),
      addMotion('clip_p15-ptr', rig.fxId, 138, 100, 'pointer', {
        style: 'arrow',
        size: 72,
        path: '-360,220@0; -40,-20@28 click; 180,115@60 click',
        rippleColor: brandColor,
        enter: 6,
        exit: 6,
      }),
    );

    // Beat 3 content: Dual poster art split + crop marks + camera push-in.
    c.push(
      addMotion('clip_p15-artL', rig.uiId, 252, 100, 'posterArt', {
        pattern: 'spiral',
        width: 440,
        height: 580,
        x: -360,
        y: 0,
        colorA: '#0f172a',
        colorB: brandColor,
        colorC: '#38bdf8',
        paper: '#e0f2fe',
        titleColor: '#0f172a',
        title: 'PULSE',
        subtitle: 'Series 04 / Motion',
      }),
      addMotion('clip_p15-artR', rig.artId, 258, 94, 'posterArt', {
        pattern: 'rays',
        fins: 20,
        twist: 0,
        width: 440,
        height: 580,
        x: 360,
        y: 0,
        colorA: '#7c2d12',
        colorB: '#f97316',
        colorC: '#fde047',
        paper: '#fef3c7',
        titleColor: '#431407',
        title: 'CRAFT',
        subtitle: 'Edition 02 / Type',
        rotateSpeed: 8,
      }),
      addMotion('clip_p15-crop', rig.fxId, 258, 94, 'cropMarks', {
        width: 440,
        height: 580,
        x: -360,
        y: 0,
        color: '#e2e8f0',
        drawStart: 6,
        drawFrames: 18,
      }),
      addMotion('clip_p15-cam', rig.cameraId, 248, 108, 'camera', { originX: 0, originY: 0 }),
      addKey('clip_p15-cam', 'scale', 0, 1),
      addKey('clip_p15-cam', 'scale', 64, 1.12),
      addKey('clip_p15-cam', 'scale', 107, 1.04),
      addKey('clip_p15-cam', 'x', 0, 0),
      addKey('clip_p15-cam', 'x', 64, -36),
      addKey('clip_p15-cam', 'x', 107, 0),
    );

    // Beat 4 content: Crisp end card over gradient bg.
    c.push(
      addMotion(
        'clip_p15-end',
        rig.textId,
        355,
        95,
        'typeText',
        {
          text: subtitle,
          mode: 'none',
          enter: 'pop',
          enterFrames: 18,
          fontSize: 100,
          fontWeight: '700',
          color: '#ffffff',
        },
        { y: -40 },
      ),
      addMotion('clip_p15-cta', rig.uiId, 366, 84, 'pill', {
        label: 'Explore templates',
        labelAfter: 'Get started',
        switchAt: 36,
        pressAt: 32,
        dot: true,
        dotColorOff: '#94a3b8',
        dotColorOn: '#22c55e',
        background: '#ffffff',
        color: '#0f172a',
        borderColor: '#e2e8f0',
        scale: 1.35,
        y: 130,
      }),
    );

    c.push(
      addMarker('mrk_p15-1', 0, 'Hook'),
      addMarker('mrk_p15-2', 120, 'UI Showcase'),
      addMarker('mrk_p15-3', 255, 'Visual Split'),
      addMarker('mrk_p15-4', 360, 'End Card'),
    );

    return c;
  },
};

const featureLaunch30s: ProjectRecipe = {
  id: 'featureLaunch30s',
  name: 'Feature Launch (30s)',
  description:
    '6-beat 1080p launch narrative spanning the full track stack: background gradients, typed headlines, live UI panel with camera zoom, team avatar stack, poster output split, and beat markers.',
  category: 'Launch',
  preset: '16:9',
  durationInFrames: 900,
  tags: ['launch', '16:9', 'narrative', 'markers', 'ui', 'avatars'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Meet Studio Flow.',
      subtitle: 'studio.example',
      brandColor: '#0ea5e9',
    });
    const rig = ensureTrackRig(project, 'fl30');
    const c = rig.commands;

    const bg1 = 'clip_fl30-bg1';
    const bg2 = 'clip_fl30-bg2';
    const bg3 = 'clip_fl30-bg3';
    const bg4 = 'clip_fl30-bg4';
    const bg5 = 'clip_fl30-bg5';
    const bg6 = 'clip_fl30-bg6';

    c.push(
      addMotion(bg1, rig.videoId, 0, 165, 'background', {
        mode: 'linear',
        color: '#0a0f1f',
        color2: '#172554',
        angle: 160,
      }),
      addMotion(bg2, rig.videoId, 150, 165, 'background', { mode: 'solid', color: '#12131a' }),
      addMotion(bg3, rig.videoId, 300, 165, 'background', { mode: 'solid', color: '#f6f4ef' }),
      addMotion(bg4, rig.videoId, 450, 165, 'background', {
        mode: 'radial',
        color: '#1e293b',
        color2: '#090d1a',
      }),
      addMotion(bg5, rig.videoId, 600, 165, 'background', {
        mode: 'linear',
        color: '#1e1b4b',
        color2: '#0f172a',
        angle: 145,
      }),
      addMotion(bg6, rig.videoId, 750, 150, 'background', {
        mode: 'linear',
        color: '#0b1120',
        color2: brandColor,
        angle: 135,
      }),
      addTransition('trn_fl30-1', bg1, bg2, 15, 'wipe', { direction: 'left', edge: 'soft' }),
      addTransition('trn_fl30-2', bg2, bg3, 15, 'push', { direction: 'left' }),
      addTransition('trn_fl30-3', bg3, bg4, 15, 'wave', {
        direction: 'up',
        edge: 'wavy',
        edgeColor: brandColor,
        waves: 3,
      }),
      addTransition('trn_fl30-4', bg4, bg5, 15, 'slide', { direction: 'up', edge: 'soft' }),
      addTransition('trn_fl30-5', bg5, bg6, 15, 'iris', {
        centerX: 0.5,
        centerY: 0.5,
        edge: 'glow',
        edgeColor: brandColor,
      }),
    );

    // Beat 1 (0-150): Opening title + divider waveform
    c.push(
      addMotion(
        'clip_fl30-t1',
        rig.textId,
        0,
        148,
        'typeText',
        {
          text: title,
          mode: 'none',
          enter: 'rise',
          enterStagger: 5,
          emphasisWords: highlightWord(title),
          emphasisScale: 1.15,
          fontSize: 102,
          fontWeight: '700',
          color: '#f8fafc',
          highlight: highlightWord(title),
          highlightColor: brandColor,
          exit: 'fade',
          exitStart: 128,
          exitFrames: 18,
        },
        { y: -30 },
      ),
      addMotion(
        'clip_fl30-w1',
        rig.uiId,
        16,
        128,
        'waveform',
        {
          lineMode: true,
          blipWidth: 340,
          height: 110,
          colorFrom: brandColor,
          colorTo: '#38bdf8',
        },
        { y: 170 },
      ),
    );

    // Beat 2 (150-300): Problem statement + glitch + accent bar
    c.push(
      addMotion('clip_fl30-t2', rig.textId, 162, 136, 'typeText', {
        text: 'Too many tools. Zero rhythm.',
        mode: 'none',
        cursor: false,
        fontSize: 90,
        fontWeight: '600',
        color: '#f8fafc',
        highlight: 'Zero',
        highlightColor: '#f97316',
        fx: 'glitch',
        fxWords: 'Zero',
        fxStart: 42,
        fxFrames: 20,
        fxColor: '#f97316',
      }),
      addMotion('clip_fl30-b2', rig.uiId, 166, 132, 'shape', {
        kind: 'roundedRect',
        width: 520,
        height: 10,
        radius: 5,
        y: 135,
        fill: '#f97316',
        enter: 'wipe',
        enterFrames: 22,
      }),
    );

    // Beat 3 (300-450): Live interface + pointer + camera zoom
    c.push(
      addMotion('clip_fl30-ui', rig.uiId, 316, 134, 'uiPanel', {
        width: 1180,
        fontSize: 32,
        chrome: 'window',
        title: 'Release Board',
        accentColor: brandColor,
        content:
          '# Launch checklist\n---\n[x] Lock visual system\n[x] Record product demo\n[x] Review timing markers\n[ ] Publish release video',
        enter: 'rise',
        enterFrames: 18,
        revealStagger: 9,
        highlightRow: 4,
        highlightAt: 58,
      }),
      addMotion('clip_fl30-ptr', rig.fxId, 332, 114, 'pointer', {
        style: 'arrow',
        size: 70,
        path: '-320,240@0; 40,-10@30 click; 110,120@72 click',
        rippleColor: brandColor,
        enter: 6,
        exit: 6,
      }),
      addMotion('clip_fl30-cam', rig.cameraId, 336, 114, 'camera', { originX: 0, originY: 0 }),
      addKey('clip_fl30-cam', 'scale', 0, 1),
      addKey('clip_fl30-cam', 'scale', 52, 1.18),
      addKey('clip_fl30-cam', 'scale', 113, 1),
      addKey('clip_fl30-cam', 'y', 0, 0),
      addKey('clip_fl30-cam', 'y', 52, -32),
      addKey('clip_fl30-cam', 'y', 113, 0),
    );

    // Beat 4 (450-600): Team collaboration + avatar stack + speaking indicator
    c.push(
      addMotion('clip_fl30-av', rig.uiId, 466, 132, 'avatarStack', {
        avatars: 4,
        size: 164,
        y: -120,
        count: '+8',
        badgeColor: brandColor,
        borderColor: '#0f172a',
        stagger: 6,
      }),
      addMotion('clip_fl30-sp', rig.artId, 480, 116, 'speakingIndicator', {
        bars: 9,
        barWidth: 12,
        gap: 10,
        height: 84,
        y: 38,
        colorFrom: brandColor,
        colorTo: '#38bdf8',
      }),
      addMotion(
        'clip_fl30-t4',
        rig.textId,
        472,
        126,
        'typeText',
        {
          text: 'Built for fast teams.',
          mode: 'words',
          stagger: 6,
          fontSize: 92,
          fontWeight: '600',
          color: '#f8fafc',
          highlight: 'fast',
          highlightColor: brandColor,
          vertical: 'bottom',
          padding: 150,
        },
        {},
      ),
    );

    // Beat 5 (600-750): Creative output poster + crop marks + side headline
    c.push(
      addMotion('clip_fl30-art', rig.artId, 616, 132, 'posterArt', {
        pattern: 'waves',
        fins: 12,
        width: 480,
        height: 600,
        x: -380,
        y: 0,
        colorA: '#0f172a',
        colorB: brandColor,
        colorC: '#67e8f9',
        paper: '#e0f2fe',
        titleColor: '#0c4a6e',
        title: 'NOVA',
        subtitle: 'Launch / 01',
      }),
      addMotion('clip_fl30-crop', rig.fxId, 622, 126, 'cropMarks', {
        width: 480,
        height: 600,
        x: -380,
        y: 0,
        color: '#cbd5e1',
        drawStart: 6,
        drawFrames: 18,
      }),
      addMotion(
        'clip_fl30-t5',
        rig.textId,
        626,
        122,
        'typeText',
        {
          text: 'Ready to export.',
          mode: 'words',
          stagger: 8,
          fontSize: 92,
          fontWeight: '700',
          color: '#f8fafc',
          align: 'center',
          padding: 120,
          highlight: 'export',
          highlightColor: '#34d399',
        },
        { x: 320 },
      ),
    );

    // Beat 6 (750-900): Closing CTA
    c.push(
      addMotion(
        'clip_fl30-t6',
        rig.textId,
        766,
        134,
        'typeText',
        {
          text: subtitle,
          mode: 'none',
          enter: 'pop',
          enterFrames: 18,
          fontSize: 100,
          fontWeight: '700',
          color: '#ffffff',
        },
        { y: -44 },
      ),
      addMotion('clip_fl30-cta', rig.uiId, 780, 120, 'pill', {
        label: 'Launch now',
        labelAfter: 'Live today',
        switchAt: 36,
        pressAt: 32,
        dotColorOff: '#94a3b8',
        dotColorOn: '#22c55e',
        scale: 1.4,
        y: 130,
      }),
    );

    c.push(
      addMarker('mrk_fl30-1', 0, 'Opening'),
      addMarker('mrk_fl30-2', 150, 'Problem'),
      addMarker('mrk_fl30-3', 300, 'Interface'),
      addMarker('mrk_fl30-4', 450, 'Teams'),
      addMarker('mrk_fl30-5', 600, 'Output'),
      addMarker('mrk_fl30-6', 750, 'CTA'),
    );

    return c;
  },
};

const verticalReel15s: ProjectRecipe = {
  id: 'verticalReel15s',
  name: 'Vertical Reel (15s)',
  description:
    'Punchy 9:16 social reel sized inside vertical safe margins with an oversized bouncing headline, speaking avatar moment, annotated checklist card, and bold CTA end card.',
  category: 'Social',
  preset: '9:16',
  durationInFrames: 450,
  tags: ['social', '9:16', 'vertical', 'reel', 'avatar', 'checklist'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Create faster.',
      subtitle: 'studio.example',
      brandColor: '#ec4899',
    });
    const rig = ensureTrackRig(project, 'vr15');
    const c = rig.commands;

    const bg1 = 'clip_vr15-bg1';
    const bg2 = 'clip_vr15-bg2';
    const bg3 = 'clip_vr15-bg3';
    const bg4 = 'clip_vr15-bg4';

    c.push(
      addMotion(bg1, rig.videoId, 0, 120, 'background', {
        mode: 'linear',
        color: '#120a24',
        color2: '#2e1065',
        angle: 170,
      }),
      addMotion(bg2, rig.videoId, 105, 135, 'background', {
        mode: 'radial',
        color: '#1e293b',
        color2: '#090d1a',
      }),
      addMotion(bg3, rig.videoId, 225, 130, 'background', { mode: 'solid', color: '#faf7f2' }),
      addMotion(bg4, rig.videoId, 340, 110, 'background', {
        mode: 'linear',
        color: '#18181b',
        color2: brandColor,
        angle: 160,
      }),
      addTransition('trn_vr15-1', bg1, bg2, 15, 'wave', {
        direction: 'up',
        edge: 'wavy',
        edgeColor: brandColor,
        waves: 3,
      }),
      addTransition('trn_vr15-2', bg2, bg3, 15, 'slide', { direction: 'up', edge: 'soft' }),
      addTransition('trn_vr15-3', bg3, bg4, 15, 'zoom'),
    );

    // Beat 1: Oversized vertical hook
    c.push(
      addMotion(
        'clip_vr15-t1',
        rig.textId,
        0,
        112,
        'typeText',
        {
          text: title,
          mode: 'none',
          enter: 'bounce',
          enterStagger: 6,
          fontSize: 108,
          fontWeight: '700',
          color: '#f8fafc',
          highlight: highlightWord(title),
          highlightColor: brandColor,
          padding: 96,
        },
        { y: -40 },
      ),
      addMotion('clip_vr15-bar', rig.uiId, 12, 98, 'shape', {
        kind: 'roundedRect',
        width: 240,
        height: 14,
        radius: 7,
        y: 220,
        fill: brandColor,
        enter: 'wipe',
        enterFrames: 18,
      }),
    );

    // Beat 2: Speaking avatar moment
    c.push(
      addMotion('clip_vr15-av', rig.uiId, 118, 112, 'avatar', {
        shape: 'circle',
        size: 260,
        y: -180,
        initials: 'NK',
        color: brandColor,
        borderColor: '#0f172a',
        name: 'Noah',
        nameStyle: 'chip',
        nameBackground: '#ffffff',
        nameColor: '#0f172a',
        speaking: 'both',
        speakingColor: '#22c55e',
        speakingStart: 10,
      }),
      addMotion('clip_vr15-t2', rig.textId, 122, 108, 'typeText', {
        text: 'One timeline. Total control.',
        mode: 'words',
        stagger: 6,
        fontSize: 96,
        fontWeight: '600',
        color: '#f8fafc',
        highlight: 'Total',
        highlightColor: '#22c55e',
        vertical: 'bottom',
        padding: 280,
      }),
    );

    // Beat 3: Stacked checklist panel + hand-drawn scribble
    c.push(
      addMotion('clip_vr15-ui', rig.uiId, 238, 110, 'uiPanel', {
        width: 900,
        fontSize: 34,
        chrome: 'header',
        title: 'Quick Win',
        accentColor: brandColor,
        y: -40,
        content: '# Launch reel\n[x] Open with a bold hook\n[x] Keep safe margins\n[ ] Publish everywhere',
        enter: 'rise',
        enterFrames: 16,
        revealStagger: 10,
      }),
      addMotion(
        'clip_vr15-scr',
        rig.fxId,
        262,
        82,
        'scribble',
        {
          shape: 'ellipseLoose',
          width: 560,
          height: 110,
          color: brandColor,
          strokeWidth: 10,
          cursor: 'marker',
          cursorAfter: 'hide',
          drawStart: 4,
          drawFrames: 22,
        },
        { x: -110, y: 120 },
      ),
    );

    // Beat 4: Vertical CTA end card
    c.push(
      addMotion(
        'clip_vr15-end',
        rig.textId,
        354,
        96,
        'typeText',
        {
          text: subtitle,
          mode: 'none',
          enter: 'pop',
          enterFrames: 18,
          fontSize: 102,
          fontWeight: '700',
          color: '#ffffff',
          padding: 96,
        },
        { y: -60 },
      ),
      addMotion('clip_vr15-cta', rig.uiId, 368, 82, 'pill', {
        label: 'Follow along',
        labelAfter: 'See more',
        switchAt: 30,
        pressAt: 26,
        dotColorOff: '#94a3b8',
        dotColorOn: '#22c55e',
        scale: 1.5,
        y: 180,
      }),
    );

    c.push(
      addMarker('mrk_vr15-1', 0, 'Hook'),
      addMarker('mrk_vr15-2', 120, 'Speaker'),
      addMarker('mrk_vr15-3', 240, 'Checklist'),
      addMarker('mrk_vr15-4', 355, 'CTA'),
    );

    return c;
  },
};

const uiWalkthrough20s: ProjectRecipe = {
  id: 'uiWalkthrough20s',
  name: 'UI Walkthrough (20s)',
  description:
    'Clean 1080p product walkthrough featuring a thread uiPanel, animated pointer click path, camera zoom into detail, scribble annotation, checklist summary, and closing CTA.',
  category: 'Walkthrough',
  preset: '16:9',
  durationInFrames: 600,
  tags: ['walkthrough', '16:9', 'ui', 'pointer', 'camera', 'checklist'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Ship reviews in minutes.',
      subtitle: 'studio.example',
      brandColor: '#2563eb',
    });
    const rig = ensureTrackRig(project, 'uw20');
    const c = rig.commands;

    const bg1 = 'clip_uw20-bg1';
    const bg2 = 'clip_uw20-bg2';
    const bg3 = 'clip_uw20-bg3';
    const bg4 = 'clip_uw20-bg4';

    c.push(
      addMotion(bg1, rig.videoId, 0, 120, 'background', {
        mode: 'linear',
        color: '#0b1120',
        color2: '#1e293b',
        angle: 160,
      }),
      addMotion(bg2, rig.videoId, 105, 225, 'background', { mode: 'solid', color: '#f4f4f6' }),
      addMotion(bg3, rig.videoId, 315, 180, 'background', { mode: 'solid', color: '#0f172a' }),
      addMotion(bg4, rig.videoId, 480, 120, 'background', {
        mode: 'linear',
        color: '#0b1120',
        color2: brandColor,
        angle: 135,
      }),
      addTransition('trn_uw20-1', bg1, bg2, 15, 'fade'),
      addTransition('trn_uw20-2', bg2, bg3, 15, 'push', { direction: 'left' }),
      addTransition('trn_uw20-3', bg3, bg4, 15, 'fade'),
    );

    // Beat 1: Title intro
    c.push(
      addMotion('clip_uw20-t1', rig.textId, 0, 110, 'typeText', {
        text: title,
        mode: 'type',
        charsPerSecond: 28,
        fontSize: 94,
        fontWeight: '600',
        color: '#f8fafc',
        highlight: highlightWord(title),
        highlightColor: '#38bdf8',
      }),
    );

    // Beat 2: Thread UI walkthrough + pointer path + scribble circle + camera zoom
    c.push(
      addMotion('clip_uw20-ui', rig.uiId, 120, 200, 'uiPanel', {
        width: 1180,
        fontSize: 32,
        chrome: 'window',
        title: 'Project Thread',
        accentColor: brandColor,
        content:
          ':hash: **release-notes** ~24 members~\n---\n@avatar:1 **Elena** ~10:12 AM~ | Final frames are rendered.\n@avatar:4 **Devon** ~10:15 AM~ | Ready to review the opening cut?\n[card :canvas: **Intro sequence** ~1920x1080 · 30 fps~]',
        enter: 'rise',
        enterFrames: 18,
        revealStagger: 10,
        highlightRow: 4,
        highlightAt: 85,
      }),
      addMotion('clip_uw20-ptr', rig.fxId, 145, 160, 'pointer', {
        style: 'arrow',
        size: 72,
        path: '-380,220@0; -40,-35@36 click; -120,120@76 click; -120,120@130',
        rippleColor: brandColor,
        enter: 6,
        exit: 6,
      }),
      addMotion(
        'clip_uw20-scr',
        rig.artId,
        205,
        110,
        'scribble',
        {
          shape: 'ellipseLoose',
          width: 720,
          height: 150,
          color: '#e5484d',
          strokeWidth: 8,
          cursor: 'pencil',
          cursorAfter: 'hide',
          drawStart: 6,
          drawFrames: 24,
        },
        { x: -120, y: 120 },
      ),
      addMotion('clip_uw20-cam', rig.cameraId, 190, 126, 'camera', { originX: 0, originY: 0 }),
      addKey('clip_uw20-cam', 'scale', 0, 1),
      addKey('clip_uw20-cam', 'scale', 42, 1.24),
      addKey('clip_uw20-cam', 'scale', 86, 1.24),
      addKey('clip_uw20-cam', 'scale', 125, 1),
      addKey('clip_uw20-cam', 'x', 0, 0),
      addKey('clip_uw20-cam', 'x', 42, -90),
      addKey('clip_uw20-cam', 'x', 86, -90),
      addKey('clip_uw20-cam', 'x', 125, 0),
      addKey('clip_uw20-cam', 'y', 0, 0),
      addKey('clip_uw20-cam', 'y', 42, 80),
      addKey('clip_uw20-cam', 'y', 86, 80),
      addKey('clip_uw20-cam', 'y', 125, 0),
    );

    // Beat 3: Checklist summary
    c.push(
      addMotion('clip_uw20-t3', rig.textId, 328, 156, 'typeText', {
        text: 'Three quick steps',
        mode: 'words',
        stagger: 6,
        fontSize: 90,
        fontWeight: '600',
        color: '#f8fafc',
        vertical: 'top',
        padding: 130,
      }),
      addMotion('clip_uw20-chk', rig.uiId, 336, 148, 'uiPanel', {
        width: 1020,
        fontSize: 34,
        y: 80,
        background: '#1e293b',
        textColor: '#f8fafc',
        mutedColor: '#94a3b8',
        borderColor: '#334155',
        accentColor: brandColor,
        content:
          '[x] Draft scenes in one workspace\n[x] Review changes frame by frame\n[x] Export crisp 1080p video',
        enter: 'rise',
        enterFrames: 18,
        revealStagger: 18,
      }),
      addMotion('clip_uw20-icon', rig.fxId, 344, 140, 'icon', {
        name: 'check',
        color: '#ffffff',
        background: 'circle',
        backgroundColor: '#22c55e',
        size: 84,
        x: 470,
        y: -255,
      }),
    );

    // Beat 4: Closing CTA
    c.push(
      addMotion(
        'clip_uw20-end',
        rig.textId,
        492,
        108,
        'typeText',
        {
          text: subtitle,
          mode: 'none',
          enter: 'pop',
          enterFrames: 18,
          fontSize: 98,
          fontWeight: '700',
          color: '#ffffff',
        },
        { y: -44 },
      ),
      addMotion('clip_uw20-cta', rig.uiId, 506, 94, 'pill', {
        label: 'Try the walkthrough',
        labelAfter: 'Open studio',
        switchAt: 34,
        pressAt: 30,
        dotColorOff: '#94a3b8',
        dotColorOn: '#22c55e',
        scale: 1.35,
        y: 130,
      }),
    );

    c.push(
      addMarker('mrk_uw20-1', 0, 'Intro'),
      addMarker('mrk_uw20-2', 120, 'Thread Demo'),
      addMarker('mrk_uw20-3', 330, 'Summary'),
      addMarker('mrk_uw20-4', 495, 'End Card'),
    );

    return c;
  },
};

const kineticQuote10s: ProjectRecipe = {
  id: 'kineticQuote10s',
  name: 'Kinetic Quote (10s)',
  description:
    'Bold editorial statement with large rising typography, subtle angled gradient background, animated underline highlight, gentle camera drift, and speaker avatar credit.',
  category: 'Editorial',
  preset: '16:9',
  durationInFrames: 300,
  tags: ['quote', '16:9', 'editorial', 'typography', 'avatar'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Great motion feels effortless before it looks complex.',
      subtitle: 'Maya Chen',
      brandColor: '#f59e0b',
    });
    const initials =
      subtitle
        .split(/\s+/)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('')
        .slice(0, 2) || 'MC';
    const rig = ensureTrackRig(project, 'kq10');
    const c = rig.commands;

    c.push(
      addMotion('clip_kq10-bg', rig.videoId, 0, 300, 'background', {
        mode: 'linear',
        color: '#11101b',
        color2: '#1e1b33',
        angle: 135,
      }),
      addMotion('clip_kq10-rule', rig.uiId, 0, 300, 'shape', {
        kind: 'line',
        width: 140,
        height: 6,
        y: -250,
        fill: brandColor,
        enter: 'wipe',
        enterStart: 6,
        enterFrames: 20,
      }),
      addMotion(
        'clip_kq10-quote',
        rig.textId,
        0,
        300,
        'typeText',
        {
          text: title,
          mode: 'none',
          enter: 'rise',
          enterStagger: 4,
          enterFrames: 18,
          fontSize: 90,
          fontWeight: '600',
          color: '#f8fafc',
          highlight: highlightWord(title),
          highlightColor: brandColor,
          annotate: 'underline',
          annotateColor: brandColor,
          annotateWidth: 6,
          annotateStart: 56,
          annotateFrames: 22,
          padding: 160,
        },
        { y: -30 },
      ),
      addMotion('clip_kq10-av', rig.artId, 88, 212, 'avatar', {
        shape: 'circle',
        size: 112,
        y: 280,
        initials,
        color: brandColor,
        borderColor: '#11101b',
        name: subtitle.slice(0, 40),
        nameStyle: 'below',
        nameColor: '#e2e8f0',
        speaking: 'none',
        enter: 'rise',
        enterFrames: 18,
        idle: 0,
      }),
      addMotion('clip_kq10-cam', rig.cameraId, 0, 300, 'camera', { originX: 0, originY: 0 }),
      addKey('clip_kq10-cam', 'scale', 0, 1),
      addKey('clip_kq10-cam', 'scale', 299, 1.05),
      addMarker('mrk_kq10-1', 0, 'Quote'),
      addMarker('mrk_kq10-2', 88, 'Credit'),
      addMarker('mrk_kq10-3', 240, 'Hold'),
    );

    return c;
  },
};

const chapterOpener5s: ProjectRecipe = {
  id: 'chapterOpener5s',
  name: 'Chapter Opener (5s)',
  description:
    'Reusable 1080p chapter card and bumper with sleek accent bands, rotating rings poster motif, bold chapter headline, subtitle badge, and smooth wavy exit transition.',
  category: 'Bumper',
  preset: '16:9',
  durationInFrames: 150,
  tags: ['chapter', '16:9', 'bumper', 'opener', 'wave', 'poster'],
  build(project, opts) {
    const { title, subtitle, brandColor } = resolveOpts(opts, {
      title: 'Chapter 02: Rhythm',
      subtitle: 'Pacing, cuts, and transitions',
      brandColor: '#10b981',
    });
    const rig = ensureTrackRig(project, 'co5');
    const c = rig.commands;

    const bg1 = 'clip_co5-bg1';
    const bg2 = 'clip_co5-bg2';

    c.push(
      addMotion(bg1, rig.videoId, 0, 130, 'background', {
        mode: 'linear',
        color: '#0a0f1c',
        color2: '#132a2e',
        angle: 135,
      }),
      addMotion(bg2, rig.videoId, 114, 36, 'background', {
        mode: 'solid',
        color: '#0a0f1c',
      }),
      addTransition('trn_co5-exit', bg1, bg2, 16, 'wave', {
        direction: 'up',
        edge: 'wavy',
        edgeColor: brandColor,
        waves: 3,
        amplitude: 50,
      }),
      addMotion('clip_co5-band', rig.uiId, 0, 126, 'shape', {
        kind: 'band',
        y: -530,
        height: 20,
        fill: brandColor,
        enter: 'wipe',
        enterFrames: 16,
      }),
      addMotion('clip_co5-motif', rig.artId, 0, 126, 'posterArt', {
        pattern: 'rings',
        fins: 10,
        width: 380,
        height: 380,
        x: 560,
        y: 0,
        radius: 190,
        colorA: '#064e3b',
        colorB: brandColor,
        colorC: '#6ee7b7',
        paper: '#0a0f1c',
        title: '',
        subtitle: '',
        shadow: 0.35,
        rotateSpeed: 18,
      }),
      addMotion(
        'clip_co5-title',
        rig.textId,
        4,
        122,
        'typeText',
        {
          text: title,
          mode: 'none',
          enter: 'rise',
          enterStagger: 5,
          exit: 'up',
          exitStart: 96,
          exitFrames: 18,
          fontSize: 98,
          fontWeight: '700',
          color: '#f8fafc',
          highlight: highlightWord(title),
          highlightColor: brandColor,
          align: 'left',
          padding: 150,
        },
        { y: -36 },
      ),
      addMotion('clip_co5-sub', rig.fxId, 16, 108, 'pill', {
        label: subtitle.slice(0, 40),
        switchAt: 0,
        pressAt: 0,
        dot: true,
        dotColorOff: brandColor,
        background: '#111827',
        color: '#f8fafc',
        borderColor: brandColor,
        fontSize: 28,
        y: 150,
      }),
      addMarker('mrk_co5-1', 0, 'Open'),
      addMarker('mrk_co5-2', 114, 'Wave Exit'),
    );

    return c;
  },
};

export const RECIPES: readonly ProjectRecipe[] = Object.freeze([
  productPromo15s,
  featureLaunch30s,
  verticalReel15s,
  uiWalkthrough20s,
  kineticQuote10s,
  chapterOpener5s,
]);

const RECIPE_BY_ID: ReadonlyMap<string, ProjectRecipe> = new Map(
  RECIPES.map((recipe) => [recipe.id, recipe]),
);

export const RECIPE_SUMMARIES: readonly RecipeSummary[] = Object.freeze(
  RECIPES.map(({ build: _build, ...summary }) => summary),
);

export function getRecipe(recipeId: string): ProjectRecipe | undefined {
  return RECIPE_BY_ID.get(recipeId);
}

export function buildRecipeCommands(recipeId: string, project: Project, opts?: RecipeOptions): Command[] {
  const recipe = getRecipe(recipeId);
  if (!recipe) throw new Error(`Unknown recipe: ${recipeId}`);
  return recipe.build(project, opts);
}
