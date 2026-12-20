// Pure one-shot scene layout composer. Produces balanced, safe-area-compliant multi-track
// Command batches for common motion-design layouts without mutating project state (R1/R2).
import { z } from 'zod';
import type { Command } from './commands';
import {
  type Clip,
  FrameSchema,
  type Key,
  type KeyChannel,
  LengthSchema,
  MAX_FRAMES,
  type MotionClip,
  type Project,
} from './model';
import { clipEnd } from './time';
import { newId } from './writer';

export const SCENE_COMPOSE_LAYOUTS = [
  'heroTitle',
  'uiShowcase',
  'twoUpCompare',
  'splitBand',
  'avatarCall',
  'closingCard',
] as const;

export const SceneComposeLayoutSchema = z.enum(SCENE_COMPOSE_LAYOUTS);
export type SceneComposeLayout = z.infer<typeof SceneComposeLayoutSchema>;

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use a 6-digit hex color like #0f172a');

export const SceneComposeSpecSchema = z.strictObject({
  layout: SceneComposeLayoutSchema,
  start: FrameSchema,
  length: LengthSchema,
  title: z.string().max(240).optional(),
  subtitle: z.string().max(240).optional(),
  bgColor: HexColorSchema.optional(),
  accentColor: HexColorSchema.optional(),
  textColor: HexColorSchema.optional(),
  includeCamera: z.boolean().default(true),
});

export type SceneComposeSpec = z.input<typeof SceneComposeSpecSchema>;

export type SceneComposePlan = {
  commands: Command[];
  clipIds: string[];
  trackIds: string[];
  summary: string;
};

type TrackRole = 'bg' | 'content' | 'content2' | 'text' | 'overlay' | 'overlay2' | 'camera';

const ROLE_META: Record<TrackRole, { name: string; kind: 'video' | 'overlay'; aliases: string[] }> = {
  bg: { name: 'Background', kind: 'video', aliases: ['background', 'video'] },
  content: { name: 'Content', kind: 'overlay', aliases: ['content'] },
  content2: { name: 'Content 2', kind: 'overlay', aliases: ['content 2'] },
  text: { name: 'Text', kind: 'overlay', aliases: ['text'] },
  overlay: { name: 'Overlay', kind: 'overlay', aliases: ['overlay'] },
  overlay2: { name: 'Overlay 2', kind: 'overlay', aliases: ['overlay 2'] },
  camera: { name: 'Camera', kind: 'overlay', aliases: ['camera'] },
};

const MAX_TRACKS = 32;

const LAYOUT_LABELS: Record<SceneComposeLayout, string> = {
  heroTitle: 'Hero title',
  uiShowcase: 'UI showcase',
  twoUpCompare: 'Two-up comparison',
  splitBand: 'Split band',
  avatarCall: 'Avatar call',
  closingCard: 'Closing card',
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const truncate = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

function parseRgb(hex: string): [number, number, number] {
  const clean = hex.slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const byte = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/** Shift a hex colour toward black (amount < 0) or white (amount > 0). */
function shiftHex(hex: string, amount: number): string {
  const [r, g, b] = parseRgb(hex);
  if (amount >= 0) return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  const f = 1 + amount;
  return toHex(r * f, g * f, b * f);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

function isDark(hex: string): boolean {
  return relativeLuminance(hex) < 0.45;
}

function isCameraClip(clip: Clip): boolean {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

type VirtualTrack = {
  id: string;
  name: string;
  kind: Project['tracks'][number]['kind'];
  locked: boolean;
  hidden: boolean;
  hasCamera: boolean;
  hasNonCamera: boolean;
  isFree: boolean;
};

function overlapsWindow(clip: Pick<Clip, 'start' | 'length'>, start: number, end: number): boolean {
  return clip.start < end && clipEnd(clip) > start;
}

function resolveTracks(
  project: Project,
  roles: readonly TrackRole[],
  start: number,
  length: number,
): { trackByRole: Record<TrackRole, string>; commands: Command[]; trackIds: string[] } {
  const end = start + length;
  const clipsByTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const list = clipsByTrack.get(clip.trackId);
    if (list) list.push(clip);
    else clipsByTrack.set(clip.trackId, [clip]);
  }

  const tracks: VirtualTrack[] = project.tracks.map((t) => {
    const list = clipsByTrack.get(t.id) ?? [];
    const hasCamera = list.some(isCameraClip);
    const hasNonCamera = list.some((c) => !isCameraClip(c));
    return {
      id: t.id,
      name: t.name,
      kind: t.kind,
      locked: t.locked,
      hidden: t.hidden,
      hasCamera,
      hasNonCamera,
      isFree: !t.locked && !t.hidden && list.every((c) => !overlapsWindow(c, start, end)),
    };
  });

  const isCameraTrack = (t: VirtualTrack) =>
    t.hasCamera || (t.kind === 'overlay' && t.name.trim().toLowerCase() === 'camera' && !t.hasNonCamera);

  const commands: Command[] = [];
  const trackByRole = {} as Record<TrackRole, string>;
  const usedIds: string[] = [];
  let cursor = 0;

  for (const role of roles) {
    const meta = ROLE_META[role];
    if (role === 'camera') {
      let maxVisualNonCameraIdx = -1;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i] as VirtualTrack;
        if ((t.kind === 'video' || t.kind === 'overlay') && !isCameraTrack(t)) {
          maxVisualNonCameraIdx = i;
        }
      }
      const minCamIdx = Math.max(cursor, maxVisualNonCameraIdx + 1);
      const reusableIdx = tracks.findIndex(
        (t, i) =>
          i >= minCamIdx &&
          t.kind === 'overlay' &&
          t.isFree &&
          !t.hasNonCamera &&
          meta.aliases.includes(t.name.trim().toLowerCase()),
      );
      const fallbackIdx =
        reusableIdx >= 0
          ? reusableIdx
          : tracks.findIndex((t, i) => i >= minCamIdx && t.kind === 'overlay' && t.isFree && !t.hasNonCamera);

      if (fallbackIdx >= 0) {
        const chosen = tracks[fallbackIdx] as VirtualTrack;
        chosen.isFree = false;
        chosen.hasCamera = true;
        trackByRole[role] = chosen.id;
        usedIds.push(chosen.id);
        cursor = fallbackIdx + 1;
      } else {
        if (tracks.length >= MAX_TRACKS) {
          throw new Error(`Track limit (${MAX_TRACKS}) reached; cannot add ${meta.name} track.`);
        }
        const id = newId('trk');
        commands.push({ op: 'track.add', id, kind: 'overlay', name: meta.name });
        tracks.push({
          id,
          name: meta.name,
          kind: 'overlay',
          locked: false,
          hidden: false,
          hasCamera: true,
          hasNonCamera: false,
          isFree: false,
        });
        trackByRole[role] = id;
        usedIds.push(id);
        cursor = tracks.length;
      }
      continue;
    }

    const allowedKinds = role === 'bg' ? ['video', 'overlay'] : ['overlay'];
    const firstCameraIdx = tracks.findIndex((t, i) => i >= cursor && isCameraTrack(t));
    const upperBound = firstCameraIdx >= 0 ? firstCameraIdx : tracks.length;

    let chosenIdx = tracks.findIndex(
      (t, i) =>
        i >= cursor &&
        i < upperBound &&
        allowedKinds.includes(t.kind) &&
        t.isFree &&
        !isCameraTrack(t) &&
        meta.aliases.includes(t.name.trim().toLowerCase()),
    );
    if (chosenIdx < 0 && role === 'bg') {
      chosenIdx = tracks.findIndex(
        (t, i) => i >= cursor && i < upperBound && t.kind === 'video' && t.isFree && !isCameraTrack(t),
      );
    }

    if (chosenIdx >= 0) {
      const chosen = tracks[chosenIdx] as VirtualTrack;
      chosen.isFree = false;
      chosen.hasNonCamera = true;
      trackByRole[role] = chosen.id;
      usedIds.push(chosen.id);
      cursor = chosenIdx + 1;
    } else {
      if (tracks.length >= MAX_TRACKS) {
        throw new Error(`Track limit (${MAX_TRACKS}) reached; cannot add ${meta.name} track.`);
      }
      const insertAt = Math.min(cursor, upperBound);
      const id = newId('trk');
      commands.push({ op: 'track.add', id, kind: meta.kind, name: meta.name, index: insertAt });
      tracks.splice(insertAt, 0, {
        id,
        name: meta.name,
        kind: meta.kind,
        locked: false,
        hidden: false,
        hasCamera: false,
        hasNonCamera: true,
        isFree: false,
      });
      trackByRole[role] = id;
      usedIds.push(id);
      cursor = insertAt + 1;
    }
  }

  return { trackByRole, commands, trackIds: usedIds };
}

function makeTemplateClip(opts: {
  trackId: string;
  templateId: string;
  start: number;
  length: number;
  props: MotionClip['props'];
  values?: MotionClip['values'];
}): MotionClip {
  return {
    id: newId('clip'),
    trackId: opts.trackId,
    kind: 'motion',
    start: opts.start,
    length: opts.length,
    in: 0,
    designDurationInFrames: opts.length,
    component: { type: 'template', id: opts.templateId },
    props: opts.props,
    values: opts.values ?? {},
    keys: {},
  };
}

function keySetCmds(clipId: string, channel: KeyChannel, keys: Key[]): Command[] {
  return keys.map((key) => ({ op: 'key.set', id: clipId, channel, key }));
}

function cameraPushKeys(length: number, fromScale: number, toScale: number, ease: Key['ease']): Key[] {
  if (length < 2) return [];
  return [
    { at: 0, value: fromScale, ease },
    { at: length - 1, value: toScale, ease },
  ];
}

function cameraShowcaseKeys(length: number): Key[] {
  if (length < 2) return [];
  const end = length - 1;
  if (length < 30) {
    return [
      { at: 0, value: 1, ease: 'easeInOut' },
      { at: end, value: 1.06, ease: 'easeOut' },
    ];
  }
  const zoomIn = Math.max(1, Math.round(end * 0.35));
  const holdEnd = Math.max(zoomIn + 1, Math.round(end * 0.72));
  if (holdEnd >= end) {
    return [
      { at: 0, value: 1, ease: 'easeInOut' },
      { at: end, value: 1.06, ease: 'easeOut' },
    ];
  }
  return [
    { at: 0, value: 1, ease: 'easeInOut' },
    { at: zoomIn, value: 1.08, ease: 'easeInOut' },
    { at: holdEnd, value: 1.08, ease: 'easeInOut' },
    { at: end, value: 1.02, ease: 'easeOut' },
  ];
}

/**
 * Compose a balanced, safe-area-compliant multi-track scene as a validated Command batch.
 * Pure: never mutates `project`. Ready to pass straight into `commit()` or `edit_propose`.
 */
export function buildSceneComposeCommands(project: Project, rawSpec: SceneComposeSpec): SceneComposePlan {
  const spec = SceneComposeSpecSchema.parse(rawSpec);
  if (spec.start + spec.length > MAX_FRAMES) {
    throw new Error(
      `Scene range [${spec.start}, ${spec.start + spec.length}) exceeds MAX_FRAMES (${MAX_FRAMES}).`,
    );
  }

  const isPortrait = project.preset === '9:16' || project.height > project.width;
  const W = project.width;
  const H = project.height;
  const marginX = isPortrait ? 72 : 120;
  const marginTop = isPortrait ? 180 : 80;
  const enterFrames = clamp(Math.floor(spec.length * 0.35), 1, 18);

  const bgColor = spec.bgColor ?? (spec.layout === 'closingCard' ? '#090d16' : '#0b1020');
  const bgDark = isDark(bgColor);
  const bgColor2 = shiftHex(bgColor, bgDark ? 0.08 : -0.06);
  const accentColor = spec.accentColor ?? '#3b82f6';
  const textColor = spec.textColor ?? (bgDark ? '#f8fafc' : '#0f172a');
  const mutedTextColor = shiftHex(textColor, bgDark ? -0.25 : 0.25);
  const cardBg = bgDark ? '#141c2e' : '#ffffff';
  const cardBorder = bgDark ? '#27324a' : '#e2e8f0';
  const cardTitleBar = bgDark ? '#1a243b' : '#f1f5f9';
  const cardMuted = bgDark ? '#94a3b8' : '#64748b';

  const topHeadlinePadding = isPortrait ? marginX : 84;
  const topHeadlineY = isPortrait ? Math.max(0, marginTop - marginX) : 0;
  const topHeadlineSize = isPortrait ? 58 : 72;

  const { layout, start, length, includeCamera } = spec;

  const roles: TrackRole[] = [];
  if (layout === 'heroTitle') {
    roles.push('bg', 'text');
    if (spec.subtitle) roles.push('overlay');
    if (includeCamera) roles.push('camera');
  } else if (layout === 'uiShowcase') {
    roles.push('bg', 'content', 'text', 'overlay');
    if (includeCamera) roles.push('camera');
  } else if (layout === 'twoUpCompare') {
    roles.push('bg', 'content', 'content2', 'text', 'overlay');
    if (includeCamera) roles.push('camera');
  } else if (layout === 'splitBand') {
    roles.push('bg', 'content', 'text', 'overlay');
    if (includeCamera) roles.push('camera');
  } else if (layout === 'avatarCall') {
    roles.push('bg', 'content', 'content2', 'text', 'overlay', 'overlay2');
    if (includeCamera) roles.push('camera');
  } else {
    roles.push('bg', 'text');
    if (spec.subtitle !== undefined ? spec.subtitle.trim().length > 0 : true) roles.push('overlay');
    if (includeCamera) roles.push('camera');
  }

  const { trackByRole, commands, trackIds } = resolveTracks(project, roles, start, length);
  const clipIds: string[] = [];
  const pushClip = (clip: MotionClip) => {
    clipIds.push(clip.id);
    commands.push({ op: 'clip.add', clip });
    return clip.id;
  };

  // Shared full-bleed background layer.
  pushClip(
    makeTemplateClip({
      trackId: trackByRole.bg,
      templateId: 'background',
      start,
      length,
      props: {
        mode: 'linear',
        color: bgColor,
        color2: bgColor2,
        angle: layout === 'closingCard' ? 160 : 180,
      },
    }),
  );

  if (layout === 'heroTitle') {
    const titleText = truncate(spec.title?.trim() || 'Build faster with clarity', 240);
    const hasSubtitle = Boolean(spec.subtitle?.trim());
    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: hasSubtitle ? { y: isPortrait ? -64 : -56 } : {},
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: isPortrait ? 82 : 104,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'center',
          padding: marginX,
          transparent: true,
        },
      }),
    );

    if (hasSubtitle && spec.subtitle) {
      pushClip(
        makeTemplateClip({
          trackId: trackByRole.overlay,
          templateId: 'typeText',
          start,
          length,
          values: { y: isPortrait ? 92 : 96 },
          props: {
            text: truncate(spec.subtitle.trim(), 240),
            mode: 'none',
            enter: 'rise',
            enterStagger: 2,
            enterFrames: clamp(Math.floor(spec.length * 0.35), 1, 16),
            fontSize: isPortrait ? 36 : 44,
            fontWeight: '500',
            color: mutedTextColor,
            align: 'center',
            vertical: 'center',
            padding: marginX,
            transparent: true,
          },
        }),
      );
    }

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: 0, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraPushKeys(length, 1, 1.06, 'easeInOut')));
    }
  } else if (layout === 'uiShowcase') {
    const titleText = truncate(spec.title?.trim() || 'Focused workspace', 240);
    const panelWidth = isPortrait ? 900 : 1240;
    const panelY = isPortrait ? 80 : 90;
    const panelContent = spec.subtitle?.trim()
      ? truncate(
          `# ${spec.subtitle.trim()}\n---\n[x] Layout aligned to safe area\n[x] Crisp typography scale\n[ ] Publish final cut`,
          512,
        )
      : ':hash: **release-plan** ~Active~\n---\n[x] Layout aligned to safe area\n[x] Crisp typography scale\n[ ] Publish final cut\n(Cancel) (*Publish*)';

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content,
        templateId: 'uiPanel',
        start,
        length,
        props: {
          chrome: 'window',
          title: 'Workspace',
          content: panelContent,
          width: panelWidth,
          height: 0,
          x: 0,
          y: panelY,
          radius: 24,
          padding: isPortrait ? 32 : 36,
          fontSize: 34,
          background: cardBg,
          textColor,
          mutedColor: cardMuted,
          accentColor,
          borderColor: cardBorder,
          titleBarColor: cardTitleBar,
          enter: 'rise',
          enterStart: 0,
          enterFrames,
          revealStagger: Math.min(8, Math.max(0, Math.floor(length / 18))),
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: topHeadlineY ? { y: topHeadlineY } : {},
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: topHeadlineSize,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'top',
          padding: topHeadlinePadding,
          transparent: true,
        },
      }),
    );

    // Pointer path landing on the panel action area.
    const f0 = 0;
    const f1 = clamp(Math.round(length * 0.42), 1, Math.max(1, length - 1));
    const f2 = clamp(Math.round(length * 0.78), f1, Math.max(f1, length - 1));
    const startX = isPortrait ? -220 : -340;
    const startY = panelY + (isPortrait ? 200 : 190);
    const clickX = isPortrait ? 180 : 240;
    const clickY = panelY + (isPortrait ? 120 : 110);
    const endX = clickX + 48;
    const endY = clickY + 24;
    const path =
      length < 3
        ? `${clickX},${clickY}@0`
        : `${startX},${startY}@${f0}; ${clickX},${clickY}@${f1} click; ${endX},${endY}@${f2}`;
    const fade = Math.min(6, Math.floor(length / 4));

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.overlay,
        templateId: 'pointer',
        start,
        length,
        props: {
          style: 'arrow',
          color: '#ffffff',
          outline: '#111827',
          size: isPortrait ? 64 : 68,
          path,
          ripple: true,
          rippleColor: accentColor,
          enter: fade,
          exit: fade,
        },
      }),
    );

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: panelY, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraShowcaseKeys(length)));
    }
  } else if (layout === 'twoUpCompare') {
    const titleText = truncate(spec.title?.trim() || 'Before and after', 240);
    const gutter = isPortrait ? 48 : 64;
    const cardW = isPortrait ? 880 : Math.floor((W - marginX * 2 - gutter) / 2);
    const cardH = isPortrait ? 440 : 480;
    const leftX = isPortrait ? 0 : -(cardW / 2 + gutter / 2);
    const leftY = isPortrait ? 40 - gutter / 2 - cardH / 2 : 80;
    const rightX = isPortrait ? 0 : cardW / 2 + gutter / 2;
    const rightY = isPortrait ? 40 + gutter / 2 + cardH / 2 : 80;

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content,
        templateId: 'uiPanel',
        start,
        length,
        props: {
          chrome: 'header',
          title: 'Before',
          closeButton: false,
          content: '- Manual coordinate math\n- Overlapping layers\n- Inconsistent margins',
          width: cardW,
          height: cardH,
          x: leftX,
          y: leftY,
          radius: 24,
          padding: 32,
          fontSize: isPortrait ? 32 : 34,
          background: cardBg,
          textColor: cardMuted,
          mutedColor: cardMuted,
          accentColor: cardMuted,
          borderColor: cardBorder,
          titleBarColor: cardTitleBar,
          enter: 'rise',
          enterStart: 0,
          enterFrames,
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content2,
        templateId: 'uiPanel',
        start,
        length,
        props: {
          chrome: 'header',
          title: spec.subtitle?.trim() ? truncate(spec.subtitle.trim(), 80) : 'After',
          closeButton: false,
          content: '[x] Safe-area balanced\n[x] Camera on top track\n[x] Validated in one call',
          width: cardW,
          height: cardH,
          x: rightX,
          y: rightY,
          radius: 24,
          padding: 32,
          fontSize: isPortrait ? 32 : 34,
          background: cardBg,
          textColor,
          mutedColor: cardMuted,
          accentColor,
          borderColor: accentColor,
          titleBarColor: cardTitleBar,
          enter: 'rise',
          enterStart: Math.min(6, Math.max(0, length - 1)),
          enterFrames,
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: topHeadlineY ? { y: topHeadlineY } : {},
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: topHeadlineSize,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'top',
          padding: topHeadlinePadding,
          transparent: true,
        },
      }),
    );

    // Hand-drawn scribble highlight circling the winning card.
    const drawStart = clamp(Math.floor(length * 0.3), 0, Math.max(0, length - 2));
    const drawFrames = clamp(Math.floor(length * 0.3), 1, Math.max(1, length - drawStart));
    pushClip(
      makeTemplateClip({
        trackId: trackByRole.overlay,
        templateId: 'scribble',
        start,
        length,
        values: { x: rightX, y: rightY },
        props: {
          shape: 'ellipseLoose',
          width: clamp(cardW + (isPortrait ? 56 : 72), 20, 1800),
          height: clamp(cardH + (isPortrait ? 56 : 72), 20, 1800),
          color: accentColor,
          strokeWidth: 10,
          roughness: 0.35,
          rotation: -2,
          drawStart,
          drawFrames,
          cursor: 'none',
        },
      }),
    );

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: isPortrait ? 40 : 80, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraPushKeys(length, 1, 1.04, 'easeInOut')));
    }
  } else if (layout === 'splitBand') {
    const titleText = truncate(spec.title?.trim() || 'High-contrast narrative beat', 240);
    const actionLabel = truncate(spec.subtitle?.trim() || 'Ready to ship', 120);
    const halfH = Math.round(H / 2);
    const lightBandFill = bgDark ? '#f8fafc' : '#0f172a';
    const lightBandText = bgDark ? '#0f172a' : '#f8fafc';

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content,
        templateId: 'shape',
        start,
        length,
        props: {
          kind: 'band',
          x: 0,
          y: Math.round(H / 4),
          width: W,
          height: halfH,
          fill: lightBandFill,
          gradient: 'none',
          opacity: 1,
          enter: 'wipe',
          enterStart: 0,
          enterFrames: clamp(Math.floor(length * 0.25), 1, 16),
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: { y: -Math.round(H / 4) },
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: isPortrait ? 60 : 76,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'center',
          padding: marginX,
          transparent: true,
        },
      }),
    );

    const checkAt = length < 3 ? 0 : clamp(Math.floor(length * 0.32), 1, Math.min(24, length - 1));
    pushClip(
      makeTemplateClip({
        trackId: trackByRole.overlay,
        templateId: 'checkbox',
        start,
        length,
        values: { y: Math.round(H / 4) },
        props: {
          label: actionLabel,
          checked: true,
          checkAt,
          boxColor: accentColor,
          tickColor: isDark(accentColor) ? '#ffffff' : '#0f172a',
          fillWhenChecked: true,
          color: lightBandText,
          fontSize: isPortrait ? 44 : 58,
          fontWeight: 600,
        },
      }),
    );

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: 0, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraPushKeys(length, 1, 1.03, 'easeInOut')));
    }
  } else if (layout === 'avatarCall') {
    const titleText = truncate(spec.title?.trim() || 'Sync in real time', 240);
    const avatarSize = isPortrait ? 210 : 240;
    const offsetX = isPortrait ? 230 : 320;
    const avatarY = isPortrait ? 0 : 20;
    const barsY = avatarY + Math.round(avatarSize * 0.92);
    const secondEnter = Math.min(8, Math.max(0, length - 1));
    const rightSpeakStart = Math.min(Math.floor(length * 0.3), Math.max(0, length - 1));

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content,
        templateId: 'avatar',
        start,
        length,
        props: {
          initials: 'SA',
          name: 'Speaker A',
          nameStyle: 'chip',
          nameColor: '#0f172a',
          nameBackground: '#f8fafc',
          color: accentColor,
          initialsColor: isDark(accentColor) ? '#ffffff' : '#0f172a',
          shape: 'circle',
          size: avatarSize,
          x: -offsetX,
          y: avatarY,
          border: 4,
          borderColor: bgColor,
          speaking: 'none',
          enter: 'pop',
          enterStart: 0,
          enterFrames: clamp(Math.floor(length * 0.25), 1, 14),
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.content2,
        templateId: 'avatar',
        start,
        length,
        props: {
          initials: 'SB',
          name: 'Speaker B',
          nameStyle: 'chip',
          nameColor: '#0f172a',
          nameBackground: '#f8fafc',
          color: shiftHex(accentColor, bgDark ? 0.22 : -0.22),
          initialsColor: isDark(shiftHex(accentColor, bgDark ? 0.22 : -0.22)) ? '#ffffff' : '#0f172a',
          shape: 'circle',
          size: avatarSize,
          x: offsetX,
          y: avatarY,
          border: 4,
          borderColor: bgColor,
          speaking: 'none',
          enter: 'pop',
          enterStart: secondEnter,
          enterFrames: clamp(Math.floor(length * 0.25), 1, 14),
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: topHeadlineY ? { y: topHeadlineY } : {},
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: topHeadlineSize,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'top',
          padding: topHeadlinePadding,
          transparent: true,
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.overlay,
        templateId: 'speakingIndicator',
        start,
        length,
        props: {
          bars: 7,
          barWidth: isPortrait ? 10 : 12,
          gap: isPortrait ? 7 : 8,
          height: isPortrait ? 56 : 64,
          colorFrom: accentColor,
          colorTo: shiftHex(accentColor, 0.25),
          x: -offsetX,
          y: barsY,
          seed: 7,
          activeStart: Math.min(8, Math.max(0, length - 1)),
          activeFrames: 0,
          restVisible: true,
        },
      }),
    );

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.overlay2,
        templateId: 'speakingIndicator',
        start,
        length,
        props: {
          bars: 7,
          barWidth: isPortrait ? 10 : 12,
          gap: isPortrait ? 7 : 8,
          height: isPortrait ? 56 : 64,
          colorFrom: shiftHex(accentColor, 0.25),
          colorTo: accentColor,
          x: offsetX,
          y: barsY,
          seed: 19,
          activeStart: rightSpeakStart,
          activeFrames: 0,
          restVisible: true,
        },
      }),
    );

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: avatarY, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraPushKeys(length, 1, 1.04, 'easeInOut')));
    }
  } else {
    // closingCard
    const titleText = truncate(spec.title?.trim() || 'Ready to start?', 240);
    const ctaText = spec.subtitle !== undefined ? spec.subtitle.trim() : 'Get started';
    const hasCta = ctaText.length > 0;

    pushClip(
      makeTemplateClip({
        trackId: trackByRole.text,
        templateId: 'typeText',
        start,
        length,
        values: hasCta ? { y: isPortrait ? -64 : -56 } : {},
        props: {
          text: titleText,
          mode: 'none',
          enter: 'rise',
          enterStagger: 3,
          enterFrames,
          fontSize: isPortrait ? 76 : 96,
          fontWeight: '700',
          color: textColor,
          align: 'center',
          vertical: 'center',
          padding: marginX,
          transparent: true,
        },
      }),
    );

    if (hasCta) {
      const pillLabel = truncate(ctaText, 40);
      const pressAt = length < 4 ? 0 : clamp(Math.floor(length * 0.45), 1, Math.min(900, length - 1));
      pushClip(
        makeTemplateClip({
          trackId: trackByRole.overlay,
          templateId: 'pill',
          start,
          length,
          props: {
            x: 0,
            y: isPortrait ? 160 : 130,
            scale: 1.15,
            label: pillLabel,
            labelAfter: pillLabel,
            switchAt: 0,
            dot: false,
            chevron: false,
            background: accentColor,
            color: isDark(accentColor) ? '#ffffff' : '#0f172a',
            borderColor: accentColor,
            fontSize: isPortrait ? 32 : 34,
            fontFamily: 'Inter',
            padding: isPortrait ? 32 : 36,
            pressAt,
          },
        }),
      );
    }

    if (includeCamera) {
      const camId = pushClip(
        makeTemplateClip({
          trackId: trackByRole.camera,
          templateId: 'camera',
          start,
          length,
          props: { originX: 0, originY: 0, motionBlur: false },
        }),
      );
      commands.push(...keySetCmds(camId, 'scale', cameraPushKeys(length, 1.08, 1, 'easeOut')));
    }
  }

  const addedTracks = commands.filter((c) => c.op === 'track.add').length;
  const summary =
    `${LAYOUT_LABELS[layout]} (${project.preset}) at frames ${start}–${start + length}: ` +
    `${clipIds.length} clip${clipIds.length === 1 ? '' : 's'} across ${trackIds.length} track${trackIds.length === 1 ? '' : 's'}` +
    `${addedTracks > 0 ? ` (${addedTracks} added)` : ''}` +
    `${includeCamera ? ' with top camera rig' : ''}.`;

  return { commands, clipIds, trackIds, summary };
}
