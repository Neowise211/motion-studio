import { describe, expect, it } from 'vitest';
import { apply, content, projectWithVideo, trackId, videoClip } from '../../../tests/acceptance/helpers';
import { checkOccupancy } from './occupancy';
import { clipEnd } from './time';
import { buildApplyTrackTransitionsCommands, buildStripTrackTransitionsCommands } from './transitionTools';
import { undo } from './writer';

function makeIdFactory(prefix = 'trn_t-') {
  let i = 0;
  return () => `${prefix}${i++}`;
}

function setupTrackClips(spans: Array<[string, number, number]>) {
  const state = projectWithVideo();
  return apply(
    state,
    spans.map(([id, start, length]) => ({
      op: 'clip.add' as const,
      clip: videoClip(state.project, id, start, length),
    })),
  );
}

describe('buildApplyTrackTransitionsCommands', () => {
  it.each([
    { kind: 'fade' as const, frames: 8, options: undefined },
    {
      kind: 'wipe' as const,
      frames: 10,
      options: { direction: 'right' as const, edge: 'glow' as const, edgeColor: '#00aaff', edgeWidth: 24 },
    },
    {
      kind: 'wave' as const,
      frames: 12,
      options: {
        direction: 'left' as const,
        edge: 'wavy' as const,
        waves: 4,
        amplitude: 60,
        easing: 'easeInOut' as const,
      },
    },
  ])(
    'applies $kind transitions with options across 4 clips and restores on undo',
    ({ kind, frames, options }) => {
      const base = setupTrackClips([
        ['clip_d', 150, 50],
        ['clip_b', 50, 50],
        ['clip_a', 0, 50],
        ['clip_c', 100, 50],
      ]);
      const tid = trackId(base.project, 'video');
      const plan = buildApplyTrackTransitionsCommands(base.project, {
        trackId: tid,
        kind,
        frames,
        options,
        idFactory: makeIdFactory(`trn_${kind}-`),
      });

      expect(plan.appliedCount).toBe(3);
      expect(plan.skippedCount).toBe(0);
      expect(plan.summary).toContain(`Applied 3 ${kind} (${frames}f)`);

      const next = apply(base, plan.commands);
      expect(checkOccupancy(next.project)).toBeUndefined();

      const ordered = ['clip_a', 'clip_b', 'clip_c', 'clip_d'].map((id) => {
        const clip = next.project.clips[id];
        if (!clip) throw new Error(`Missing clip ${id}`);
        return clip;
      });
      expect(ordered[0]?.start).toBe(0);
      expect(ordered[1]?.start).toBe(50 - frames);
      expect(ordered[2]?.start).toBe(100 - 2 * frames);
      expect(ordered[3]?.start).toBe(150 - 3 * frames);

      const edges = Object.values(next.project.transitions).sort((a, b) => a.id.localeCompare(b.id));
      expect(edges).toHaveLength(3);
      for (const [idx, edge] of edges.entries()) {
        const left = ordered[idx];
        const right = ordered[idx + 1];
        if (!left || !right) throw new Error(`Missing pair at ${idx}`);
        expect(edge.kind).toBe(kind);
        expect(edge.frames).toBe(frames);
        expect(edge.left).toBe(left.id);
        expect(edge.right).toBe(right.id);
        expect(clipEnd(left) - right.start).toBe(frames);
        if (options) expect(edge.options).toEqual(options);
        else expect(edge.options).toBeUndefined();
      }

      const restored = undo(next, {
        projectId: next.project.id,
        expectedRevision: next.project.revision,
        requestId: 'req_undo-apply',
      });
      expect(restored.ok).toBe(true);
      if (!restored.ok) return;
      expect(content(restored.value.state.project)).toEqual(content(base.project));
    },
  );

  it('replaces existing transitions cleanly without dangling edges or overlaps', () => {
    const base = setupTrackClips([
      ['clip_a', 0, 60],
      ['clip_b', 60, 60],
      ['clip_c', 120, 60],
      ['clip_d', 180, 60],
    ]);
    const tid = trackId(base.project, 'video');
    const first = apply(
      base,
      buildApplyTrackTransitionsCommands(base.project, {
        trackId: tid,
        kind: 'fade',
        frames: 6,
        idFactory: makeIdFactory('trn_old-'),
      }).commands,
    );
    expect(Object.keys(first.project.transitions)).toHaveLength(3);

    const replacePlan = buildApplyTrackTransitionsCommands(first.project, {
      trackId: tid,
      kind: 'wipe',
      frames: 15,
      options: { direction: 'up', edge: 'soft' },
      idFactory: makeIdFactory('trn_new-'),
    });
    expect(replacePlan.appliedCount).toBe(3);
    expect(replacePlan.skippedCount).toBe(0);
    expect(replacePlan.commands.filter((c) => c.op === 'transition.remove')).toHaveLength(3);
    expect(replacePlan.summary).toContain('Replaced 3 existing transitions.');

    const replaced = apply(first, replacePlan.commands);
    expect(checkOccupancy(replaced.project)).toBeUndefined();
    expect(Object.keys(replaced.project.transitions).sort()).toEqual(['trn_new-0', 'trn_new-1', 'trn_new-2']);
    for (const edge of Object.values(replaced.project.transitions)) {
      expect(edge.kind).toBe('wipe');
      expect(edge.frames).toBe(15);
    }

    const back = undo(replaced, {
      projectId: replaced.project.id,
      expectedRevision: replaced.project.revision,
      requestId: 'req_undo-replace',
    });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(content(back.value.state.project)).toEqual(content(first.project));
  });

  it('skips too-short clips safely without collapsing clips or leaving shift gaps', () => {
    const base = setupTrackClips([
      ['clip_a', 0, 40],
      ['clip_b', 40, 40],
      ['clip_c', 80, 10], // too short for 10f (needs >= 12)
      ['clip_d', 90, 40],
    ]);
    const tid = trackId(base.project, 'video');
    const plan = buildApplyTrackTransitionsCommands(base.project, {
      trackId: tid,
      kind: 'fade',
      frames: 10,
      idFactory: makeIdFactory('trn_s-'),
    });

    expect(plan.appliedCount).toBe(1);
    expect(plan.skippedCount).toBe(2);

    const next = apply(base, plan.commands);
    expect(checkOccupancy(next.project)).toBeUndefined();
    expect(next.project.clips.clip_a?.start).toBe(0);
    expect(next.project.clips.clip_b?.start).toBe(30); // overlaps A by 10
    expect(next.project.clips.clip_c?.start).toBe(70); // flush after B (no shift gap!)
    expect(next.project.clips.clip_d?.start).toBe(80); // flush after C
    expect(Object.values(next.project.transitions)).toHaveLength(1);
    expect(Object.values(next.project.transitions)[0]).toMatchObject({
      left: 'clip_a',
      right: 'clip_b',
      frames: 10,
    });
  });

  it('prevents triple overlaps when a middle clip is >= frames + 2 but < 2 * frames', () => {
    // 15 >= 12 (10 + 2), but 15 < 20 (2 * 10), so overlapping both sides by 10 would triple-overlap A & C.
    const base = setupTrackClips([
      ['clip_a', 0, 40],
      ['clip_b', 40, 15],
      ['clip_c', 55, 40],
      ['clip_d', 95, 40],
    ]);
    const tid = trackId(base.project, 'video');
    const plan = buildApplyTrackTransitionsCommands(base.project, {
      trackId: tid,
      kind: 'fade',
      frames: 10,
      idFactory: makeIdFactory('trn_tri-'),
    });

    expect(plan.appliedCount).toBe(2);
    expect(plan.skippedCount).toBe(1);

    const next = apply(base, plan.commands);
    expect(checkOccupancy(next.project)).toBeUndefined();
    expect(next.project.clips.clip_a?.start).toBe(0);
    expect(next.project.clips.clip_b?.start).toBe(30); // overlaps A by 10, ends at 45
    expect(next.project.clips.clip_c?.start).toBe(45); // skipped to avoid triple-overlap with A (end 40)
    expect(next.project.clips.clip_d?.start).toBe(75); // overlaps C by 10
  });

  it('preserves non-zero start anchor and original gap on skipped pairs', () => {
    const base = setupTrackClips([
      ['clip_a', 20, 40],
      ['clip_b', 80, 10], // 20f original gap, too short for 10f
      ['clip_c', 110, 40], // 20f original gap
    ]);
    const tid = trackId(base.project, 'video');
    const plan = buildApplyTrackTransitionsCommands(base.project, {
      trackId: tid,
      kind: 'fade',
      frames: 10,
      idFactory: makeIdFactory('trn_g-'),
    });
    expect(plan.appliedCount).toBe(0);
    expect(plan.skippedCount).toBe(2);
    expect(plan.commands).toEqual([]);
  });

  it('handles tracks with 0 or 1 clips and rejects locked/missing tracks or invalid inputs', () => {
    const empty = projectWithVideo();
    const tid = trackId(empty.project, 'video');
    expect(
      buildApplyTrackTransitionsCommands(empty.project, { trackId: tid, kind: 'fade', frames: 6 }),
    ).toMatchObject({ commands: [], appliedCount: 0, skippedCount: 0 });

    const single = setupTrackClips([['clip_a', 10, 30]]);
    const singleTid = trackId(single.project, 'video');
    expect(
      buildApplyTrackTransitionsCommands(single.project, { trackId: singleTid, kind: 'fade', frames: 6 }),
    ).toMatchObject({ commands: [], appliedCount: 0, skippedCount: 0 });

    expect(() =>
      buildApplyTrackTransitionsCommands(single.project, {
        trackId: 'trk_missing',
        kind: 'fade',
        frames: 6,
      }),
    ).toThrow('not found');
    expect(() =>
      buildApplyTrackTransitionsCommands(single.project, { trackId: singleTid, kind: 'fade', frames: 1 }),
    ).toThrow('Invalid transition frames');

    const locked = apply(single, [{ op: 'track.update', id: singleTid, locked: true }]);
    expect(() =>
      buildApplyTrackTransitionsCommands(locked.project, { trackId: singleTid, kind: 'fade', frames: 6 }),
    ).toThrow('locked');

    const two = setupTrackClips([
      ['clip_a', 0, 30],
      ['clip_b', 30, 30],
      ['clip_c', 60, 30],
    ]);
    expect(() =>
      buildApplyTrackTransitionsCommands(two.project, {
        trackId: trackId(two.project, 'video'),
        kind: 'fade',
        frames: 6,
        idFactory: () => 'trn_dup',
      }),
    ).toThrow('Duplicate transition id');
  });
});

describe('buildStripTrackTransitionsCommands', () => {
  it('removes transitions and repacks clips into zero-gap hard cuts with clips.concat', () => {
    const base = setupTrackClips([
      ['clip_a', 10, 40],
      ['clip_b', 50, 40],
      ['clip_c', 90, 40],
      ['clip_d', 150, 40], // 20f gap before clip_d
    ]);
    const tid = trackId(base.project, 'video');
    const withTransitions = apply(
      base,
      buildApplyTrackTransitionsCommands(base.project, {
        trackId: tid,
        kind: 'wave',
        frames: 8,
        idFactory: makeIdFactory('trn_w-'),
      }).commands,
    );
    expect(Object.keys(withTransitions.project.transitions)).toHaveLength(3);

    const stripPlan = buildStripTrackTransitionsCommands(withTransitions.project, {
      trackId: tid,
      repackHardCuts: true,
    });
    expect(stripPlan.appliedCount).toBe(3);
    expect(stripPlan.skippedCount).toBe(0);
    expect(stripPlan.commands.filter((c) => c.op === 'transition.remove')).toHaveLength(3);
    expect(stripPlan.commands.some((c) => c.op === 'clips.concat')).toBe(true);

    const stripped = apply(withTransitions, stripPlan.commands);
    expect(checkOccupancy(stripped.project)).toBeUndefined();
    expect(stripped.project.transitions).toEqual({});
    expect(stripped.project.clips.clip_a?.start).toBe(10);
    expect(stripped.project.clips.clip_b?.start).toBe(50);
    expect(stripped.project.clips.clip_c?.start).toBe(90);
    expect(stripped.project.clips.clip_d?.start).toBe(130); // zero gap!

    const back = undo(stripped, {
      projectId: stripped.project.id,
      expectedRevision: stripped.project.revision,
      requestId: 'req_undo-strip-repack',
    });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(content(back.value.state.project)).toEqual(content(withTransitions.project));
  });

  it('removes transitions without repacking while resolving overlaps and preserving gaps', () => {
    const base = projectWithVideo();
    const tid = trackId(base.project, 'video');
    const withOne = apply(base, [
      { op: 'clip.add', clip: videoClip(base.project, 'clip_a', 0, 40) },
      { op: 'clip.add', clip: videoClip(base.project, 'clip_b', 30, 40) }, // overlaps A by 10
      { op: 'clip.add', clip: videoClip(base.project, 'clip_c', 100, 40) }, // 30f intentional gap after B
      {
        op: 'transition.set',
        transition: { id: 'trn_one', kind: 'fade', left: 'clip_a', right: 'clip_b', frames: 10 },
      },
    ]);

    const stripPlan = buildStripTrackTransitionsCommands(withOne.project, { trackId: tid });
    expect(stripPlan.appliedCount).toBe(1);
    expect(stripPlan.commands.some((c) => c.op === 'clips.concat')).toBe(false);

    const stripped = apply(withOne, stripPlan.commands);
    expect(checkOccupancy(stripped.project)).toBeUndefined();
    expect(stripped.project.transitions).toEqual({});
    expect(stripped.project.clips.clip_a?.start).toBe(0);
    expect(stripped.project.clips.clip_b?.start).toBe(40); // overlap resolved
    expect(stripped.project.clips.clip_c?.start).toBe(100); // intentional gap preserved
  });
});
