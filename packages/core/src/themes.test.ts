import { describe, expect, it } from 'vitest';
import { BUILTIN_CATALOG } from './catalog';
import { CommandSchema } from './commands';
import { materializeProps } from './fields';
import type { MotionClip, Project } from './model';
import { TEMPLATE_CATALOG } from './templates';
import { BRAND_THEME_IDS, BRAND_THEMES, buildApplyThemeCommands } from './themes';
import { createProject, simulate } from './writer';

function withMotionClips(base: Project, clips: MotionClip[]): Project {
  return {
    ...base,
    clips: {
      ...base.clips,
      ...Object.fromEntries(clips.map((clip) => [clip.id, clip])),
    },
  };
}

describe('brand themes', () => {
  it('defines all six curated themes with valid 6-digit hex colors', () => {
    expect(Object.keys(BRAND_THEMES).sort()).toEqual([...BRAND_THEME_IDS].sort());
    for (const id of BRAND_THEME_IDS) {
      const theme = BRAND_THEMES[id];
      expect(theme.id).toBe(id);
      for (const value of [
        theme.background,
        theme.panel,
        theme.border,
        theme.text,
        theme.muted,
        theme.accent,
        theme.highlight,
        theme.onAccent,
      ]) {
        expect(value).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('produces valid clip.props commands for built-ins and skips locked tracks and non-color fields', () => {
    const base = createProject({ name: 'Theme test', preset: '16:9' });
    const overlay = base.tracks.find((track) => track.kind === 'overlay');
    const video = base.tracks.find((track) => track.kind === 'video');
    if (!overlay || !video) throw new Error('Missing tracks');

    const title: MotionClip = {
      id: 'clip_title',
      trackId: overlay.id,
      kind: 'motion',
      start: 0,
      in: 0,
      length: 90,
      designDurationInFrames: 90,
      component: { type: 'builtin', id: 'title' },
      props: materializeProps(BUILTIN_CATALOG.title.fields),
      values: {},
      keys: {},
    };
    const counter: MotionClip = {
      id: 'clip_counter',
      trackId: overlay.id,
      kind: 'motion',
      start: 90,
      in: 0,
      length: 75,
      designDurationInFrames: 75,
      component: { type: 'builtin', id: 'counter' },
      props: materializeProps(BUILTIN_CATALOG.counter.fields),
      values: {},
      keys: {},
    };
    const lockedBg: MotionClip = {
      id: 'clip_lockedBg',
      trackId: video.id,
      kind: 'motion',
      start: 0,
      in: 0,
      length: 90,
      designDurationInFrames: 90,
      component: { type: 'template', id: 'background' },
      props: materializeProps(TEMPLATE_CATALOG.background?.fields ?? {}),
      values: {},
      keys: {},
    };

    const project = withMotionClips(
      {
        ...base,
        tracks: base.tracks.map((track) => (track.id === video.id ? { ...track, locked: true } : track)),
      },
      [title, counter, lockedBg],
    );

    const commands = buildApplyThemeCommands(project, 'editorialCream');
    expect(commands).toHaveLength(2);
    for (const command of commands) expect(CommandSchema.safeParse(command).success).toBe(true);

    const result = simulate(project, commands);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.ok).toBe(true);

    const updatedTitle = result.value.project.clips.clip_title;
    expect(updatedTitle?.kind).toBe('motion');
    if (updatedTitle?.kind === 'motion') {
      expect(updatedTitle.props.color).toBe('#2a1230');
      expect(updatedTitle.props.background).toBe('#fff9f2');
    }

    const updatedCounter = result.value.project.clips.clip_counter;
    expect(updatedCounter?.kind).toBe('motion');
    if (updatedCounter?.kind === 'motion') {
      expect(updatedCounter.props.from).toBe(0);
      expect(updatedCounter.props.to).toBe(1000);
      expect(updatedCounter.props.color).toBe('#2a1230');
      expect(updatedCounter.props.background).toBe('#fff9f2');
    }

    const untouchedBg = result.value.project.clips.clip_lockedBg;
    expect(untouchedBg?.kind).toBe('motion');
    if (untouchedBg?.kind === 'motion') {
      expect(untouchedBg.props.color).toBe('#101014');
    }

    // Re-applying the same theme is a no-op.
    expect(buildApplyThemeCommands(result.value.project, 'editorialCream')).toEqual([]);
  });

  it('applies every theme cleanly across every built-in and template manifest', () => {
    const base = createProject({ name: 'All templates', preset: '16:9' });
    const overlay = base.tracks.find((track) => track.kind === 'overlay');
    if (!overlay) throw new Error('Missing overlay track');

    const clips: MotionClip[] = [];
    let start = 0;
    for (const manifest of Object.values(BUILTIN_CATALOG)) {
      clips.push({
        id: `clip_b${manifest.id}`,
        trackId: overlay.id,
        kind: 'motion',
        start,
        in: 0,
        length: 30,
        designDurationInFrames: 30,
        component: { type: 'builtin', id: manifest.id },
        props: materializeProps(manifest.fields),
        values: {},
        keys: {},
      });
      start += 30;
    }
    for (const manifest of Object.values(TEMPLATE_CATALOG)) {
      clips.push({
        id: `clip_t${manifest.id}`,
        trackId: overlay.id,
        kind: 'motion',
        start,
        in: 0,
        length: 30,
        designDurationInFrames: 30,
        component: { type: 'template', id: manifest.id },
        props: materializeProps(manifest.fields),
        values: {},
        keys: {},
      });
      start += 30;
    }

    const project = withMotionClips(base, clips);
    for (const themeId of BRAND_THEME_IDS) {
      const commands = buildApplyThemeCommands(project, themeId);
      expect(commands.length).toBeGreaterThan(0);
      for (const command of commands) {
        const parsed = CommandSchema.safeParse(command);
        if (!parsed.success) throw new Error(`${JSON.stringify(command)}: ${parsed.error.message}`);
        expect(parsed.success).toBe(true);
      }
      const result = simulate(project, commands);
      if (!result.ok) throw new Error(result.error.message);
      expect(result.ok).toBe(true);
    }
  });

  it('updates generated component color fields including color-typed from/to without touching text/number fields', () => {
    const base = createProject({ name: 'Generated', preset: '16:9' });
    const overlay = base.tracks.find((track) => track.kind === 'overlay');
    if (!overlay) throw new Error('Missing overlay track');

    const fields = {
      bgColor: { type: 'color' as const, default: '#000000' },
      panelColor: { type: 'color' as const, default: '#111111' },
      accentColor: { type: 'color' as const, default: '#222222' },
      from: { type: 'color' as const, default: '#333333' },
      to: { type: 'color' as const, default: '#444444' },
      heading: { type: 'text' as const, default: 'Hello', maxLength: 64, multiline: false },
    };

    const project: Project = {
      ...base,
      components: {
        cmp_card: { id: 'cmp_card', name: 'Card', source: '', compiled: '', fields },
      },
      clips: {
        clip_gen: {
          id: 'clip_gen',
          trackId: overlay.id,
          kind: 'motion',
          start: 0,
          in: 0,
          length: 60,
          designDurationInFrames: 60,
          component: { type: 'generated', id: 'cmp_card' },
          props: materializeProps(fields),
          values: {},
          keys: {},
        },
      },
    };

    const commands = buildApplyThemeCommands(project, 'midnightNeon');
    expect(commands).toEqual([
      {
        op: 'clip.props',
        id: 'clip_gen',
        patch: {
          bgColor: '#0b0d17',
          panelColor: '#15192b',
          accentColor: '#38bdf8',
          from: '#38bdf8',
          to: '#a855f7',
        },
      },
    ]);
    const result = simulate(project, commands);
    expect(result.ok).toBe(true);
  });

  it('ignores non-motion clips and unknown theme ids', () => {
    const base = createProject({ name: 'Caption', preset: '16:9' });
    const captionTrack = base.tracks.find((track) => track.kind === 'caption');
    if (!captionTrack) throw new Error('Missing caption track');

    const project: Project = {
      ...base,
      clips: {
        clip_cap: {
          id: 'clip_cap',
          trackId: captionTrack.id,
          kind: 'caption',
          start: 0,
          in: 0,
          length: 30,
          text: 'Hi',
          values: {},
          keys: {},
        },
      },
    };

    expect(buildApplyThemeCommands(project, 'warmCinema')).toEqual([]);
    expect(buildApplyThemeCommands(project, 'unknown' as never)).toEqual([]);
  });
});
