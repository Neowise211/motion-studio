import { describe, expect, it } from 'vitest';
import { BUILTIN_CATALOG } from './catalog';
import {
  buildExtendToNextClipCommands,
  buildFitMotionDurationCommands,
  buildLoopClipCommands,
  buildTrimToPlayheadCommands,
} from './clipTiming';
import { CommandSchema } from './commands';
import { materializeProps } from './fields';
import {
  type CaptionClip,
  type Id,
  MAX_FRAMES,
  type MediaClip,
  type MotionClip,
  type Project,
} from './model';
import { clipEnd } from './time';
import { commit, createProject, initialState, undo } from './writer';

function makeProject(): Project {
  const project = createProject({ name: 'Timing Test', preset: '16:9', id: 'prj_timing' });
  project.assets.ast_vid = {
    id: 'ast_vid',
    name: 'sample.mp4',
    sha256: '0'.repeat(64),
    mime: 'video/mp4',
    kind: 'video',
    length: 120,
    width: 1920,
    height: 1080,
  };
  project.assets.ast_img = {
    id: 'ast_img',
    name: 'still.png',
    sha256: '1'.repeat(64),
    mime: 'image/png',
    kind: 'image',
    length: null,
    width: 1920,
    height: 1080,
  };
  return project;
}

function trackFor(project: Project, kind: 'video' | 'overlay' | 'audio' | 'caption'): Id {
  const id = project.tracks.find((t) => t.kind === kind)?.id;
  if (!id) throw new Error(`Missing ${kind} track`);
  return id;
}

function makeMotionClip(project: Project, id: Id, overrides: Partial<MotionClip> = {}): MotionClip {
  return {
    id,
    trackId: trackFor(project, 'overlay'),
    kind: 'motion',
    start: 0,
    in: 0,
    length: 60,
    designDurationInFrames: 60,
    component: { type: 'builtin', id: 'title' },
    props: materializeProps(BUILTIN_CATALOG.title.fields),
    values: { x: 12, opacity: 0.9 },
    keys: { scale: [{ at: 0, value: 0.8, ease: 'easeOut' }] },
    ...overrides,
  };
}

function makeCaptionClip(project: Project, id: Id, overrides: Partial<CaptionClip> = {}): CaptionClip {
  return {
    id,
    trackId: trackFor(project, 'caption'),
    kind: 'caption',
    start: 0,
    in: 0,
    length: 45,
    text: 'Hello',
    values: {},
    keys: {},
    ...overrides,
  };
}

function makeMediaClip(project: Project, id: Id, overrides: Partial<MediaClip> = {}): MediaClip {
  return {
    id,
    trackId: trackFor(project, 'video'),
    kind: 'video',
    assetId: 'ast_vid',
    start: 0,
    in: 0,
    length: 60,
    values: {},
    keys: {},
    ...overrides,
  };
}

function seqIds(prefix = 'clip_loop') {
  let n = 1;
  return () => `${prefix}-${n++}` as Id;
}

function commitCommands(project: Project, commands: ReturnType<typeof buildLoopClipCommands>) {
  for (const cmd of commands) {
    expect(CommandSchema.safeParse(cmd).success).toBe(true);
  }
  const state = initialState(project);
  const res = commit(
    state,
    {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: 'req_test',
      commands,
      label: 'Timing edit',
    },
    { kind: 'user' },
  );
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.error.message);
  return { before: state, after: res.value.state };
}

function assertUndoRestores(project: Project, commands: ReturnType<typeof buildLoopClipCommands>) {
  const { after } = commitCommands(project, commands);
  const undone = undo(after, {
    projectId: after.project.id,
    expectedRevision: after.project.revision,
    requestId: 'req_undo',
  });
  expect(undone.ok).toBe(true);
  if (!undone.ok) throw new Error(undone.error.message);
  expect(undone.value.state.project.clips).toEqual(project.clips);
  return after.project;
}

describe('buildLoopClipCommands', () => {
  it('creates back-to-back copies preserving props, values, keys, in, and designDurationInFrames', () => {
    const project = makeProject();
    const source = makeMotionClip(project, 'clip_src', {
      start: 10,
      in: 15,
      length: 30,
      designDurationInFrames: 90,
      props: { ...materializeProps(BUILTIN_CATALOG.title.fields), text: 'Repeat me' },
      values: { y: -24 },
      keys: {
        opacity: [
          { at: 15, value: 0, ease: 'linear' },
          { at: 45, value: 1, ease: 'easeIn' },
        ],
      },
    });
    project.clips[source.id] = source;

    const commands = buildLoopClipCommands(project, source.id, 3, seqIds());
    expect(commands).toHaveLength(3);
    const next = assertUndoRestores(project, commands);

    for (let i = 1; i <= 3; i++) {
      const copy = next.clips[`clip_loop-${i}`];
      expect(copy).toBeDefined();
      expect(copy?.kind).toBe('motion');
      if (copy?.kind !== 'motion') continue;
      expect(copy.start).toBe(10 + 30 * i);
      expect(copy.length).toBe(30);
      expect(copy.in).toBe(15);
      expect(copy.designDurationInFrames).toBe(90);
      expect(copy.props.text).toBe('Repeat me');
      expect(copy.values).toEqual({ y: -24 });
      expect(copy.keys).toEqual(source.keys);
      expect(copy.props).not.toBe(source.props);
      expect(copy.values).not.toBe(source.values);
      expect(copy.keys).not.toBe(source.keys);
    }
  });

  it('stops before colliding with a later clip on the same track and ignores other tracks', () => {
    const project = makeProject();
    const source = makeMotionClip(project, 'clip_src', { start: 0, length: 30, designDurationInFrames: 30 });
    const blockerSameTrack = makeMotionClip(project, 'clip_block', {
      start: 80,
      length: 30,
      designDurationInFrames: 30,
    });
    const otherTrackClip = makeCaptionClip(project, 'clip_cap', { start: 30, length: 30 });
    project.clips = {
      [source.id]: source,
      [blockerSameTrack.id]: blockerSameTrack,
      [otherTrackClip.id]: otherTrackClip,
    };

    const commands = buildLoopClipCommands(project, source.id, 5, seqIds());
    // Fits at [30, 60). Next would be [60, 90) which collides with blocker at 80.
    expect(commands).toHaveLength(1);
    const next = assertUndoRestores(project, commands);
    expect(next.clips['clip_loop-1']?.start).toBe(30);
  });

  it('clamps count to 20, handles missing/zero/negative count, and respects MAX_FRAMES', () => {
    const project = makeProject();
    const source = makeMotionClip(project, 'clip_src', { start: 0, length: 10, designDurationInFrames: 10 });
    project.clips[source.id] = source;

    expect(buildLoopClipCommands(project, 'clip_missing', 2, seqIds())).toEqual([]);
    expect(buildLoopClipCommands(project, source.id, 0, seqIds())).toEqual([]);
    expect(buildLoopClipCommands(project, source.id, -3, seqIds())).toEqual([]);
    expect(buildLoopClipCommands(project, source.id, 25, seqIds())).toHaveLength(20);

    const late = makeMotionClip(project, 'clip_late', {
      start: MAX_FRAMES - 25,
      length: 10,
      designDurationInFrames: 10,
    });
    project.clips = { [late.id]: late };
    expect(buildLoopClipCommands(project, late.id, 5, seqIds())).toHaveLength(1);
  });

  it('returns empty array when an overlapping clip already extends past the source clip end', () => {
    const project = makeProject();
    const left = makeMotionClip(project, 'clip_left', { start: 0, length: 40, designDurationInFrames: 40 });
    const overlapping = makeMotionClip(project, 'clip_right', {
      start: 30,
      length: 40,
      designDurationInFrames: 40,
    });
    project.clips = { [left.id]: left, [overlapping.id]: overlapping };
    expect(buildLoopClipCommands(project, left.id, 2, seqIds())).toEqual([]);
  });
});

describe('buildFitMotionDurationCommands', () => {
  it('retimes before trimming when growing a motion clip with non-zero in', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', {
      start: 10,
      in: 20,
      length: 40,
      designDurationInFrames: 60,
    });
    project.clips[clip.id] = clip;

    const commands = buildFitMotionDurationCommands(clip, 90);
    expect(commands).toEqual([
      { op: 'clip.retime', id: clip.id, designDurationInFrames: 110 },
      { op: 'clip.trim', id: clip.id, start: 10, length: 90 },
    ]);
    const next = assertUndoRestores(project, commands);
    expect(next.clips[clip.id]).toMatchObject({ in: 20, length: 90, designDurationInFrames: 110 });
  });

  it('trims before retiming when shrinking a motion clip with non-zero in', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', {
      start: 10,
      in: 20,
      length: 60,
      designDurationInFrames: 80,
    });
    project.clips[clip.id] = clip;

    const commands = buildFitMotionDurationCommands(clip, 30);
    expect(commands).toEqual([
      { op: 'clip.trim', id: clip.id, start: 10, length: 30 },
      { op: 'clip.retime', id: clip.id, designDurationInFrames: 50 },
    ]);
    const next = assertUndoRestores(project, commands);
    expect(next.clips[clip.id]).toMatchObject({ in: 20, length: 30, designDurationInFrames: 50 });
  });

  it('only retimes when length already matches but designDurationInFrames is oversized', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', {
      start: 0,
      in: 10,
      length: 50,
      designDurationInFrames: 120,
    });
    project.clips[clip.id] = clip;

    const commands = buildFitMotionDurationCommands(clip, 50);
    expect(commands).toEqual([{ op: 'clip.retime', id: clip.id, designDurationInFrames: 60 }]);
    assertUndoRestores(project, commands);
  });

  it('returns empty for non-motion clips, exact fits, and invalid target lengths', () => {
    const project = makeProject();
    const motion = makeMotionClip(project, 'clip_m', { in: 10, length: 50, designDurationInFrames: 60 });
    const caption = makeCaptionClip(project, 'clip_c');
    expect(buildFitMotionDurationCommands(caption, 90)).toEqual([]);
    expect(buildFitMotionDurationCommands(motion, 50)).toEqual([]);
    expect(buildFitMotionDurationCommands(motion, 0)).toEqual([]);
    expect(buildFitMotionDurationCommands(motion, -10)).toEqual([]);
    expect(buildFitMotionDurationCommands(motion, Number.NaN)).toEqual([]);
  });
});

describe('buildExtendToNextClipCommands', () => {
  it('retimes then trims a motion clip to close a trailing gap', () => {
    const project = makeProject();
    const first = makeMotionClip(project, 'clip_a', {
      start: 0,
      in: 10,
      length: 30,
      designDurationInFrames: 40,
    });
    const second = makeMotionClip(project, 'clip_b', {
      start: 90,
      length: 30,
      designDurationInFrames: 30,
    });
    project.clips = { [first.id]: first, [second.id]: second };

    const commands = buildExtendToNextClipCommands(project, first.id);
    expect(commands).toEqual([
      { op: 'clip.retime', id: first.id, designDurationInFrames: 100 },
      { op: 'clip.trim', id: first.id, start: 0, length: 90 },
    ]);
    const next = assertUndoRestores(project, commands);
    const extended = next.clips[first.id];
    expect(extended && clipEnd(extended)).toBe(90);
  });

  it('trims without shrinking designDurationInFrames when motion clip already has headroom', () => {
    const project = makeProject();
    const first = makeMotionClip(project, 'clip_a', {
      start: 0,
      in: 0,
      length: 30,
      designDurationInFrames: 120,
    });
    const second = makeMotionClip(project, 'clip_b', {
      start: 75,
      length: 30,
      designDurationInFrames: 30,
    });
    project.clips = { [first.id]: first, [second.id]: second };

    const commands = buildExtendToNextClipCommands(project, first.id);
    expect(commands).toEqual([{ op: 'clip.trim', id: first.id, start: 0, length: 75 }]);
    const next = assertUndoRestores(project, commands);
    expect(next.clips[first.id]).toMatchObject({ length: 75, designDurationInFrames: 120 });
  });

  it('extends image and caption clips directly and clamps video clips to asset length', () => {
    const project = makeProject();
    const imgA = makeMediaClip(project, 'clip_i1', {
      kind: 'image',
      assetId: 'ast_img',
      start: 0,
      length: 30,
    });
    const imgB = makeMediaClip(project, 'clip_i2', {
      kind: 'image',
      assetId: 'ast_img',
      start: 100,
      length: 30,
    });
    const capA = makeCaptionClip(project, 'clip_c1', { start: 0, length: 20 });
    const capB = makeCaptionClip(project, 'clip_c2', { start: 80, length: 20 });
    const vidA = makeMediaClip(project, 'clip_v1', {
      trackId: trackFor(project, 'overlay'),
      start: 0,
      in: 30,
      length: 40,
    });
    const vidB = makeMediaClip(project, 'clip_v2', {
      trackId: trackFor(project, 'overlay'),
      start: 200,
      length: 20,
    });
    project.clips = {
      [imgA.id]: imgA,
      [imgB.id]: imgB,
      [capA.id]: capA,
      [capB.id]: capB,
      [vidA.id]: vidA,
      [vidB.id]: vidB,
    };

    const imgCmds = buildExtendToNextClipCommands(project, imgA.id);
    expect(imgCmds).toEqual([{ op: 'clip.trim', id: imgA.id, start: 0, length: 100 }]);
    assertUndoRestores(project, imgCmds);

    const capCmds = buildExtendToNextClipCommands(project, capA.id);
    expect(capCmds).toEqual([{ op: 'clip.trim', id: capA.id, start: 0, length: 80 }]);
    assertUndoRestores(project, capCmds);

    // ast_vid length is 120, vidA.in is 30 => max length 90 even though vidB starts at 200
    const vidCmds = buildExtendToNextClipCommands(project, vidA.id);
    expect(vidCmds).toEqual([{ op: 'clip.trim', id: vidA.id, start: 0, length: 90 }]);
    assertUndoRestores(project, vidCmds);
  });

  it('returns empty when clip is missing, last on track, or already touching next clip', () => {
    const project = makeProject();
    const first = makeCaptionClip(project, 'clip_c1', { start: 0, length: 30 });
    const second = makeCaptionClip(project, 'clip_c2', { start: 30, length: 30 });
    project.clips = { [first.id]: first, [second.id]: second };

    expect(buildExtendToNextClipCommands(project, 'clip_missing')).toEqual([]);
    expect(buildExtendToNextClipCommands(project, second.id)).toEqual([]);
    expect(buildExtendToNextClipCommands(project, first.id)).toEqual([]);
  });
});

describe('buildTrimToPlayheadCommands', () => {
  it('trims left edge (in) to playhead and preserves content alignment with non-zero in', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', {
      start: 20,
      in: 15,
      length: 60,
      designDurationInFrames: 90,
    });
    project.clips[clip.id] = clip;

    const commands = buildTrimToPlayheadCommands(clip, 35, 'in');
    expect(commands).toEqual([{ op: 'clip.trim', id: clip.id, start: 35, length: 45 }]);
    const next = assertUndoRestores(project, commands);
    expect(next.clips[clip.id]).toMatchObject({ start: 35, in: 30, length: 45 });
  });

  it('trims right edge (out) to playhead without shifting in or start', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', {
      start: 20,
      in: 15,
      length: 60,
      designDurationInFrames: 90,
    });
    project.clips[clip.id] = clip;

    const commands = buildTrimToPlayheadCommands(clip, 50, 'out');
    expect(commands).toEqual([{ op: 'clip.trim', id: clip.id, start: 20, length: 30 }]);
    const next = assertUndoRestores(project, commands);
    expect(next.clips[clip.id]).toMatchObject({ start: 20, in: 15, length: 30 });
  });

  it('returns empty when playhead is on or outside clip boundaries', () => {
    const project = makeProject();
    const clip = makeMotionClip(project, 'clip_m', { start: 20, length: 60, designDurationInFrames: 60 });
    expect(buildTrimToPlayheadCommands(clip, 10, 'in')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, 20, 'in')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, 80, 'in')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, 20, 'out')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, 80, 'out')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, 95, 'out')).toEqual([]);
    expect(buildTrimToPlayheadCommands(clip, Number.NaN, 'out')).toEqual([]);
  });
});
