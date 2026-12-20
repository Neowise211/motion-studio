import { describe, expect, it } from 'vitest';
import {
  buildBatchChannelValueCommands,
  buildSpatialAlignCommands,
  buildSpatialDistributeCommands,
  buildStaggerStartsCommands,
} from './batchAlign';
import { BUILTIN_CATALOG } from './catalog';
import { type Command, CommandSchema } from './commands';
import { materializeProps } from './fields';
import type { MediaClip, MotionClip, Project } from './model';
import { commit, createProject, initialState, undo } from './writer';

function makeMotionClip(
  id: string,
  trackId: string,
  start: number,
  length = 60,
  values: MotionClip['values'] = {},
): MotionClip {
  return {
    id,
    trackId,
    kind: 'motion',
    start,
    in: 0,
    length,
    designDurationInFrames: 180,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values,
    keys: {},
  };
}

function makeAudioClip(id: string, trackId: string, start: number, assetId: string, length = 60): MediaClip {
  return {
    id,
    trackId,
    kind: 'audio',
    assetId,
    start,
    in: 0,
    length,
    values: {},
    keys: {},
  };
}

function makeFixture() {
  const base = createProject({ name: 'Batch Test', preset: '16:9', id: 'prj_batch' });
  const videoTrack = base.tracks[0];
  const overlayTrack = base.tracks[1];
  const audioTrack = base.tracks[2];
  const extraOverlay = {
    id: 'trk_overlay2',
    kind: 'overlay' as const,
    name: 'Overlay 2',
    locked: false,
    muted: false,
    hidden: false,
  };
  const extraOverlay3 = {
    id: 'trk_overlay3',
    kind: 'overlay' as const,
    name: 'Overlay 3',
    locked: false,
    muted: false,
    hidden: false,
  };
  if (!videoTrack || !overlayTrack || !audioTrack) throw new Error('Expected default tracks');

  const audioAsset = {
    id: 'ast_audio',
    name: 'bed.wav',
    sha256: 'a'.repeat(64),
    mime: 'audio/wav',
    kind: 'audio' as const,
    length: 300,
  };

  const clips: Project['clips'] = {
    clip_a: makeMotionClip('clip_a', videoTrack.id, 0, 60, { x: -200, y: -100, opacity: 1, scale: 1 }),
    clip_b: makeMotionClip('clip_b', overlayTrack.id, 0, 60, { x: 40, y: 10, opacity: 0.8, scale: 1.5 }),
    clip_c: makeMotionClip('clip_c', extraOverlay.id, 0, 60, { x: 200, y: 200, opacity: 0.6, scale: 0.5 }),
    clip_d: makeMotionClip('clip_d', extraOverlay3.id, 0, 60, { x: 300, y: 50 }),
    clip_aud: makeAudioClip('clip_aud', audioTrack.id, 0, audioAsset.id, 60),
  };

  const project: Project = {
    ...base,
    assets: { [audioAsset.id]: audioAsset },
    tracks: [videoTrack, overlayTrack, extraOverlay, extraOverlay3, audioTrack],
    clips,
  };
  return { project, videoTrack, overlayTrack, extraOverlay, extraOverlay3, audioTrack };
}

function assertValidAndUndoable(project: Project, commands: Command[], label: string) {
  expect(commands.length).toBeGreaterThan(0);
  for (const cmd of commands) {
    expect(CommandSchema.safeParse(cmd).success).toBe(true);
  }
  const state0 = initialState(project);
  const applied = commit(
    state0,
    { projectId: project.id, expectedRevision: project.revision, requestId: 'req_apply', commands, label },
    { kind: 'user' },
  );
  expect(applied.ok).toBe(true);
  if (!applied.ok) throw new Error(applied.error.message);

  const undone = undo(applied.value.state, {
    projectId: project.id,
    expectedRevision: applied.value.state.project.revision,
    requestId: 'req_undo',
  });
  expect(undone.ok).toBe(true);
  if (!undone.ok) throw new Error(undone.error.message);
  expect(undone.value.state.project.clips).toEqual(project.clips);
  return applied.value.state.project;
}

describe('buildSpatialAlignCommands', () => {
  it('aligns clips left, centerX, right, top, centerY, and bottom with undo support', () => {
    const { project } = makeFixture();
    const ids = ['clip_a', 'clip_b', 'clip_c', 'clip_aud'];

    const leftCmds = buildSpatialAlignCommands(project, ids, 'left');
    const leftProj = assertValidAndUndoable(project, leftCmds, 'Align left');
    expect(leftProj.clips.clip_a?.values.x).toBe(-200);
    expect(leftProj.clips.clip_b?.values.x).toBe(-200);
    expect(leftProj.clips.clip_c?.values.x).toBe(-200);
    expect(leftProj.clips.clip_aud?.values.x).toBeUndefined();

    const centerXCmds = buildSpatialAlignCommands(project, ids, 'centerX');
    const centerXProj = assertValidAndUndoable(project, centerXCmds, 'Align centerX');
    expect(centerXProj.clips.clip_a?.values.x).toBe(0);
    expect(centerXProj.clips.clip_b?.values.x).toBe(0);
    expect(centerXProj.clips.clip_c?.values.x).toBe(0);

    const rightCmds = buildSpatialAlignCommands(project, ids, 'right');
    const rightProj = assertValidAndUndoable(project, rightCmds, 'Align right');
    expect(rightProj.clips.clip_a?.values.x).toBe(200);
    expect(rightProj.clips.clip_b?.values.x).toBe(200);
    expect(rightProj.clips.clip_c?.values.x).toBe(200);

    const topCmds = buildSpatialAlignCommands(project, ids, 'top');
    const topProj = assertValidAndUndoable(project, topCmds, 'Align top');
    expect(topProj.clips.clip_b?.values.y).toBe(-100);
    expect(topProj.clips.clip_c?.values.y).toBe(-100);

    const centerYCmds = buildSpatialAlignCommands(project, ids, 'centerY');
    const centerYProj = assertValidAndUndoable(project, centerYCmds, 'Align centerY');
    expect(centerYProj.clips.clip_a?.values.y).toBe(50);
    expect(centerYProj.clips.clip_b?.values.y).toBe(50);
    expect(centerYProj.clips.clip_c?.values.y).toBe(50);

    const bottomCmds = buildSpatialAlignCommands(project, ids, 'bottom');
    const bottomProj = assertValidAndUndoable(project, bottomCmds, 'Align bottom');
    expect(bottomProj.clips.clip_a?.values.y).toBe(200);
    expect(bottomProj.clips.clip_b?.values.y).toBe(200);
  });

  it('resets origin to (0, 0) and skips locked tracks and audio clips', () => {
    const { project, overlayTrack } = makeFixture();
    const lockedProject: Project = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === overlayTrack.id ? { ...t, locked: true } : t)),
    };
    const cmds = buildSpatialAlignCommands(
      lockedProject,
      ['clip_a', 'clip_b', 'clip_c', 'clip_aud'],
      'resetCenter',
    );
    const next = assertValidAndUndoable(lockedProject, cmds, 'Reset origin');
    expect(next.clips.clip_a?.values.x).toBe(0);
    expect(next.clips.clip_a?.values.y).toBe(0);
    expect(next.clips.clip_c?.values.x).toBe(0);
    expect(next.clips.clip_c?.values.y).toBe(0);
    // Locked track clip_b is untouched.
    expect(next.clips.clip_b?.values.x).toBe(40);
    expect(next.clips.clip_b?.values.y).toBe(10);
    // Audio clip is untouched.
    expect(next.clips.clip_aud?.values.x).toBeUndefined();
  });

  it('returns empty commands when fewer than 2 visual clips are editable', () => {
    const { project } = makeFixture();
    expect(buildSpatialAlignCommands(project, ['clip_a'], 'left')).toEqual([]);
    expect(buildSpatialAlignCommands(project, ['clip_a', 'clip_aud'], 'right')).toEqual([]);
    expect(buildSpatialAlignCommands(project, ['clip_a', 'clip_a'], 'centerX')).toEqual([]);
  });
});

describe('buildSpatialDistributeCommands', () => {
  it('evenly distributes 3+ visual clips along x and y between outermost clips', () => {
    const { project } = makeFixture();
    const xCmds = buildSpatialDistributeCommands(project, ['clip_a', 'clip_b', 'clip_c'], 'x');
    const xProj = assertValidAndUndoable(project, xCmds, 'Distribute H');
    expect(xProj.clips.clip_a?.values.x).toBe(-200);
    expect(xProj.clips.clip_b?.values.x).toBe(0);
    expect(xProj.clips.clip_c?.values.x).toBe(200);

    const yCmds = buildSpatialDistributeCommands(project, ['clip_a', 'clip_b', 'clip_c', 'clip_d'], 'y');
    const yProj = assertValidAndUndoable(project, yCmds, 'Distribute V');
    expect(yProj.clips.clip_a?.values.y).toBe(-100);
    expect(yProj.clips.clip_b?.values.y).toBe(0);
    expect(yProj.clips.clip_d?.values.y).toBe(100);
    expect(yProj.clips.clip_c?.values.y).toBe(200);
  });

  it('returns empty commands for fewer than 3 unlocked visual clips', () => {
    const { project, overlayTrack } = makeFixture();
    expect(buildSpatialDistributeCommands(project, ['clip_a', 'clip_b'], 'x')).toEqual([]);
    const lockedProject: Project = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === overlayTrack.id ? { ...t, locked: true } : t)),
    };
    expect(
      buildSpatialDistributeCommands(lockedProject, ['clip_a', 'clip_b', 'clip_c', 'clip_aud'], 'x'),
    ).toEqual([]);
  });
});

describe('buildStaggerStartsCommands', () => {
  it('staggers clips across distinct tracks starting from the earliest start frame', () => {
    const { project } = makeFixture();
    const cmds = buildStaggerStartsCommands(project, ['clip_a', 'clip_b', 'clip_c'], 10);
    const next = assertValidAndUndoable(project, cmds, 'Stagger starts');
    expect(next.clips.clip_a?.start).toBe(0);
    expect(next.clips.clip_b?.start).toBe(10);
    expect(next.clips.clip_c?.start).toBe(20);
  });

  it('avoids overlaps when staggering clips on the same track (including unselected clips)', () => {
    const { project, videoTrack } = makeFixture();
    const sameTrack: Project = {
      ...project,
      clips: {
        clip_1: makeMotionClip('clip_1', videoTrack.id, 10, 30),
        clip_2: makeMotionClip('clip_2', videoTrack.id, 40, 30),
        clip_unselected: makeMotionClip('clip_unselected', videoTrack.id, 85, 20),
        clip_3: makeMotionClip('clip_3', videoTrack.id, 110, 30),
      },
    };

    const cmds = buildStaggerStartsCommands(sameTrack, ['clip_1', 'clip_2', 'clip_3'], 15);
    const next = assertValidAndUndoable(sameTrack, cmds, 'Stagger same track');
    // clip_1 stays at 10..40; clip_2 desired 25 -> pushed to 40..70 (no move needed);
    // clip_3 desired 40 -> pushed past clip_2 (70) -> 70..100 overlaps unselected 85..105 -> pushed to 105..135.
    expect(next.clips.clip_1?.start).toBe(10);
    expect(next.clips.clip_2?.start).toBe(40);
    expect(next.clips.clip_unselected?.start).toBe(85);
    expect(next.clips.clip_3?.start).toBe(105);
  });

  it('staggers clips cleanly with large step sizes on the same track', () => {
    const { project, videoTrack } = makeFixture();
    const sameTrack: Project = {
      ...project,
      clips: {
        clip_1: makeMotionClip('clip_1', videoTrack.id, 0, 20),
        clip_2: makeMotionClip('clip_2', videoTrack.id, 20, 20),
        clip_3: makeMotionClip('clip_3', videoTrack.id, 40, 20),
      },
    };
    const cmds = buildStaggerStartsCommands(sameTrack, ['clip_1', 'clip_2', 'clip_3'], 30);
    const next = assertValidAndUndoable(sameTrack, cmds, 'Stagger wide');
    expect(next.clips.clip_1?.start).toBe(0);
    expect(next.clips.clip_2?.start).toBe(30);
    expect(next.clips.clip_3?.start).toBe(60);
  });

  it('skips locked tracks and returns empty for fewer than 2 editable clips or non-finite step', () => {
    const { project, overlayTrack } = makeFixture();
    const lockedProject: Project = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === overlayTrack.id ? { ...t, locked: true } : t)),
    };
    expect(buildStaggerStartsCommands(lockedProject, ['clip_a', 'clip_b'], 10)).toEqual([]);
    expect(buildStaggerStartsCommands(project, ['clip_a'], 10)).toEqual([]);
    expect(buildStaggerStartsCommands(project, ['clip_a', 'clip_b'], Number.NaN)).toEqual([]);
  });
});

describe('buildBatchChannelValueCommands', () => {
  it('sets opacity, scale, and rotate uniformly across unlocked visual clips and skips audio/locked', () => {
    const { project, overlayTrack } = makeFixture();
    const lockedProject: Project = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === overlayTrack.id ? { ...t, locked: true } : t)),
    };
    const ids = ['clip_a', 'clip_b', 'clip_c', 'clip_aud'];

    const opacityCmds = buildBatchChannelValueCommands(lockedProject, ids, 'opacity', 0.4);
    const opacityProj = assertValidAndUndoable(lockedProject, opacityCmds, 'Batch opacity');
    expect(opacityProj.clips.clip_a?.values.opacity).toBe(0.4);
    expect(opacityProj.clips.clip_c?.values.opacity).toBe(0.4);
    expect(opacityProj.clips.clip_b?.values.opacity).toBe(0.8);
    expect(opacityProj.clips.clip_aud?.values.opacity).toBeUndefined();

    const scaleCmds = buildBatchChannelValueCommands(lockedProject, ids, 'scale', 1.25);
    const scaleProj = assertValidAndUndoable(lockedProject, scaleCmds, 'Batch scale');
    expect(scaleProj.clips.clip_a?.values.scale).toBe(1.25);
    expect(scaleProj.clips.clip_c?.values.scale).toBe(1.25);

    const rotateCmds = buildBatchChannelValueCommands(lockedProject, ids, 'rotate', -15);
    const rotateProj = assertValidAndUndoable(lockedProject, rotateCmds, 'Batch rotate');
    expect(rotateProj.clips.clip_a?.values.rotate).toBe(-15);
    expect(rotateProj.clips.clip_c?.values.rotate).toBe(-15);
  });

  it('clamps opacity to [0, 1] and scale to >= 0', () => {
    const { project } = makeFixture();
    const opHigh = buildBatchChannelValueCommands(project, ['clip_b', 'clip_c'], 'opacity', 2.5);
    const opProj = assertValidAndUndoable(project, opHigh, 'Clamp opacity');
    expect(opProj.clips.clip_b?.values.opacity).toBe(1);
    expect(opProj.clips.clip_c?.values.opacity).toBe(1);

    const scaleLow = buildBatchChannelValueCommands(project, ['clip_a', 'clip_b'], 'scale', -3);
    const scaleProj = assertValidAndUndoable(project, scaleLow, 'Clamp scale');
    expect(scaleProj.clips.clip_a?.values.scale).toBe(0);
    expect(scaleProj.clips.clip_b?.values.scale).toBe(0);
  });
});
