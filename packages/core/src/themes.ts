// Curated brand themes and pure command builder for restyling a project in one undoable batch.
import { fieldsFor } from './catalog';
import type { Command } from './commands';
import type { Fields, Props } from './fields';
import type { MotionClip, Project } from './model';

export const BRAND_THEME_IDS = [
  'editorialCream',
  'midnightNeon',
  'studioAubergine',
  'swissMinimal',
  'warmCinema',
  'emeraldSaaS',
] as const;

export type BrandThemeId = (typeof BRAND_THEME_IDS)[number];

export type BrandTheme = {
  id: BrandThemeId;
  name: string;
  description: string;
  background: string;
  panel: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  highlight: string;
  onAccent: string;
};

export const BRAND_THEMES: Readonly<Record<BrandThemeId, BrandTheme>> = Object.freeze({
  editorialCream: {
    id: 'editorialCream',
    name: 'Editorial Cream',
    description: 'Warm cream canvas with deep plum ink, electric blue accent and gold highlight.',
    background: '#fff9f2',
    panel: '#f5ede2',
    border: '#dfd2c3',
    text: '#2a1230',
    muted: '#6e5273',
    accent: '#0564c4',
    highlight: '#fcd462',
    onAccent: '#ffffff',
  },
  midnightNeon: {
    id: 'midnightNeon',
    name: 'Midnight Neon',
    description: 'Obsidian canvas with crisp white ink, cyan glow and violet accent.',
    background: '#0b0d17',
    panel: '#15192b',
    border: '#28304d',
    text: '#f8fafc',
    muted: '#94a3b8',
    accent: '#38bdf8',
    highlight: '#a855f7',
    onAccent: '#0b0d17',
  },
  studioAubergine: {
    id: 'studioAubergine',
    name: 'Studio Aubergine',
    description: 'Deep aubergine canvas with pure white ink, sky highlight and warm amber.',
    background: '#321134',
    panel: '#431a46',
    border: '#5e2b63',
    text: '#ffffff',
    muted: '#d8b4dc',
    accent: '#86d8fc',
    highlight: '#fcb836',
    onAccent: '#220924',
  },
  swissMinimal: {
    id: 'swissMinimal',
    name: 'Swiss Minimal',
    description: 'Off-white canvas with jet black ink, vermilion red and cool slate.',
    background: '#f5f5f3',
    panel: '#ffffff',
    border: '#d6d6d0',
    text: '#111111',
    muted: '#64748b',
    accent: '#e63946',
    highlight: '#64748b',
    onAccent: '#ffffff',
  },
  warmCinema: {
    id: 'warmCinema',
    name: 'Warm Cinema',
    description: 'Charcoal canvas with bone ink, amber gold and coral highlight.',
    background: '#141210',
    panel: '#211d1a',
    border: '#3a322d',
    text: '#f4efe6',
    muted: '#b0a699',
    accent: '#f59e0b',
    highlight: '#fb7185',
    onAccent: '#141210',
  },
  emeraldSaaS: {
    id: 'emeraldSaaS',
    name: 'Emerald SaaS',
    description: 'Deep forest canvas with mint white ink, vibrant emerald and lime highlight.',
    background: '#071a14',
    panel: '#0e2920',
    border: '#1c4436',
    text: '#ecfdf5',
    muted: '#86b8a5',
    accent: '#10b981',
    highlight: '#a3e635',
    onAccent: '#071a14',
  },
});

function colorPatchForClip(clip: MotionClip, fields: Fields, theme: BrandTheme): Props {
  const generic: Record<string, string> = {
    background: theme.background,
    bgColor: theme.background,
    paperColor: theme.background,
    paper: theme.background,
    panelColor: theme.panel,
    titleBarColor: theme.panel,
    barColor: theme.panel,
    bodyFrom: theme.background,
    bodyTo: theme.panel,
    borderColor: theme.border,
    color: theme.text,
    textColor: theme.text,
    titleColor: theme.text,
    inkColor: theme.text,
    labelColor: theme.text,
    cursorColor: theme.text,
    tickColor: theme.text,
    mutedColor: theme.muted,
    dotColorOff: theme.muted,
    accent: theme.accent,
    accentColor: theme.accent,
    buttonColor: theme.accent,
    backgroundColor: theme.accent,
    colorFrom: theme.accent,
    gradientFrom: theme.accent,
    boxColor: theme.accent,
    dotColorOn: theme.accent,
    annotateColor: theme.accent,
    strokeColor: theme.accent,
    fill: theme.panel,
    outline: theme.background,
    initialsColor: theme.onAccent,
    highlightColor: theme.highlight,
    highlightColor2: theme.highlight,
    colorTo: theme.highlight,
    gradientTo: theme.highlight,
    fxColor: theme.highlight,
    rippleColor: theme.highlight,
    speakingColor: theme.highlight,
    from: theme.accent,
    to: theme.highlight,
  };

  let overrides: Record<string, string> | undefined;
  if (clip.component.type === 'template') {
    switch (clip.component.id) {
      case 'background':
        overrides = { color: theme.background, color2: theme.panel };
        break;
      case 'scribble':
        overrides = { color: theme.accent };
        break;
      case 'avatar':
        overrides = {
          color: theme.accent,
          initialsColor: theme.onAccent,
          borderColor: theme.background,
          nameColor: theme.text,
          nameBackground: theme.panel,
          speakingColor: theme.highlight,
        };
        break;
      case 'avatarStack':
        overrides = {
          borderColor: theme.background,
          initialsColor: theme.onAccent,
          badgeColor: theme.accent,
        };
        break;
      case 'pointer':
        overrides = {
          color: theme.text,
          outline: theme.background,
          rippleColor: theme.accent,
        };
        break;
      case 'posterArt':
        overrides = {
          colorA: theme.background,
          colorB: theme.accent,
          colorC: theme.highlight,
          paper: theme.panel,
          titleColor: theme.text,
        };
        break;
      case 'shape':
        overrides = {
          fill: theme.panel,
          color2: theme.accent,
          strokeColor: theme.accent,
        };
        break;
      case 'imageCard':
        overrides = {
          background: theme.panel,
          borderColor: theme.border,
          labelColor: theme.text,
        };
        break;
      case 'pill':
        overrides = {
          background: theme.panel,
          color: theme.text,
          borderColor: theme.border,
          dotColorOff: theme.muted,
          dotColorOn: theme.accent,
        };
        break;
      case 'uiPanel':
        overrides = {
          background: theme.panel,
          titleBarColor: theme.background,
          textColor: theme.text,
          mutedColor: theme.muted,
          accentColor: theme.accent,
          borderColor: theme.border,
        };
        break;
      case 'icon': {
        const hasBg = typeof clip.props.background === 'string' && clip.props.background !== 'none';
        overrides = {
          color: hasBg ? theme.onAccent : theme.text,
          backgroundColor: theme.accent,
        };
        break;
      }
      case 'halftone':
        overrides = {
          inkColor: theme.accent,
          paperColor: theme.background,
        };
        break;
    }
  }

  const patch: Props = {};
  for (const [name, field] of Object.entries(fields)) {
    if (field.type !== 'color') continue;
    const next = overrides && Object.hasOwn(overrides, name) ? overrides[name] : generic[name];
    if (next === undefined || clip.props[name] === next) continue;
    patch[name] = next;
  }
  return patch;
}

/**
 * Build `clip.props` commands that restyle every motion clip on unlocked tracks to the chosen brand theme.
 * Only touches fields declared with `type: 'color'` on each clip's template schema.
 */
export function buildApplyThemeCommands(
  project: Pick<Project, 'tracks' | 'clips' | 'components'>,
  themeId: BrandThemeId,
): Command[] {
  const theme = Object.hasOwn(BRAND_THEMES, themeId) ? BRAND_THEMES[themeId] : undefined;
  if (!theme) return [];
  const unlockedTracks = new Set(project.tracks.filter((track) => !track.locked).map((track) => track.id));
  const commands: Command[] = [];
  for (const clip of Object.values(project.clips)) {
    if (clip.kind !== 'motion' || !unlockedTracks.has(clip.trackId)) continue;
    const fields = fieldsFor(project, clip.component);
    if (!fields) continue;
    const patch = colorPatchForClip(clip, fields, theme);
    if (Object.keys(patch).length > 0) commands.push({ op: 'clip.props', id: clip.id, patch });
  }
  return commands;
}
