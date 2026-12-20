import { describe, expect, it } from 'vitest';
import {
  audioBeatsToTimelineFrames,
  BUILTIN_CATALOG,
  buildBeatMarkerCommands,
  buildBeatPulseCommands,
  buildSnapClipsToBeatsCommands,
  CommandSchema,
  commit,
  createProject,
  initialState,
  type MotionClip,
  materializeProps,
  newId,
  redo,
  undo,
} from './index';

function makeFixture() {
  const base = createProject({ name: 'BeatSync', preset: '16:9' });
  const videoTrack = base.tracks[0];
  const audioTrack = base.tracks[2];
  if (!videoTrack || !audioTrack) throw new Error('Expected default tracks');

  const motionClip: MotionClip = {
    id: 'clip_hero',
    trackId: videoTrack.id,
    kind: 'motion',
    start: 10,
    in: 15,
    length: 90,
    designDurationInFrames: 180,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values: {},
    keys: {},
  };

  const project = {
    ...base,
    clips: {
      [motionClip.id]: motionClip,
    },
  };
  return { project, motionClip, videoTrack, audioTrack };
}

describe('audioBeatsToTimelineFrames', () => {
  it('maps audio asset seconds onto trimmed clip timeline frames', () => {
    // Clip starts at timeline frame 30, skips first 15 source frames (0.5s at 30fps), lasts 60 frames (2s).
    const frames = audioBeatsToTimelineFrames({ start: 30, in: 15, length: 60 }, [0, 0.5, 1, 1.5, 2, 2.5, 3]);
    expect(frames).toEqual([30, 45, 60, 75]);
  });
});

describe('buildBeatPulseCommands', () => {
  it('generates valid key.set commands with source-frame timestamps for trimmed clips', () => {
    const { project, motionClip } = makeFixture();
    // Clip covers timeline [10, 100) with source in = 15.
    // Beats at 5 and 100 are outside; 20, 50, 80 are inside.
    const commands = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [5, 20, 50, 80, 100, 120],
      preset: 'scalePop',
      intensity: 0.8,
    });

    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) {
      expect(CommandSchema.safeParse(cmd).success).toBe(true);
      expect(cmd.op).toBe('key.set');
    }

    // First beat at timeline 20 => source 15 + (20 - 10) = 25.
    const peakKey = commands.find((c) => c.op === 'key.set' && c.key.at === 25);
    expect(peakKey).toBeDefined();
    if (peakKey?.op === 'key.set') {
      expect(peakKey.channel).toBe('scale');
      expect(peakKey.key.value).toBeCloseTo(1 + 0.18 * 0.8, 4);
      expect(peakKey.key.ease).toBe('easeOut');
    }

    // Pre-beat attack key at source 24 uses backOut.
    const attackKey = commands.find((c) => c.op === 'key.set' && c.key.at === 24);
    expect(attackKey).toBeDefined();
    if (attackKey?.op === 'key.set') {
      expect(attackKey.key.value).toBe(1);
      expect(attackKey.key.ease).toBe('backOut');
    }

    // Commit + full undo/redo support.
    const state = initialState(project);
    const committed = commit(
      state,
      {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands,
        label: 'Apply beat pulse',
      },
      { kind: 'user' },
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.state.project.clips[motionClip.id]?.keys.scale?.length).toBe(commands.length);

    const undone = undo(committed.value.state, {
      projectId: project.id,
      expectedRevision: 1,
      requestId: newId('req'),
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.state.project.clips[motionClip.id]?.keys.scale ?? []).toHaveLength(0);

    const redone = redo(undone.value.state, {
      projectId: project.id,
      expectedRevision: 2,
      requestId: newId('req'),
    });
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.value.state.project.clips[motionClip.id]?.keys.scale?.length).toBe(commands.length);
  });

  it('supports opacityFlash, bounceY, rotateWiggle alternating signs, and channel overrides', () => {
    const { motionClip } = makeFixture();
    const wiggle = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [20, 50],
      preset: 'rotateWiggle',
      intensity: 1,
    });
    const peaks = wiggle.filter((c) => c.op === 'key.set' && (c.key.at === 25 || c.key.at === 55));
    expect(peaks).toHaveLength(2);
    if (peaks[0]?.op === 'key.set' && peaks[1]?.op === 'key.set') {
      expect(peaks[0].key.value).toBe(6);
      expect(peaks[1].key.value).toBe(-6);
    }

    const flash = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [20],
      preset: 'opacityFlash',
      intensity: 1,
    });
    const flashPeak = flash.find((c) => c.op === 'key.set' && c.key.at === 25);
    expect(flashPeak?.op === 'key.set' && flashPeak.key.value).toBeCloseTo(0.55, 4);

    const bounce = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [20],
      preset: 'bounceY',
      intensity: 0.5,
    });
    const bouncePeak = bounce.find((c) => c.op === 'key.set' && c.key.at === 25);
    expect(bouncePeak?.op === 'key.set' && bouncePeak.key.value).toBe(-14);

    const override = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [20],
      preset: 'bounceY',
      channel: 'scale',
      intensity: 0.5,
    });
    expect(override.every((c) => c.op === 'key.set' && c.channel === 'scale')).toBe(true);
  });

  it('handles empty beats, out-of-range beats, zero intensity, and tightly packed beats cleanly', () => {
    const { project, motionClip } = makeFixture();
    expect(buildBeatPulseCommands({ clip: motionClip, beatFrames: [], preset: 'scalePop' })).toEqual([]);
    expect(
      buildBeatPulseCommands({ clip: motionClip, beatFrames: [0, 5, 100, 150], preset: 'scalePop' }),
    ).toEqual([]);
    expect(
      buildBeatPulseCommands({ clip: motionClip, beatFrames: [20, 40], preset: 'scalePop', intensity: 0 }),
    ).toEqual([]);

    // Very dense beats (2 frames apart) must still yield strictly increasing distinct source frames.
    const dense = buildBeatPulseCommands({
      clip: motionClip,
      beatFrames: [10, 12, 14, 16, 18],
      preset: 'scalePop',
      intensity: 0.7,
    });
    const result = commit(
      initialState(project),
      {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: dense,
      },
      { kind: 'user' },
    );
    expect(result.ok).toBe(true);
  });
});

describe('buildSnapClipsToBeatsCommands', () => {
  it('snaps clips to nearest beats without introducing overlaps and commits cleanly', () => {
    const { project, videoTrack } = makeFixture();
    const clipA: MotionClip = {
      id: 'clip_a',
      trackId: videoTrack.id,
      kind: 'motion',
      start: 2,
      in: 0,
      length: 26,
      designDurationInFrames: 60,
      component: { type: 'builtin', id: 'title' },
      props: materializeProps(BUILTIN_CATALOG.title.fields),
      values: {},
      keys: {},
    };
    const clipB: MotionClip = {
      ...clipA,
      id: 'clip_b',
      start: 33,
      length: 27,
    };
    const doc = { ...project, clips: { [clipA.id]: clipA, [clipB.id]: clipB } };

    const commands = buildSnapClipsToBeatsCommands({
      project: doc,
      clipIds: [clipA.id, clipB.id],
      beatFrames: [0, 30, 60],
      maxShiftFrames: 8,
      snapEnd: true,
    });

    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) {
      expect(CommandSchema.safeParse(cmd).success).toBe(true);
    }

    const res = commit(
      initialState(doc),
      {
        projectId: doc.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands,
      },
      { kind: 'user' },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.state.project.clips.clip_a?.start).toBe(0);
    expect(res.value.state.project.clips.clip_a?.length).toBe(30);
    expect(res.value.state.project.clips.clip_b?.start).toBe(30);
    expect(res.value.state.project.clips.clip_b?.length).toBe(30);
  });

  it('does not move a clip outside maxShiftFrames or into a locked neighbor', () => {
    const { project, videoTrack } = makeFixture();
    const fixedClip: MotionClip = {
      id: 'clip_fixed',
      trackId: videoTrack.id,
      kind: 'motion',
      start: 30,
      in: 0,
      length: 30,
      designDurationInFrames: 60,
      component: { type: 'builtin', id: 'title' },
      props: materializeProps(BUILTIN_CATALOG.title.fields),
      values: {},
      keys: {},
    };
    const targetClip: MotionClip = {
      ...fixedClip,
      id: 'clip_target',
      start: 5,
      length: 25,
    };
    const doc = { ...project, clips: { [fixedClip.id]: fixedClip, [targetClip.id]: targetClip } };

    // Moving clip_target right to frame 10 would overlap clip_fixed at 30 (10 + 25 = 35 > 30).
    expect(
      buildSnapClipsToBeatsCommands({
        project: doc,
        clipIds: [targetClip.id],
        beatFrames: [10],
        maxShiftFrames: 10,
      }),
    ).toEqual([]);

    // Outside tolerance.
    expect(
      buildSnapClipsToBeatsCommands({
        project: doc,
        clipIds: [targetClip.id],
        beatFrames: [10],
        maxShiftFrames: 3,
      }),
    ).toEqual([]);
  });
});

describe('buildBeatMarkerCommands', () => {
  it('labels bars and beats and skips frames that already have markers', () => {
    const { project } = makeFixture();
    const doc = {
      ...project,
      markers: {
        mrk_existing: { id: 'mrk_existing', at: 15, label: 'Existing cue' },
      },
    };
    const commands = buildBeatMarkerCommands({
      beatFrames: [0, 15, 30, 45, 60],
      existingMarkers: doc.markers,
      beatsPerBar: 4,
    });
    expect(commands).toHaveLength(4);
    expect(commands.map((c) => (c.op === 'marker.set' ? [c.at, c.label] : []))).toEqual([
      [0, 'Bar 1'],
      [30, 'Beat 3'],
      [45, 'Beat 4'],
      [60, 'Bar 2'],
    ]);

    const res = commit(
      initialState(doc),
      {
        projectId: doc.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands,
      },
      { kind: 'user' },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.keys(res.value.state.project.markers)).toHaveLength(5);
  });

  it('supports beatsPerBar = 1, everyNthBeat, and prefix filtering', () => {
    const commands = buildBeatMarkerCommands({
      beatFrames: [0, 15, 30, 45, 60],
      beatsPerBar: 1,
      everyNthBeat: 2,
      prefix: 'Hit',
      range: { start: 0, end: 50 },
    });
    expect(commands.map((c) => (c.op === 'marker.set' ? [c.at, c.label] : []))).toEqual([
      [0, 'Hit Beat 1'],
      [30, 'Hit Beat 3'],
    ]);
  });
});
