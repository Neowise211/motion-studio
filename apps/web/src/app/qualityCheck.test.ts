import {
  CommandSchema,
  commit,
  createProject,
  initialState,
  PresetSchema,
  type Project,
} from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import launch from '../../../../samples/launch.json';
import reel from '../../../../samples/reel.json';
import { analyzeProjectQuality, contrastRatio, parseColor } from './qualityCheck';

function buildProject(preset: '16:9' | '9:16', commands: unknown[], name = 'Test Project'): Project {
  const base = createProject({ name, preset, id: 'prj_test' });
  const res = commit(
    initialState(base),
    {
      projectId: base.id,
      expectedRevision: base.revision,
      requestId: 'req_test',
      commands: CommandSchema.array().parse(commands),
    },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(`commit failed: ${res.error.message}`);
  return res.value.state.project;
}

describe('color and contrast helpers', () => {
  it('parses hex, rgb, rgba, and named colors', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#102030')).toEqual({ r: 16, g: 32, b: 48, a: 1 });
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('black')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('not-a-color')).toBeNull();
  });

  it('computes WCAG contrast ratios accurately', () => {
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const black = { r: 0, g: 0, b: 0, a: 1 };
    expect(contrastRatio(white, black)).toBeCloseTo(21, 1);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 2);
  });
});

describe('analyzeProjectQuality', () => {
  it('scores empty projects and both sample projects at 100 (A) quickly', () => {
    const empty = createProject({ name: 'Empty', preset: '16:9', id: 'prj_empty' });
    expect(analyzeProjectQuality(empty)).toEqual({ score: 100, grade: 'A', issues: [] });

    for (const sample of [launch, reel]) {
      const project = buildProject(
        PresetSchema.parse(sample.preset),
        CommandSchema.array().parse(sample.commands),
        sample.name,
      );
      const start = performance.now();
      const report = analyzeProjectQuality(project);
      const elapsed = performance.now() - start;
      expect(report.issues).toEqual([]);
      expect(report.score).toBe(100);
      expect(report.grade).toBe('A');
      expect(elapsed).toBeLessThan(10);
    }
  });

  it('detects tiny typography with 16:9 (56px) and 9:16 (46px) thresholds', () => {
    const landscape = buildProject('16:9', [
      { op: 'track.add', id: 'trk_txt', kind: 'overlay', name: 'Text' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_small',
          kind: 'motion',
          trackId: 'trk_txt',
          start: 10,
          length: 60,
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Hello', fontSize: 48 },
          designDurationInFrames: 60,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_tiny',
          kind: 'motion',
          trackId: 'trk_txt',
          start: 70,
          length: 60,
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Whisper', fontSize: 28 },
          designDurationInFrames: 60,
        },
      },
    ]);

    const landscapeIssues = analyzeProjectQuality(landscape).issues.filter(
      (i) => i.category === 'typography',
    );
    expect(landscapeIssues).toHaveLength(2);
    expect(landscapeIssues.find((i) => i.clipId === 'clip_small')).toMatchObject({
      severity: 'warning',
      frame: 10,
    });
    expect(landscapeIssues.find((i) => i.clipId === 'clip_tiny')).toMatchObject({
      severity: 'error',
      frame: 70,
    });

    const portraitOk = buildProject('9:16', [
      { op: 'track.add', id: 'trk_txt', kind: 'overlay', name: 'Text' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_ok',
          kind: 'motion',
          trackId: 'trk_txt',
          start: 0,
          length: 60,
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Readable', fontSize: 48 },
          designDurationInFrames: 60,
        },
      },
    ]);
    expect(analyzeProjectQuality(portraitOk).issues.filter((i) => i.category === 'typography')).toHaveLength(
      0,
    );

    const portraitBad = buildProject('9:16', [
      { op: 'track.add', id: 'trk_txt', kind: 'overlay', name: 'Text' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_bad',
          kind: 'motion',
          trackId: 'trk_txt',
          start: 0,
          length: 60,
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Too small', fontSize: 40 },
          designDurationInFrames: 60,
        },
      },
    ]);
    expect(analyzeProjectQuality(portraitBad).issues.filter((i) => i.category === 'typography')).toHaveLength(
      1,
    );
  });

  it('flags camera tracks placed below content tracks but allows captions above camera', () => {
    const misordered = buildProject('16:9', [
      { op: 'track.add', id: 'trk_cam', kind: 'overlay', name: 'Camera' },
      { op: 'track.add', id: 'trk_content', kind: 'overlay', name: 'Titles' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cam',
          kind: 'motion',
          trackId: 'trk_cam',
          start: 15,
          length: 90,
          component: { type: 'template', id: 'camera' },
          props: {},
          designDurationInFrames: 90,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_title',
          kind: 'motion',
          trackId: 'trk_content',
          start: 0,
          length: 90,
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Above camera' },
          designDurationInFrames: 90,
        },
      },
    ]);

    const camIssues = analyzeProjectQuality(misordered).issues.filter((i) => i.category === 'camera');
    expect(camIssues).toHaveLength(1);
    expect(camIssues[0]).toMatchObject({ severity: 'error', clipId: 'clip_cam', frame: 15 });

    const ordered = buildProject('16:9', [
      { op: 'track.add', id: 'trk_content', kind: 'overlay', name: 'Titles' },
      { op: 'track.add', id: 'trk_cam', kind: 'overlay', name: 'Camera' },
      { op: 'track.add', id: 'trk_cap', kind: 'caption', name: 'Captions' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_title',
          kind: 'motion',
          trackId: 'trk_content',
          start: 0,
          length: 90,
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Inside camera' },
          designDurationInFrames: 90,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cam',
          kind: 'motion',
          trackId: 'trk_cam',
          start: 0,
          length: 90,
          component: { type: 'template', id: 'camera' },
          props: {},
          designDurationInFrames: 90,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cap',
          kind: 'caption',
          trackId: 'trk_cap',
          start: 0,
          length: 90,
          text: 'Subtitle line',
        },
      },
    ]);
    expect(analyzeProjectQuality(ordered).issues.filter((i) => i.category === 'camera')).toHaveLength(0);
  });

  it('detects safe-area clipping from static values and in-range keyframes, ignoring camera pans', () => {
    const project = buildProject('16:9', [
      { op: 'track.add', id: 'trk_content', kind: 'overlay', name: 'Content' },
      { op: 'track.add', id: 'trk_cam', kind: 'overlay', name: 'Camera' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_edge',
          kind: 'motion',
          trackId: 'trk_content',
          start: 0,
          length: 60,
          values: { x: 880 }, // > 1920 * 0.44 (844.8), <= 960 -> warning
          component: { type: 'builtin', id: 'lowerThird' },
          props: { name: 'Edge', role: 'Guest' },
          designDurationInFrames: 60,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_keyed',
          kind: 'motion',
          trackId: 'trk_content',
          start: 60,
          length: 60,
          in: 10,
          keys: {
            y: [
              { at: 0, value: 900, ease: 'linear' }, // outside [10, 70] trim
              { at: 35, value: -600, ease: 'linear' }, // timeline frame 85, > 540 -> error
            ],
          },
          component: { type: 'builtin', id: 'lowerThird' },
          props: { name: 'Keyed', role: 'Out' },
          designDurationInFrames: 90,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_campan',
          kind: 'motion',
          trackId: 'trk_cam',
          start: 0,
          length: 60,
          values: { x: 1000, y: 800 },
          component: { type: 'template', id: 'camera' },
          props: {},
          designDurationInFrames: 60,
        },
      },
    ]);

    const safeIssues = analyzeProjectQuality(project).issues.filter((i) => i.category === 'safeArea');
    expect(safeIssues).toHaveLength(2);
    expect(safeIssues.find((i) => i.clipId === 'clip_edge')).toMatchObject({
      severity: 'warning',
      frame: 0,
    });
    expect(safeIssues.find((i) => i.clipId === 'clip_keyed')).toMatchObject({
      severity: 'error',
      frame: 85,
    });
  });

  it('detects low WCAG contrast on opaque titles and transparent text over background clips', () => {
    const project = buildProject('16:9', [
      { op: 'track.add', id: 'trk_bg', kind: 'video', name: 'Background' },
      { op: 'track.add', id: 'trk_fg', kind: 'overlay', name: 'Foreground' },
      { op: 'track.add', id: 'trk_cap', kind: 'caption', name: 'Captions' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_bg',
          kind: 'motion',
          trackId: 'trk_bg',
          start: 0,
          length: 90,
          component: { type: 'template', id: 'background' },
          props: { mode: 'solid', color: '#e8e8e8' },
          designDurationInFrames: 90,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_ownlow',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 0,
          length: 45,
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Dim', color: '#333333', background: '#111111' },
          designDurationInFrames: 45,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_overbg',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 45,
          length: 45,
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Washout', color: '#cfcfcf', fontSize: 72 },
          designDurationInFrames: 45,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_caplight',
          kind: 'caption',
          trackId: 'trk_cap',
          start: 50,
          length: 35,
          text: 'White on light',
        },
      },
    ]);

    const contrastIssues = analyzeProjectQuality(project).issues.filter((i) => i.category === 'contrast');
    expect(contrastIssues).toHaveLength(3);
    expect(contrastIssues.find((i) => i.clipId === 'clip_ownlow')?.severity).toBe('error');
    expect(contrastIssues.find((i) => i.clipId === 'clip_overbg')).toMatchObject({
      severity: 'error',
      frame: 45,
    });
    expect(contrastIssues.find((i) => i.clipId === 'clip_caplight')).toMatchObject({
      severity: 'error',
      frame: 50,
    });
  });

  it('flags 1-3 frame dark gaps on video/background tracks and ignores 4+ frame or overlay gaps', () => {
    const project = buildProject('16:9', [
      { op: 'track.add', id: 'trk_bg', kind: 'video', name: 'Main Video' },
      { op: 'track.add', id: 'trk_ov', kind: 'overlay', name: 'Lower Thirds' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_v1',
          kind: 'motion',
          trackId: 'trk_bg',
          start: 0,
          length: 30,
          component: { type: 'template', id: 'background' },
          props: { mode: 'solid', color: '#101014' },
          designDurationInFrames: 30,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_v2',
          kind: 'motion',
          trackId: 'trk_bg',
          start: 32, // 2-frame gap (30..31)
          length: 30,
          component: { type: 'template', id: 'background' },
          props: { mode: 'solid', color: '#101014' },
          designDurationInFrames: 30,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_v3',
          kind: 'motion',
          trackId: 'trk_bg',
          start: 66, // 4-frame gap (intentional)
          length: 30,
          component: { type: 'template', id: 'background' },
          props: { mode: 'solid', color: '#101014' },
          designDurationInFrames: 30,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_o1',
          kind: 'motion',
          trackId: 'trk_ov',
          start: 0,
          length: 30,
          component: { type: 'builtin', id: 'lowerThird' },
          props: { name: 'One', role: 'A' },
          designDurationInFrames: 30,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_o2',
          kind: 'motion',
          trackId: 'trk_ov',
          start: 31, // 1-frame gap on non-bg overlay should be ignored
          length: 30,
          component: { type: 'builtin', id: 'lowerThird' },
          props: { name: 'Two', role: 'B' },
          designDurationInFrames: 30,
        },
      },
    ]);

    const gapIssues = analyzeProjectQuality(project).issues.filter((i) => i.category === 'gap');
    expect(gapIssues).toHaveLength(1);
    expect(gapIssues[0]).toMatchObject({
      severity: 'warning',
      clipId: 'clip_v2',
      frame: 30,
    });
  });

  it('flags static stretches longer than 4 seconds unless broken by keyframes or transitions', () => {
    const staticProject = buildProject('16:9', [
      { op: 'track.add', id: 'trk_v', kind: 'video', name: 'Main' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_long',
          kind: 'motion',
          trackId: 'trk_v',
          start: 0,
          length: 180, // 6s at 30fps
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Hold' },
          designDurationInFrames: 180,
        },
      },
    ]);
    const staticIssues = analyzeProjectQuality(staticProject).issues.filter((i) => i.category === 'pacing');
    expect(staticIssues).toHaveLength(1);
    expect(staticIssues[0]).toMatchObject({
      severity: 'info',
      clipId: 'clip_long',
      frame: 0,
    });

    const dynamicProject = buildProject('16:9', [
      { op: 'track.add', id: 'trk_v', kind: 'video', name: 'Main' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_dyn',
          kind: 'motion',
          trackId: 'trk_v',
          start: 0,
          length: 180,
          keys: {
            scale: [
              { at: 0, value: 1, ease: 'easeOut' },
              { at: 90, value: 1.08, ease: 'easeOut' },
            ],
          },
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Zoom' },
          designDurationInFrames: 180,
        },
      },
    ]);
    expect(analyzeProjectQuality(dynamicProject).issues.filter((i) => i.category === 'pacing')).toHaveLength(
      0,
    );
  });

  it('sorts issues by severity then frame and clamps score to 0..100', () => {
    const project = buildProject('16:9', [
      { op: 'track.add', id: 'trk_cam', kind: 'overlay', name: 'Camera' },
      { op: 'track.add', id: 'trk_fg', kind: 'overlay', name: 'Titles' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cam',
          kind: 'motion',
          trackId: 'trk_cam',
          start: 0,
          length: 150,
          component: { type: 'template', id: 'camera' },
          props: {},
          designDurationInFrames: 150,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_badtitle',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 0,
          length: 150,
          values: { x: 1000 },
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Chaos', color: '#222222', background: '#111111' },
          designDurationInFrames: 150,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_badtxt',
          kind: 'motion',
          trackId: 'trk_fg',
          start: 150,
          length: 60,
          values: { x: 1000 },
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Tiny', fontSize: 20 },
          designDurationInFrames: 60,
        },
      },
    ]);

    const report = analyzeProjectQuality(project);
    expect(report.score).toBeLessThan(50);
    expect(report.grade).toBe('F');
    const severities = report.issues.map((i) => i.severity);
    const rank = { error: 0, warning: 1, info: 2 };
    for (let i = 1; i < severities.length; i++) {
      const current = severities[i];
      const prev = severities[i - 1];
      if (!current || !prev) throw new Error('expected severity');
      expect(rank[current]).toBeGreaterThanOrEqual(rank[prev]);
    }
  });
});
