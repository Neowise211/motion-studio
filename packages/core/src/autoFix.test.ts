import { describe, expect, it } from 'vitest';
import { buildAutoFixCommands, contrastRatio, relativeLuminance } from './autoFix';
import { type Command, CommandSchema } from './commands';
import type { ProjectState } from './history';
import { createProject, initialState, newId } from './index';
import type { Clip, MotionClip, Preset } from './model';
import { commit, undo } from './writer';

function applyCommands(state: ProjectState, commands: readonly Command[], label = 'apply') {
  const result = commit(
    state,
    {
      projectId: state.project.id,
      expectedRevision: state.project.revision,
      requestId: newId('req'),
      commands: [...commands],
      label,
    },
    { kind: 'user' },
  );
  if (!result.ok) throw new Error(`commit failed: ${result.error.code}: ${result.error.message}`);
  return result.value.state;
}

function makeProject(preset: Preset = '16:9'): ProjectState {
  return initialState(createProject({ name: 'AutoFix Test', preset, id: newId('prj') }));
}

function motionClip(
  id: string,
  trackId: string,
  start: number,
  length: number,
  component: MotionClip['component'],
  props: MotionClip['props'] = {},
  extra: Partial<Pick<MotionClip, 'in' | 'values' | 'designDurationInFrames'>> = {},
): MotionClip {
  return {
    id,
    trackId,
    kind: 'motion',
    start,
    length,
    in: extra.in ?? 0,
    values: extra.values ?? {},
    keys: {},
    component,
    props,
    designDurationInFrames: extra.designDurationInFrames ?? length,
  };
}

function trackOf(state: ProjectState, kind: 'video' | 'overlay' | 'audio' | 'caption') {
  const track = state.project.tracks.find((t) => t.kind === kind);
  if (!track) throw new Error(`Missing ${kind} track`);
  return track;
}

function expectValidCommands(commands: readonly Command[]) {
  for (const command of commands) {
    expect(CommandSchema.safeParse(command).success).toBe(true);
  }
}

describe('contrast helpers', () => {
  it('computes WCAG relative luminance and contrast ratios accurately', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 2);
    expect(contrastRatio('#111111', '#111111')).toBeCloseTo(1, 5);
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 2);
    expect(contrastRatio('invalid', '#ffffff')).toBeUndefined();
  });
});

describe('buildAutoFixCommands', () => {
  it('returns an empty plan for a clean project', () => {
    const s = makeProject('16:9');
    const plan = buildAutoFixCommands(s.project);
    expect(plan.commands).toEqual([]);
    expect(plan.fixes).toEqual([]);
    expect(plan.summary).toContain('No quality issues');
  });

  it('moves a camera track below visual tracks to the very top', () => {
    let s = makeProject('16:9');
    const topOverlayId = newId('trk');
    s = applyCommands(s, [{ op: 'track.add', id: topOverlayId, kind: 'overlay', name: 'Text', index: 2 }]);
    const camTrackId = trackOf(s, 'overlay').id;
    s = applyCommands(s, [
      {
        op: 'clip.add',
        clip: motionClip(newId('clip'), camTrackId, 0, 90, { type: 'template', id: 'camera' }),
      },
    ]);

    const plan = buildAutoFixCommands(s.project, {
      fixTinyText: false,
      fixSafeArea: false,
      fixMicroGaps: false,
      fixContrast: false,
    });
    expectValidCommands(plan.commands);
    expect(plan.commands).toEqual([{ op: 'track.move', id: camTrackId, index: s.project.tracks.length - 1 }]);
    expect(plan.fixes).toHaveLength(1);
    expect(plan.fixes[0]?.category).toBe('camera-order');

    const fixed = applyCommands(s, plan.commands);
    expect(fixed.project.tracks.at(-1)?.id).toBe(camTrackId);
    expect(buildAutoFixCommands(fixed.project).commands).toEqual([]);
  });

  it('does not move a camera track that is already above all other visual tracks', () => {
    let s = makeProject('16:9');
    const camTrackId = trackOf(s, 'overlay').id;
    s = applyCommands(s, [
      {
        op: 'clip.add',
        clip: motionClip(newId('clip'), camTrackId, 0, 90, { type: 'template', id: 'camera' }),
      },
    ]);
    expect(buildAutoFixCommands(s.project).commands).toEqual([]);
  });

  it('bumps tiny text fontSize on 16:9 and 9:16 presets', () => {
    let wide = makeProject('16:9');
    const wideClipId = newId('clip');
    wide = applyCommands(wide, [
      {
        op: 'clip.add',
        clip: motionClip(
          wideClipId,
          trackOf(wide, 'overlay').id,
          0,
          90,
          { type: 'template', id: 'typeText' },
          { text: 'Hello', fontSize: 32 },
        ),
      },
    ]);

    const widePlan = buildAutoFixCommands(wide.project);
    expectValidCommands(widePlan.commands);
    expect(widePlan.commands).toEqual([{ op: 'clip.props', id: wideClipId, patch: { fontSize: 72 } }]);
    expect(widePlan.fixes[0]?.category).toBe('tiny-text');
    const wideFixed = applyCommands(wide, widePlan.commands);
    expect((wideFixed.project.clips[wideClipId] as MotionClip).props.fontSize).toBe(72);
    expect(buildAutoFixCommands(wideFixed.project).commands).toEqual([]);

    let tall = makeProject('9:16');
    const tallClipId = newId('clip');
    tall = applyCommands(tall, [
      {
        op: 'clip.add',
        clip: motionClip(
          tallClipId,
          trackOf(tall, 'overlay').id,
          0,
          90,
          { type: 'template', id: 'typeText' },
          { text: 'Vertical', fontSize: 30 },
        ),
      },
    ]);

    const tallPlan = buildAutoFixCommands(tall.project);
    expectValidCommands(tallPlan.commands);
    expect(tallPlan.commands).toEqual([{ op: 'clip.props', id: tallClipId, patch: { fontSize: 58 } }]);
    const tallFixed = applyCommands(tall, tallPlan.commands);
    expect((tallFixed.project.clips[tallClipId] as MotionClip).props.fontSize).toBe(58);
    expect(buildAutoFixCommands(tallFixed.project).commands).toEqual([]);
  });

  it('clamps non-background, non-camera visual clips into ±44% safe area', () => {
    let s = makeProject('16:9');
    const overlayId = trackOf(s, 'overlay').id;
    const videoId = trackOf(s, 'video').id;
    const textId = newId('clip');
    const bgId = newId('clip');
    const camId = newId('clip');
    const camTrackId = newId('trk');

    s = applyCommands(s, [
      { op: 'track.add', id: camTrackId, kind: 'overlay', name: 'Camera' },
      {
        op: 'clip.add',
        clip: motionClip(
          bgId,
          videoId,
          0,
          90,
          { type: 'template', id: 'background' },
          {},
          { values: { x: 950, y: -600 } },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          textId,
          overlayId,
          0,
          90,
          { type: 'template', id: 'typeText' },
          { fontSize: 80 },
          { values: { x: 920, y: -520 } },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          camId,
          camTrackId,
          0,
          90,
          { type: 'template', id: 'camera' },
          {},
          { values: { x: -1100, y: 700 } },
        ),
      },
    ]);

    const plan = buildAutoFixCommands(s.project);
    expectValidCommands(plan.commands);
    expect(plan.commands).toEqual([
      { op: 'clip.value', id: textId, channel: 'x', value: 845 },
      { op: 'clip.value', id: textId, channel: 'y', value: -475 },
    ]);
    expect(plan.fixes.every((f) => f.category === 'safe-area')).toBe(true);
    const fixed = applyCommands(s, plan.commands);
    expect(buildAutoFixCommands(fixed.project).commands).toEqual([]);
  });

  it('closes 1–3 frame micro-gaps on video/background tracks with retime + trim when needed', () => {
    let s = makeProject('16:9');
    const videoId = trackOf(s, 'video').id;
    const c1 = newId('clip');
    const c2 = newId('clip');
    const c3 = newId('clip');
    const c4 = newId('clip');

    s = applyCommands(s, [
      {
        op: 'clip.add',
        clip: motionClip(
          c1,
          videoId,
          0,
          58,
          { type: 'template', id: 'background' },
          {},
          { designDurationInFrames: 58 },
        ),
      },
      // 2-frame gap (58 -> 60) should be fixed with retime + trim
      {
        op: 'clip.add',
        clip: motionClip(
          c2,
          videoId,
          60,
          60,
          { type: 'template', id: 'background' },
          {},
          { designDurationInFrames: 65 },
        ),
      },
      // 1-frame gap (120 -> 121) should be fixed with trim only (designDurationInFrames already covers 61)
      {
        op: 'clip.add',
        clip: motionClip(c3, videoId, 121, 50, { type: 'template', id: 'background' }),
      },
      // 5-frame gap (171 -> 176) should NOT be touched
      {
        op: 'clip.add',
        clip: motionClip(c4, videoId, 176, 40, { type: 'template', id: 'background' }),
      },
    ]);

    const plan = buildAutoFixCommands(s.project);
    expectValidCommands(plan.commands);
    expect(plan.commands).toEqual([
      { op: 'clip.retime', id: c1, designDurationInFrames: 60 },
      { op: 'clip.trim', id: c1, start: 0, length: 60 },
      { op: 'clip.trim', id: c2, start: 60, length: 61 },
    ]);
    expect(plan.fixes).toHaveLength(2);
    expect(plan.fixes.every((f) => f.category === 'micro-gap')).toBe(true);

    const fixed = applyCommands(s, plan.commands);
    expect(fixed.project.clips[c1]?.length).toBe(60);
    expect(fixed.project.clips[c2]?.length).toBe(61);
    expect(fixed.project.clips[c3]?.length).toBe(50);
    expect(buildAutoFixCommands(fixed.project).commands).toEqual([]);
  });

  it('skips micro-gap extension when a video asset lacks extra source frames', () => {
    let s = makeProject('16:9');
    const videoId = trackOf(s, 'video').id;
    const assetId = newId('ast');
    const c1 = newId('clip');
    const c2 = newId('clip');
    const assetClip: Clip = {
      id: c1,
      trackId: videoId,
      kind: 'video',
      assetId,
      start: 0,
      length: 58,
      in: 0,
      values: {},
      keys: {},
    };
    const nextClip: Clip = {
      id: c2,
      trackId: videoId,
      kind: 'video',
      assetId,
      start: 60,
      length: 30,
      in: 0,
      values: {},
      keys: {},
    };
    s = {
      ...s,
      project: {
        ...s.project,
        assets: {
          [assetId]: {
            id: assetId,
            name: 'short.mp4',
            sha256: 'a'.repeat(64),
            mime: 'video/mp4',
            kind: 'video',
            length: 58,
          },
        },
        clips: { [c1]: assetClip, [c2]: nextClip },
      },
    };
    expect(buildAutoFixCommands(s.project).commands).toEqual([]);
  });

  it('flips low-contrast text to #ffffff on dark backgrounds and #1d1c1d on light backgrounds', () => {
    let s = makeProject('16:9');
    const bgTrackId = trackOf(s, 'video').id;
    const textTrackId = trackOf(s, 'overlay').id;
    const darkBgId = newId('clip');
    const lightBgId = newId('clip');
    const darkTextOnDarkId = newId('clip');
    const lightTextOnLightId = newId('clip');

    s = applyCommands(s, [
      {
        op: 'clip.add',
        clip: motionClip(
          darkBgId,
          bgTrackId,
          0,
          90,
          { type: 'template', id: 'background' },
          { color: '#101014' },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          lightBgId,
          bgTrackId,
          90,
          90,
          { type: 'template', id: 'background' },
          { color: '#f4f4f6' },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          darkTextOnDarkId,
          textTrackId,
          0,
          90,
          { type: 'builtin', id: 'title' },
          { text: 'Dark on dark', color: '#222228' },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          lightTextOnLightId,
          textTrackId,
          90,
          90,
          { type: 'template', id: 'typeText' },
          { text: 'Light on light', color: '#e8e8ec', fontSize: 80 },
        ),
      },
    ]);

    const plan = buildAutoFixCommands(s.project);
    expectValidCommands(plan.commands);
    expect(plan.commands).toEqual([
      { op: 'clip.props', id: darkTextOnDarkId, patch: { color: '#ffffff' } },
      { op: 'clip.props', id: lightTextOnLightId, patch: { color: '#1d1c1d' } },
    ]);
    expect(plan.fixes.every((f) => f.category === 'contrast')).toBe(true);

    const fixed = applyCommands(s, plan.commands);
    expect((fixed.project.clips[darkTextOnDarkId] as MotionClip).props.color).toBe('#ffffff');
    expect((fixed.project.clips[lightTextOnLightId] as MotionClip).props.color).toBe('#1d1c1d');
    expect(buildAutoFixCommands(fixed.project).commands).toEqual([]);
  });

  it('repairs all 5 categories in one batch, commits cleanly, and full undo restores original state', () => {
    let s = makeProject('16:9');
    const bgTrackId = trackOf(s, 'video').id;
    const camTrackId = trackOf(s, 'overlay').id;
    const textTrackId = newId('trk');

    const bg1 = newId('clip');
    const bg2 = newId('clip');
    const cam = newId('clip');
    const headline = newId('clip');

    s = applyCommands(s, [
      { op: 'track.add', id: textTrackId, kind: 'overlay', name: 'Headlines', index: 2 },
      {
        op: 'clip.add',
        clip: motionClip(bg1, bgTrackId, 0, 58, { type: 'template', id: 'background' }, { color: '#0f1016' }),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          bg2,
          bgTrackId,
          60,
          60,
          { type: 'template', id: 'background' },
          { color: '#0f1016' },
        ),
      },
      {
        op: 'clip.add',
        clip: motionClip(cam, camTrackId, 0, 120, { type: 'template', id: 'camera' }),
      },
      {
        op: 'clip.add',
        clip: motionClip(
          headline,
          textTrackId,
          10,
          90,
          { type: 'template', id: 'typeText' },
          { text: 'Tiny dark offscreen', fontSize: 24, color: '#1b1b22' },
          { values: { x: 960, y: 540 } },
        ),
      },
    ]);

    const beforeSnapshot = structuredClone(s.project);
    const plan = buildAutoFixCommands(s.project);
    expectValidCommands(plan.commands);

    const categories = new Set(plan.fixes.map((f) => f.category));
    expect(categories).toEqual(new Set(['camera-order', 'tiny-text', 'safe-area', 'micro-gap', 'contrast']));
    expect(plan.summary).toContain('Planned');

    const applied = applyCommands(s, plan.commands, 'Auto-fix quality');
    expect(applied.project.tracks.at(-1)?.id).toBe(camTrackId);
    expect(applied.project.clips[bg1]?.length).toBe(60);
    const fixedHeadline = applied.project.clips[headline] as MotionClip;
    expect(fixedHeadline.props.fontSize).toBe(72);
    expect(fixedHeadline.props.color).toBe('#ffffff');
    expect(fixedHeadline.values.x).toBe(845);
    expect(fixedHeadline.values.y).toBe(475);

    // Idempotent after applying.
    expect(buildAutoFixCommands(applied.project).commands).toEqual([]);

    // One undo restores every single change identically.
    const reverted = undo(applied, {
      projectId: applied.project.id,
      expectedRevision: applied.project.revision,
      requestId: newId('req'),
    });
    if (!reverted.ok) throw new Error(reverted.error.message);
    const { revision: _afterRev, ...revertedBody } = reverted.value.state.project;
    const { revision: _beforeRev, ...beforeBody } = beforeSnapshot;
    expect(revertedBody).toEqual(beforeBody);
  });
});
