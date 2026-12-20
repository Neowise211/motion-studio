import {
  BUILTIN_CATALOG,
  type Command,
  createProject,
  type MotionClip,
  materializeProps,
  type Project,
  simulate,
  TEMPLATE_CATALOG,
} from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  type BrandColors,
  buildApplyBrandColorsCommands,
  buildApplyTypeScaleCommands,
  contrastRatio,
  hasTypographyTarget,
  isValidHex,
  normalizeHex,
  STARTER_PALETTES,
  TYPE_SCALE,
  wcagBadge,
} from './brandKit';

function apply(project: Project, commands: Command[]): Project {
  const result = simulate(project, commands);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

function makeMotionClip(
  project: Project,
  id: string,
  component: MotionClip['component'],
  start: number,
  trackIndex = 1,
): MotionClip {
  const trackId = project.tracks[trackIndex]?.id ?? '';
  if (component.type === 'builtin') {
    const def = BUILTIN_CATALOG[component.id];
    return {
      id,
      trackId,
      kind: 'motion',
      start,
      in: 0,
      length: def.defaultDurationInFrames,
      designDurationInFrames: def.defaultDurationInFrames,
      component,
      props: materializeProps(def.fields),
      values: {},
      keys: {},
    };
  }
  if (component.type === 'template') {
    const def = TEMPLATE_CATALOG[component.id];
    if (!def) throw new Error(`Missing template ${component.id}`);
    return {
      id,
      trackId,
      kind: 'motion',
      start,
      in: 0,
      length: def.defaultDurationInFrames,
      designDurationInFrames: def.defaultDurationInFrames,
      component,
      props: materializeProps(def.fields),
      values: {},
      keys: {},
    };
  }
  const comp = project.components[component.id];
  if (!comp) throw new Error(`Missing generated component ${component.id}`);
  return {
    id,
    trackId,
    kind: 'motion',
    start,
    in: 0,
    length: 90,
    designDurationInFrames: 90,
    component,
    props: materializeProps(comp.fields),
    values: {},
    keys: {},
  };
}

const SAMPLE_COLORS: BrandColors = {
  background: '#0f172a',
  surface: '#1e293b',
  text: '#f8fafc',
  accent: '#38bdf8',
  highlight: '#fbbf24',
};

describe('color and WCAG utilities', () => {
  it('normalizes 3-digit and 6-digit hex values and rejects invalid input', () => {
    expect(normalizeHex('#FFF')).toBe('#ffffff');
    expect(normalizeHex('  #AbCdEf  ')).toBe('#abcdef');
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('red')).toBeNull();
    expect(isValidHex('#101114')).toBe(true);
    expect(isValidHex('#fff')).toBe(false);
  });

  it('computes accurate symmetric WCAG contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrastRatio('bad', '#ffffff')).toBe(1);
  });

  it('maps contrast ratios to exact WCAG badge thresholds', () => {
    expect(wcagBadge(21)).toBe('AAA');
    expect(wcagBadge(7)).toBe('AAA');
    expect(wcagBadge(6.99)).toBe('AA');
    expect(wcagBadge(4.5)).toBe('AA');
    expect(wcagBadge(4.49)).toBe('AA Large');
    expect(wcagBadge(3)).toBe('AA Large');
    expect(wcagBadge(2.99)).toBe('Fail');
    expect(wcagBadge(1)).toBe('Fail');
  });

  it('ships curated 16:9 and 9:16 type scales and accessible starter palettes', () => {
    expect(TYPE_SCALE.map((t) => [t.label, t.size16x9, t.size9x16])).toEqual([
      ['Hero', 108, 88],
      ['Headline', 84, 72],
      ['Subhead', 56, 48],
      ['UI Body', 34, 30],
      ['Caption', 26, 24],
    ]);
    expect(STARTER_PALETTES).toHaveLength(4);
    for (const palette of STARTER_PALETTES) {
      for (const hex of Object.values(palette.colors)) {
        expect(isValidHex(hex)).toBe(true);
      }
      expect(contrastRatio(palette.colors.text, palette.colors.background)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(palette.colors.text, palette.colors.surface)).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('buildApplyTypeScaleCommands', () => {
  it('applies 16:9 sizes, weight enum, and letterSpacing to typeText clips', () => {
    const project = createProject({ name: 'Landscape', preset: '16:9' });
    const textClip = makeMotionClip(project, 'clip_text', { type: 'template', id: 'typeText' }, 0);
    const base = { ...project, clips: { [textClip.id]: textClip } };

    const commands = buildApplyTypeScaleCommands(base, [textClip.id, textClip.id], 'hero');
    expect(commands).toEqual([
      {
        op: 'clip.props',
        id: textClip.id,
        patch: { fontSize: 108, fontWeight: '700', letterSpacing: -2.4 },
      },
    ]);
    const next = apply(base, commands);
    expect(next.clips[textClip.id]?.kind).toBe('motion');
    expect(buildApplyTypeScaleCommands(next, [textClip.id], 'hero')).toEqual([]);
  });

  it('applies 9:16 sizes and handles numeric fontWeight and templates without fontWeight', () => {
    const project = createProject({ name: 'Portrait', preset: '9:16' });
    const checkbox = makeMotionClip(project, 'clip_check', { type: 'template', id: 'checkbox' }, 0);
    const pill = makeMotionClip(project, 'clip_pill', { type: 'template', id: 'pill' }, 120);
    const uiPanel = makeMotionClip(project, 'clip_panel', { type: 'template', id: 'uiPanel' }, 240);
    const base = {
      ...project,
      clips: {
        [checkbox.id]: checkbox,
        [pill.id]: pill,
        [uiPanel.id]: uiPanel,
      },
    };

    const commands = buildApplyTypeScaleCommands(base, [checkbox.id, pill.id, uiPanel.id], 'headline');
    expect(commands).toEqual([
      { op: 'clip.props', id: checkbox.id, patch: { fontSize: 72, fontWeight: 700 } },
      { op: 'clip.props', id: pill.id, patch: { fontSize: 72 } },
      { op: 'clip.props', id: uiPanel.id, patch: { fontSize: 72 } },
    ]);
    expect(() => apply(base, commands)).not.toThrow();
  });

  it('skips non-text clips, missing ids, and locked tracks', () => {
    const project = createProject({ name: 'Locked', preset: '16:9' });
    const titleClip = makeMotionClip(project, 'clip_title', { type: 'builtin', id: 'title' }, 0);
    const lockedTrack = project.tracks[1];
    if (!lockedTrack) throw new Error('Expected overlay track');
    const textClip = makeMotionClip(project, 'clip_text', { type: 'template', id: 'typeText' }, 100);
    const base: Project = {
      ...project,
      tracks: project.tracks.map((track) =>
        track.id === lockedTrack.id ? { ...track, locked: true } : track,
      ),
      clips: { [titleClip.id]: titleClip, [textClip.id]: textClip },
    };

    expect(hasTypographyTarget(base, [titleClip.id, textClip.id, 'clip_missing'])).toBe(false);
    expect(buildApplyTypeScaleCommands(base, [titleClip.id, textClip.id, 'clip_missing'], 'subhead')).toEqual(
      [],
    );
  });
});

describe('buildApplyBrandColorsCommands', () => {
  it('maps brand colors only to existing color fields per template and skips locked tracks', () => {
    const baseProject = createProject({ name: 'Brand', preset: '16:9' });
    const lockedProject = apply(baseProject, [
      { op: 'track.add', id: 'trk_locked', kind: 'overlay', name: 'Locked' },
      { op: 'track.update', id: 'trk_locked', locked: true },
    ]);

    const bg = makeMotionClip(lockedProject, 'clip_bg', { type: 'template', id: 'background' }, 0);
    const text = makeMotionClip(lockedProject, 'clip_text', { type: 'template', id: 'typeText' }, 100);
    const panel = makeMotionClip(lockedProject, 'clip_panel', { type: 'template', id: 'uiPanel' }, 250);
    const title = makeMotionClip(lockedProject, 'clip_title', { type: 'builtin', id: 'title' }, 400);
    const lockedClip = {
      ...makeMotionClip(lockedProject, 'clip_locked', { type: 'builtin', id: 'endCard' }, 0),
      trackId: 'trk_locked',
    };
    const withGenerated: Project = {
      ...lockedProject,
      components: {
        cmp_card: {
          id: 'cmp_card',
          name: 'Card',
          source: 'export default () => null;',
          compiled: 'export default () => null;',
          fields: {
            surface: { type: 'color', default: '#222222' },
            accent: { type: 'color', default: '#333333' },
            highlight: { type: 'text', default: 'keep me', maxLength: 60, multiline: false },
          },
        },
      },
      clips: {},
    };
    const generated = makeMotionClip(withGenerated, 'clip_gen', { type: 'generated', id: 'cmp_card' }, 520);

    const project: Project = {
      ...withGenerated,
      clips: {
        [bg.id]: bg,
        [text.id]: text,
        [panel.id]: panel,
        [title.id]: title,
        [lockedClip.id]: lockedClip,
        [generated.id]: generated,
      },
    };

    const commands = buildApplyBrandColorsCommands(project, SAMPLE_COLORS);
    const byId = new Map(commands.map((cmd) => (cmd.op === 'clip.props' ? [cmd.id, cmd.patch] : ['', {}])));

    expect(byId.has('clip_locked')).toBe(false);
    expect(byId.get('clip_bg')).toEqual({ color: '#0f172a', color2: '#1e293b' });
    expect(byId.get('clip_text')).toMatchObject({
      color: '#f8fafc',
      background: '#0f172a',
      cursorColor: '#38bdf8',
      highlightColor: '#fbbf24',
    });
    expect(byId.get('clip_text')).not.toHaveProperty('highlight');
    expect(byId.get('clip_panel')).toMatchObject({
      background: '#1e293b',
      textColor: '#f8fafc',
      accentColor: '#38bdf8',
      titleBarColor: '#0f172a',
    });
    expect(byId.get('clip_panel')).not.toHaveProperty('dangerColor');
    expect(byId.get('clip_title')).toEqual({ color: '#f8fafc', background: '#0f172a' });
    expect(byId.get('clip_gen')).toEqual({ surface: '#1e293b', accent: '#38bdf8' });

    const updated = apply(project, commands);
    expect(buildApplyBrandColorsCommands(updated, SAMPLE_COLORS)).toEqual([]);
  });

  it('returns no commands when any brand color is invalid', () => {
    const project = createProject({ name: 'Invalid', preset: '16:9' });
    const title = makeMotionClip(project, 'clip_title', { type: 'builtin', id: 'title' }, 0);
    const base = { ...project, clips: { [title.id]: title } };
    expect(buildApplyBrandColorsCommands(base, { ...SAMPLE_COLORS, accent: 'not-a-hex' })).toEqual([]);
  });
});
