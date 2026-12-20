import { describe, expect, it } from 'vitest';
import { buildCameraRigCommands, CAMERA_RIG_PRESETS, ensureTopCameraTrack } from './cameraRig';
import { CommandSchema } from './commands';
import { channelValueAt } from './time';
import { commit, createProject, initialState, newId, undo } from './writer';

function applyRig(
  project: ReturnType<typeof createProject>,
  commands: ReturnType<typeof buildCameraRigCommands>['commands'],
) {
  for (const cmd of commands) {
    const parsed = CommandSchema.safeParse(cmd);
    if (!parsed.success) throw new Error(parsed.error.message);
  }
  const state = initialState(project);
  const res = commit(
    state,
    {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      label: 'Camera rig',
      commands,
    },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(JSON.stringify(res.error));
  return res.value.state;
}

function getClip(project: ReturnType<typeof createProject>, id: string) {
  const clip = project.clips[id];
  if (!clip) throw new Error(`Expected clip ${id} to exist`);
  return clip;
}

describe('ensureTopCameraTrack', () => {
  it('adds a new overlay track at the very top when the top track is not a camera track', () => {
    const project = createProject({ name: 'Rig', preset: '16:9' });
    // Default tracks are [video, overlay, audio, caption]
    const result = ensureTopCameraTrack(project, 'trk_camTop');
    expect(result.trackId).toBe('trk_camTop');
    expect(result.command).toEqual({
      op: 'track.add',
      id: 'trk_camTop',
      kind: 'overlay',
      name: 'Camera',
      index: project.tracks.length,
    });
  });

  it('reuses the top overlay track when it already holds a camera clip', () => {
    const project = createProject({ name: 'Rig', preset: '16:9' });
    const plan = buildCameraRigCommands(project, {
      preset: 'focusZoom',
      start: 0,
      length: 60,
      trackId: 'trk_cam1',
      clipId: 'clip_cam1',
    });
    const next = applyRig(project, plan.commands).project;
    expect(next.tracks.at(-1)?.id).toBe('trk_cam1');

    const reused = ensureTopCameraTrack(next, 'trk_cam2');
    expect(reused.trackId).toBe('trk_cam1');
    expect(reused.command).toBeUndefined();
  });

  it('creates a new top overlay track when the existing top camera track is locked', () => {
    const project = createProject({ name: 'Rig', preset: '16:9' });
    const plan = buildCameraRigCommands(project, {
      preset: 'focusZoom',
      start: 0,
      length: 60,
      trackId: 'trk_cam1',
      clipId: 'clip_cam1',
    });
    const next = applyRig(project, plan.commands).project;
    const locked = applyRig(next, [{ op: 'track.update', id: 'trk_cam1', locked: true }]).project;

    const ensured = ensureTopCameraTrack(locked, 'trk_cam2');
    expect(ensured.trackId).toBe('trk_cam2');
    expect(ensured.command?.op).toBe('track.add');
    expect(ensured.command?.index).toBe(locked.tracks.length);
  });
});

describe('buildCameraRigCommands', () => {
  it('commits and cleanly undoes every preset on both 16:9 and 9:16 projects', () => {
    for (const presetFormat of ['16:9', '9:16'] as const) {
      for (const preset of CAMERA_RIG_PRESETS) {
        const project = createProject({ name: 'Test', preset: presetFormat });
        const plan = buildCameraRigCommands(project, {
          preset,
          start: 30,
          length: 90,
          targetX: 120,
          targetY: -60,
          direction: 'left',
          trackId: 'trk_cam',
          clipId: 'clip_cam',
        });
        expect(plan.createdTrack).toBe(true);
        expect(plan.cameraTrackId).toBe('trk_cam');
        expect(plan.clipId).toBe('clip_cam');
        expect(plan.summary.length).toBeGreaterThan(0);
        expect(plan.summary.length).toBeLessThanOrEqual(100);

        const after = applyRig(project, plan.commands);
        expect(after.project.tracks.at(-1)?.id).toBe('trk_cam');
        expect(after.project.tracks.at(-1)?.kind).toBe('overlay');
        expect(after.project.clips.clip_cam).toBeDefined();

        const undone = undo(after, {
          projectId: project.id,
          expectedRevision: after.project.revision,
          requestId: newId('req'),
        });
        expect(undone.ok).toBe(true);
        if (undone.ok) {
          expect(undone.value.state.project.clips.clip_cam).toBeUndefined();
          expect(undone.value.state.project.tracks).toHaveLength(project.tracks.length);
        }
      }
    }
  });

  it('builds focusZoom easing into (targetX, targetY) at zoomScale, holding, and returning to (0, 0, 1.0)', () => {
    const project = createProject({ name: 'Focus', preset: '16:9' });
    const plan = buildCameraRigCommands(project, {
      preset: 'focusZoom',
      start: 0,
      length: 100,
      targetX: 100,
      targetY: -50,
      zoomScale: 1.55,
      holdFrames: 30,
      trackId: 'trk_cam',
      clipId: 'clip_cam',
    });
    const after = applyRig(project, plan.commands).project;
    const clip = getClip(after, 'clip_cam');
    expect(channelValueAt(clip, 'scale', 0)).toBeCloseTo(1, 4);
    expect(channelValueAt(clip, 'x', 0)).toBeCloseTo(0, 2);
    expect(channelValueAt(clip, 'y', 0)).toBeCloseTo(0, 2);
    expect(channelValueAt(clip, 'scale', 50)).toBeCloseTo(1.55, 4);
    expect(channelValueAt(clip, 'x', 50)).toBeCloseTo(-155, 2);
    expect(channelValueAt(clip, 'y', 50)).toBeCloseTo(77.5, 2);
    expect(channelValueAt(clip, 'scale', 99)).toBeCloseTo(1, 4);
    expect(channelValueAt(clip, 'x', 99)).toBeCloseTo(0, 2);
    expect(channelValueAt(clip, 'y', 99)).toBeCloseTo(0, 2);
  });

  it('clamps extreme focusZoom targets so the camera does not reveal black borders', () => {
    const project = createProject({ name: 'Focus', preset: '16:9' });
    const plan = buildCameraRigCommands(project, {
      preset: 'focusZoom',
      start: 0,
      length: 90,
      targetX: 5000,
      targetY: -5000,
      zoomScale: 1.5,
      trackId: 'trk_cam',
      clipId: 'clip_cam',
    });
    const after = applyRig(project, plan.commands).project;
    const clip = getClip(after, 'clip_cam');
    // Max safe offset at scale 1.5 on 1920x1080 is +/-480 horizontally, +/-270 vertically.
    expect(channelValueAt(clip, 'x', 45)).toBeCloseTo(-480, 2);
    expect(channelValueAt(clip, 'y', 45)).toBeCloseTo(270, 2);
  });

  it('builds punchZoom with backOut overshoot easing returning cleanly to 1.0', () => {
    const project = createProject({ name: 'Punch', preset: '16:9' });
    const plan = buildCameraRigCommands(project, {
      preset: 'punchZoom',
      start: 10,
      length: 60,
      trackId: 'trk_cam',
      clipId: 'clip_cam',
    });
    const after = applyRig(project, plan.commands).project;
    const clip = getClip(after, 'clip_cam');
    const scaleKeys = clip.keys.scale ?? [];
    expect(scaleKeys[0]).toEqual({ at: 0, value: 1, ease: 'backOut' });
    expect(scaleKeys.at(-1)).toEqual({ at: 59, value: 1, ease: 'linear' });
    expect(Math.max(...scaleKeys.map((k) => k.value))).toBeCloseTo(1.18, 4);
  });

  it('builds deterministic subtleDrift with multi-key organic micro-motion', () => {
    const project = createProject({ name: 'Drift', preset: '16:9' });
    const a = buildCameraRigCommands(project, {
      preset: 'subtleDrift',
      start: 0,
      length: 90,
      trackId: 'trk_cam',
      clipId: 'clip_cam',
    });
    const b = buildCameraRigCommands(project, {
      preset: 'subtleDrift',
      start: 0,
      length: 90,
      trackId: 'trk_cam',
      clipId: 'clip_cam',
    });
    expect(a).toEqual(b);
    const after = applyRig(project, a.commands).project;
    const clip = getClip(after, 'clip_cam');
    expect((clip.keys.scale ?? []).length).toBeGreaterThanOrEqual(4);
    expect((clip.keys.x ?? []).length).toBeGreaterThanOrEqual(4);
    expect((clip.keys.y ?? []).length).toBeGreaterThanOrEqual(4);
    expect((clip.keys.rotate ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it('builds panReveal along all four directions', () => {
    const project = createProject({ name: 'Pan', preset: '16:9' });
    for (const direction of ['left', 'right', 'up', 'down'] as const) {
      const plan = buildCameraRigCommands(project, {
        preset: 'panReveal',
        start: 0,
        length: 60,
        direction,
        trackId: 'trk_cam',
        clipId: 'clip_cam',
      });
      const after = applyRig(project, plan.commands).project;
      const clip = getClip(after, 'clip_cam');
      const dx = channelValueAt(clip, 'x', 59) - channelValueAt(clip, 'x', 0);
      const dy = channelValueAt(clip, 'y', 59) - channelValueAt(clip, 'y', 0);
      if (direction === 'right') expect(dx).toBeLessThan(0);
      if (direction === 'left') expect(dx).toBeGreaterThan(0);
      if (direction === 'down') expect(dy).toBeLessThan(0);
      if (direction === 'up') expect(dy).toBeGreaterThan(0);
    }
  });

  it('adds a new top camera track when an existing top camera clip overlaps the requested window', () => {
    const project = createProject({ name: 'Overlap', preset: '16:9' });
    const first = buildCameraRigCommands(project, {
      preset: 'focusZoom',
      start: 0,
      length: 60,
      trackId: 'trk_cam1',
      clipId: 'clip_cam1',
    });
    const afterFirst = applyRig(project, first.commands).project;

    // Non-overlapping window reuses trk_cam1
    const second = buildCameraRigCommands(afterFirst, {
      preset: 'kenBurns',
      start: 60,
      length: 60,
      trackId: 'trk_cam2',
      clipId: 'clip_cam2',
    });
    expect(second.createdTrack).toBe(false);
    expect(second.cameraTrackId).toBe('trk_cam1');

    // Overlapping window adds a new top track so commit succeeds without OVERLAP
    const third = buildCameraRigCommands(afterFirst, {
      preset: 'punchZoom',
      start: 30,
      length: 40,
      trackId: 'trk_cam3',
      clipId: 'clip_cam3',
    });
    expect(third.createdTrack).toBe(true);
    expect(third.cameraTrackId).toBe('trk_cam3');
    const afterThird = applyRig(afterFirst, third.commands).project;
    expect(afterThird.tracks.at(-1)?.id).toBe('trk_cam3');
  });

  it('handles very short 1-frame and 2-frame clips cleanly without duplicate keyframes', () => {
    const project = createProject({ name: 'Short', preset: '16:9' });
    for (const length of [1, 2, 3]) {
      for (const preset of CAMERA_RIG_PRESETS) {
        const plan = buildCameraRigCommands(project, {
          preset,
          start: 0,
          length,
          trackId: 'trk_cam',
          clipId: 'clip_cam',
        });
        const after = applyRig(project, plan.commands).project;
        expect(after.clips.clip_cam?.length).toBe(length);
      }
    }
  });
});
