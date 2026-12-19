// M2 locked acceptance: the command layer (trim, split, move, concat, undo/redo, stale revisions, atomicity).
import { type Batch, commit, type ProjectState, redo, undo } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  apply,
  content,
  expectError,
  projectWithVideo,
  rid,
  titleClip,
  trackId,
  tryApply,
  USER,
  videoClip,
} from '../helpers';

describe('M2 commands', () => {
  it('adds clips and increments the revision once per batch', () => {
    let s = projectWithVideo();
    const r0 = s.project.revision;
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 60) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 60, 60, 100) },
    ]);
    expect(s.project.revision).toBe(r0 + 1);
    expect(Object.keys(s.project.clips).sort()).toEqual(['clip_a', 'clip_b']);
  });

  it('trims from the left keeping content in place (in shifts with start)', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 30, 100, 10) }]);
    s = apply(s, [{ op: 'clip.trim', id: 'clip_a', start: 40, length: 90 }]);
    const c = s.project.clips.clip_a;
    expect(c).toMatchObject({ start: 40, length: 90, in: 20 });
  });

  it('rejects a trim beyond the source media', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 50, 250) }]);
    expectError(tryApply(s, [{ op: 'clip.trim', id: 'clip_a', start: 0, length: 80 }]), 'OUT_OF_RANGE');
  });

  it('splits at an interior frame; the right piece continues the source', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 10, 100, 5) }]);
    s = apply(s, [{ op: 'clip.split', id: 'clip_a', at: 50, rightId: 'clip_r' }]);
    expect(s.project.clips.clip_a).toMatchObject({ start: 10, length: 40, in: 5 });
    expect(s.project.clips.clip_r).toMatchObject({ start: 50, length: 60, in: 45, assetId: 'ast_v1' });
    expectError(tryApply(s, [{ op: 'clip.split', id: 'clip_a', at: 10, rightId: 'clip_x' }]), 'OUT_OF_RANGE');
  });

  it('keeps a split title animating continuously (design duration kept, in advanced)', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: titleClip(s.project, 'clip_t', 0, 100) }]);
    s = apply(s, [{ op: 'clip.split', id: 'clip_t', at: 40, rightId: 'clip_t2' }]);
    s = apply(s, [{ op: 'clip.split', id: 'clip_t2', at: 55, rightId: 'clip_t3' }]);
    const [a, b, c] = ['clip_t', 'clip_t2', 'clip_t3'].map((id) => s.project.clips[id]);
    expect(a).toMatchObject({ in: 0, length: 40, designDurationInFrames: 100 });
    expect(b).toMatchObject({ in: 40, length: 15, designDurationInFrames: 100 });
    expect(c).toMatchObject({ in: 55, length: 45, designDurationInFrames: 100 });
    // Moving a piece keeps its source window.
    s = apply(s, [{ op: 'clip.move', id: 'clip_t3', trackId: trackId(s.project, 'overlay'), start: 200 }]);
    expect(s.project.clips.clip_t3).toMatchObject({ start: 200, in: 55, length: 45 });
  });

  it('moves between compatible tracks and rejects incompatible ones', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) }]);
    s = apply(s, [{ op: 'clip.move', id: 'clip_a', trackId: trackId(s.project, 'overlay'), start: 15 }]);
    expect(s.project.clips.clip_a).toMatchObject({ trackId: trackId(s.project, 'overlay'), start: 15 });
    expectError(
      tryApply(s, [{ op: 'clip.move', id: 'clip_a', trackId: trackId(s.project, 'audio'), start: 0 }]),
      'TRACK_MISMATCH',
    );
  });

  it('rejects overlap on a track, but allows a swap inside one batch', () => {
    let s = projectWithVideo();
    const v = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 30, 30) },
    ]);
    expectError(tryApply(s, [{ op: 'clip.move', id: 'clip_b', trackId: v, start: 20 }]), 'OVERLAP');
    s = apply(s, [
      { op: 'clip.move', id: 'clip_a', trackId: v, start: 30 },
      { op: 'clip.move', id: 'clip_b', trackId: v, start: 0 },
    ]);
    expect(s.project.clips.clip_a?.start).toBe(30);
    expect(s.project.clips.clip_b?.start).toBe(0);
  });

  it('concatenates selected clips end to end in the given order and leaves others alone', () => {
    let s = projectWithVideo();
    const v = trackId(s.project, 'video');
    s = apply(s, [
      { op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 20) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_b', 50, 30, 40) },
      { op: 'clip.add', clip: videoClip(s.project, 'clip_c', 120, 10) },
      { op: 'clip.add', clip: titleClip(s.project, 'clip_o', 500, 60) },
    ]);
    s = apply(s, [{ op: 'clips.concat', ids: ['clip_c', 'clip_a', 'clip_b'], trackId: v, start: 0 }]);
    expect(s.project.clips.clip_c).toMatchObject({ start: 0, length: 10 });
    expect(s.project.clips.clip_a).toMatchObject({ start: 10, length: 20 });
    expect(s.project.clips.clip_b).toMatchObject({ start: 30, length: 30, in: 40 });
    expect(s.project.clips.clip_o).toMatchObject({ start: 500 });
  });

  it('is all or nothing: a failing command leaves the project unchanged and names its index', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) }]);
    const before = s.project;
    const res = tryApply(s, [
      { op: 'clip.move', id: 'clip_a', trackId: trackId(s.project, 'video'), start: 100 },
      { op: 'clip.remove', id: 'clip_missing' },
    ]);
    expectError(res, 'NOT_FOUND');
    if (!res.ok) expect(res.error.commandIndex).toBe(1);
    expect(s.project).toBe(before);
    expect(s.project.clips.clip_a?.start).toBe(0);
  });

  it('rejects a stale batch with a clear message naming both revisions', () => {
    let s = projectWithVideo();
    const stale = s.project.revision;
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) }]);
    const res = tryApply(s, [{ op: 'clip.remove', id: 'clip_a' }], {}, stale);
    expectError(res, 'STALE_REVISION');
    if (!res.ok) {
      expect(res.error.expected).toBe(stale);
      expect(res.error.actual).toBe(s.project.revision);
      expect(res.error.message).toContain(String(stale));
      expect(res.error.message).toContain(String(s.project.revision));
    }
  });

  it('undoes and redoes as new revisions; a new edit clears redo', () => {
    let s = projectWithVideo();
    s = apply(s, [{ op: 'clip.add', clip: videoClip(s.project, 'clip_a', 0, 30) }]);
    const afterAdd = content(s.project);
    s = apply(s, [{ op: 'clip.trim', id: 'clip_a', start: 0, length: 20 }]);
    const afterTrim = content(s.project);
    const rev = s.project.revision;

    const u = undo(s, { projectId: s.project.id, expectedRevision: rev, requestId: rid() });
    expect(u.ok).toBe(true);
    if (!u.ok) return;
    s = u.value.state;
    expect(s.project.revision).toBe(rev + 1);
    expect(content(s.project)).toEqual(afterAdd);

    const r = redo(s, { projectId: s.project.id, expectedRevision: s.project.revision, requestId: rid() });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.value.state;
    expect(s.project.revision).toBe(rev + 2);
    expect(content(s.project)).toEqual(afterTrim);

    const u2 = undo(s, { projectId: s.project.id, expectedRevision: s.project.revision, requestId: rid() });
    if (!u2.ok) throw new Error('undo failed');
    s = apply(u2.value.state, [{ op: 'project.rename', name: 'Renamed' }]);
    const r2 = redo(s, { projectId: s.project.id, expectedRevision: s.project.revision, requestId: rid() });
    expectError(r2, 'NOTHING_TO_REDO');
  });

  it('is idempotent per request id and rejects a reused id with another payload', () => {
    const s = projectWithVideo();
    const batch = {
      projectId: s.project.id,
      expectedRevision: s.project.revision,
      requestId: rid(),
      commands: [{ op: 'project.rename' as const, name: 'Once' }],
    };
    const first = commitOrThrow(s, batch);
    const again = commitOrThrow(first.state, batch);
    expect(again.state.project.revision).toBe(first.state.project.revision);
    expect(again.receipt.revision).toBe(first.receipt.revision);
    const res = tryCommit(first.state, { ...batch, commands: [{ op: 'project.rename', name: 'Other' }] });
    expectError(res, 'REQUEST_ID_REUSED');
  });
});

function tryCommit(s: ProjectState, b: Batch) {
  return commit(s, b, USER);
}
function commitOrThrow(s: ProjectState, b: Batch) {
  const r = tryCommit(s, b);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}
