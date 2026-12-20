import { describe, expect, it } from 'vitest';
import {
  buildAudioFadeCommands,
  buildAutoDuckCommands,
  buildSoloTrackCommands,
  isTrackSoloed,
} from './audioMix';
import { CommandSchema } from './commands';
import type { MediaClip, Project } from './model';
import { channelValueAt } from './time';
import { commit, createProject, initialState, undo } from './writer';

const SHA = '0'.repeat(64);

function makeAudioFixture(): {
  project: Project;
  musicTrackId: string;
  voiceTrackId: string;
  sfxTrackId: string;
  musicClipId: string;
} {
  const base = createProject({ name: 'Mix Fixture', preset: '16:9', id: 'prj_mix' });
  const musicTrackId = base.tracks.find((t) => t.kind === 'audio')?.id ?? 'trk_music';
  const voiceTrackId = 'trk_voice';
  const sfxTrackId = 'trk_sfx';
  const musicClipId = 'clip_music';

  const state = initialState(base);
  const setup = commit(
    state,
    {
      projectId: base.id,
      expectedRevision: 0,
      requestId: 'req_setup',
      commands: [
        { op: 'track.add', id: voiceTrackId, kind: 'audio', name: 'Voice' },
        { op: 'track.add', id: sfxTrackId, kind: 'audio', name: 'SFX' },
        {
          op: 'asset.register',
          asset: {
            id: 'ast_music',
            name: 'bed.wav',
            sha256: SHA,
            mime: 'audio/wav',
            kind: 'audio',
            length: 600,
          },
        },
        {
          op: 'asset.register',
          asset: {
            id: 'ast_voice',
            name: 'vo.wav',
            sha256: SHA,
            mime: 'audio/wav',
            kind: 'audio',
            length: 300,
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: musicClipId,
            trackId: musicTrackId,
            kind: 'audio',
            assetId: 'ast_music',
            start: 0,
            length: 300,
            in: 30,
            values: {},
            keys: {},
          },
        },
      ],
    },
    { kind: 'user' },
  );
  if (!setup.ok) throw new Error(setup.error.message);
  return { project: setup.value.state.project, musicTrackId, voiceTrackId, sfxTrackId, musicClipId };
}

function addVoiceClips(project: Project, voiceTrackId: string, ranges: Array<[number, number]>): Project {
  const commands = ranges.map(([start, length], idx) => ({
    op: 'clip.add' as const,
    clip: {
      id: `clip_vo${idx}`,
      trackId: voiceTrackId,
      kind: 'audio' as const,
      assetId: 'ast_voice',
      start,
      length,
      in: 0,
      values: {},
      keys: {},
    },
  }));
  const res = commit(
    initialState(project),
    { projectId: project.id, expectedRevision: project.revision, requestId: 'req_vo', commands },
    { kind: 'user' },
  );
  if (!res.ok) throw new Error(res.error.message);
  return res.value.state.project;
}

describe('buildAutoDuckCommands', () => {
  it('generates valid source-clock ducking ramps that commit and undo cleanly', () => {
    const f = makeAudioFixture();
    // Voice clip at timeline [60, 120) -> source frames on music (in: 30) are [90, 149].
    const project = addVoiceClips(f.project, f.voiceTrackId, [[60, 60]]);
    const commands = buildAutoDuckCommands(project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
    });

    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) expect(CommandSchema.safeParse(cmd).success).toBe(true);

    expect(commands).toEqual([
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 82, value: 1, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 90, value: 0.25, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 149, value: 0.25, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 161, value: 1, ease: 'linear' } },
    ]);

    const state0 = initialState(project);
    const applied = commit(
      state0,
      { projectId: project.id, expectedRevision: project.revision, requestId: 'req_duck', commands },
      { kind: 'user' },
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const music = applied.value.state.project.clips[f.musicClipId] as MediaClip;
    expect(channelValueAt(music, 'volume', 70)).toBe(1);
    expect(channelValueAt(music, 'volume', 90)).toBe(0.25);
    expect(channelValueAt(music, 'volume', 120)).toBe(0.25);
    expect(channelValueAt(music, 'volume', 149)).toBe(0.25);
    expect(channelValueAt(music, 'volume', 161)).toBe(1);
    expect(channelValueAt(music, 'volume', 200)).toBe(1);

    const undone = undo(applied.value.state, {
      projectId: project.id,
      expectedRevision: applied.value.state.project.revision,
      requestId: 'req_undo',
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.state.project.clips[f.musicClipId]?.keys.volume).toBeUndefined();
  });

  it('merges adjacent voice clips within release + attack without colliding timestamps', () => {
    const f = makeAudioFixture();
    // Clip 1: [50, 90) (last 89), Clip 2: [100, 140) (gap 10 < 12 + 8), Clip 3: [200, 230) (far away).
    const project = addVoiceClips(f.project, f.voiceTrackId, [
      [50, 40],
      [100, 40],
      [200, 30],
    ]);
    const commands = buildAutoDuckCommands(project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
      duckLevel: 0.2,
      normalLevel: 0.9,
      attackFrames: 8,
      releaseFrames: 12,
    });

    const ats = commands.map((c) => (c.op === 'key.set' ? c.key.at : -1));
    expect(ats).toEqual([72, 80, 169, 181, 222, 230, 259, 271]);
    // Strictly increasing timestamps.
    for (let i = 1; i < ats.length; i++) {
      const prev = ats[i - 1];
      expect(prev).toBeDefined();
      expect(ats[i]).toBeGreaterThan(prev ?? -1);
    }

    const applied = commit(
      initialState(project),
      { projectId: project.id, expectedRevision: project.revision, requestId: 'req_adj', commands },
      { kind: 'user' },
    );
    expect(applied.ok).toBe(true);
  });

  it('handles voice clips meeting at exact release + attack boundary with one shared peak key', () => {
    const f = makeAudioFixture();
    // Clip 1 ends at last=59 -> releaseEnd = 59 + 12 = 71.
    // Clip 2 starts at 79 -> attackStart = 79 - 8 = 71.
    const project = addVoiceClips(f.project, f.voiceTrackId, [
      [20, 40],
      [79, 21],
    ]);
    const commands = buildAutoDuckCommands(project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
    });
    const keys = commands.flatMap((c) => (c.op === 'key.set' ? [c.key] : []));
    expect(keys.map((k) => [k.at, k.value])).toEqual([
      [42, 1],
      [50, 0.25],
      [89, 0.25],
      [101, 1],
      [109, 0.25],
      [129, 0.25],
      [141, 1],
    ]);
  });

  it('handles zero attack/release and clamps ramps at music clip boundaries', () => {
    const f = makeAudioFixture();
    const project = addVoiceClips(f.project, f.voiceTrackId, [
      [0, 30],
      [30, 20],
      [51, 10],
      [280, 40],
    ]);
    const commands = buildAutoDuckCommands(project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
      attackFrames: 0,
      releaseFrames: 0,
    });
    const ats = commands.map((c) => (c.op === 'key.set' ? c.key.at : -1));
    for (let i = 1; i < ats.length; i++) {
      const prev = ats[i - 1];
      expect(prev).toBeDefined();
      expect(ats[i]).toBeGreaterThan(prev ?? -1);
    }
    expect(ats[0]).toBe(30); // clip.in
    expect(ats.at(-1)).toBe(329); // clip.in + clip.length - 1

    const applied = commit(
      initialState(project),
      { projectId: project.id, expectedRevision: project.revision, requestId: 'req_zero', commands },
      { kind: 'user' },
    );
    expect(applied.ok).toBe(true);

    // Also verify overlapping voice clips merge cleanly without colliding timestamps.
    const overlapped: Project = {
      ...f.project,
      clips: {
        ...f.project.clips,
        clip_ov1: {
          id: 'clip_ov1',
          trackId: f.voiceTrackId,
          kind: 'audio',
          assetId: 'ast_voice',
          start: 40,
          length: 40,
          in: 0,
          values: {},
          keys: {},
        },
        clip_ov2: {
          id: 'clip_ov2',
          trackId: f.voiceTrackId,
          kind: 'audio',
          assetId: 'ast_voice',
          start: 60,
          length: 40,
          in: 0,
          values: {},
          keys: {},
        },
      },
    };
    const ovCmds = buildAutoDuckCommands(overlapped, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
      attackFrames: 0,
      releaseFrames: 0,
    });
    const ovAts = ovCmds.map((c) => (c.op === 'key.set' ? c.key.at : -1));
    expect(ovAts).toEqual([69, 70, 129, 130]);
  });

  it('interpolates attack/release when voice starts inside attack or ends inside release window', () => {
    const f = makeAudioFixture();
    // Music [0, 300), in=30. Voice [4, 6) -> attackStart=-4 (<0), ratio=4/8=0.5 -> 0.625 at source 30.
    // Voice [295, 299) (last 298) -> releaseEnd=310 (>299), ratio=1/12 at source 329.
    const project = addVoiceClips(f.project, f.voiceTrackId, [
      [4, 2],
      [295, 4],
    ]);
    const commands = buildAutoDuckCommands(project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
      duckLevel: 0.25,
      normalLevel: 1,
      attackFrames: 8,
      releaseFrames: 12,
    });
    const keys = commands.flatMap((c) => (c.op === 'key.set' ? [c.key] : []));
    expect(keys[0]?.at).toBe(30);
    expect(keys[0]?.value).toBeCloseTo(0.625);
    expect(keys.at(-1)?.at).toBe(329);
    expect(keys.at(-1)?.value).toBeCloseTo(0.25 + 0.75 * (1 / 12));
  });

  it('replaces existing volume keys when re-applied and returns [] for invalid or non-overlapping inputs', () => {
    const f = makeAudioFixture();
    const noOverlap = addVoiceClips(f.project, f.voiceTrackId, [[400, 30]]);
    expect(
      buildAutoDuckCommands(noOverlap, { musicClipId: f.musicClipId, voiceTrackId: f.voiceTrackId }),
    ).toEqual([]);
    expect(
      buildAutoDuckCommands(f.project, { musicClipId: f.musicClipId, voiceTrackId: f.musicTrackId }),
    ).toEqual([]);
    expect(
      buildAutoDuckCommands(f.project, { musicClipId: 'clip_missing', voiceTrackId: f.voiceTrackId }),
    ).toEqual([]);

    const withVoice = addVoiceClips(f.project, f.voiceTrackId, [[60, 60]]);
    const first = buildAutoDuckCommands(withVoice, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
    });
    const applied = commit(
      initialState(withVoice),
      { projectId: withVoice.id, expectedRevision: withVoice.revision, requestId: 'req_d1', commands: first },
      { kind: 'user' },
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const second = buildAutoDuckCommands(applied.value.state.project, {
      musicClipId: f.musicClipId,
      voiceTrackId: f.voiceTrackId,
      duckLevel: 0.1,
    });
    expect(second.filter((c) => c.op === 'key.remove')).toHaveLength(4);
    expect(second.filter((c) => c.op === 'key.set')).toHaveLength(4);

    const applied2 = commit(
      applied.value.state,
      {
        projectId: withVoice.id,
        expectedRevision: applied.value.state.project.revision,
        requestId: 'req_d2',
        commands: second,
      },
      { kind: 'user' },
    );
    expect(applied2.ok).toBe(true);
  });
});

describe('buildAudioFadeCommands', () => {
  it('generates source-clock fade-in and fade-out keyframes that commit and undo cleanly', () => {
    const f = makeAudioFixture();
    const clip = f.project.clips[f.musicClipId] as MediaClip;
    const commands = buildAudioFadeCommands(clip, {
      fadeInFrames: 15,
      fadeOutFrames: 30,
      peakVolume: 0.8,
    });

    for (const cmd of commands) expect(CommandSchema.safeParse(cmd).success).toBe(true);
    expect(commands).toEqual([
      { op: 'clip.value', id: f.musicClipId, channel: 'volume', value: 0.8 },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 30, value: 0, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 45, value: 0.8, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 299, value: 0.8, ease: 'linear' } },
      { op: 'key.set', id: f.musicClipId, channel: 'volume', key: { at: 329, value: 0, ease: 'linear' } },
    ]);

    const applied = commit(
      initialState(f.project),
      { projectId: f.project.id, expectedRevision: f.project.revision, requestId: 'req_fade', commands },
      { kind: 'user' },
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updated = applied.value.state.project.clips[f.musicClipId] as MediaClip;
    expect(channelValueAt(updated, 'volume', 30)).toBe(0);
    expect(channelValueAt(updated, 'volume', 45)).toBe(0.8);
    expect(channelValueAt(updated, 'volume', 329)).toBe(0);

    const undone = undo(applied.value.state, {
      projectId: f.project.id,
      expectedRevision: applied.value.state.project.revision,
      requestId: 'req_fade-undo',
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.state.project.clips[f.musicClipId]?.keys.volume).toBeUndefined();
  });

  it('clamps overlapping fades to avoid colliding timestamps and supports clearing fades', () => {
    const shortClip = {
      id: 'clip_short',
      in: 10,
      length: 31,
      values: { volume: 0.6 },
      keys: {
        volume: [
          { at: 10, value: 0, ease: 'linear' as const },
          { at: 20, value: 0.6, ease: 'linear' as const },
        ],
      },
    };
    const fades = buildAudioFadeCommands(shortClip, { fadeInFrames: 15, fadeOutFrames: 25 });
    const ats = fades.flatMap((c) => (c.op === 'key.set' ? [c.key.at] : []));
    expect(ats).toEqual([10, 25, 40]);

    const cleared = buildAudioFadeCommands(shortClip, { fadeInFrames: 0, fadeOutFrames: 0 });
    expect(cleared).toEqual([
      { op: 'key.remove', id: 'clip_short', channel: 'volume', at: 10 },
      { op: 'key.remove', id: 'clip_short', channel: 'volume', at: 20 },
    ]);
  });
});

describe('buildSoloTrackCommands', () => {
  it('solos and unsolos an audio track in single undoable batches', () => {
    const f = makeAudioFixture();
    expect(isTrackSoloed(f.project, f.voiceTrackId)).toBe(false);

    const soloCmds = buildSoloTrackCommands(f.project, f.voiceTrackId);
    for (const cmd of soloCmds) expect(CommandSchema.safeParse(cmd).success).toBe(true);
    expect(soloCmds).toEqual([
      { op: 'track.update', id: f.musicTrackId, muted: true },
      { op: 'track.update', id: f.sfxTrackId, muted: true },
    ]);

    const soloed = commit(
      initialState(f.project),
      {
        projectId: f.project.id,
        expectedRevision: f.project.revision,
        requestId: 'req_solo',
        commands: soloCmds,
      },
      { kind: 'user' },
    );
    expect(soloed.ok).toBe(true);
    if (!soloed.ok) return;

    const pSolo = soloed.value.state.project;
    expect(isTrackSoloed(pSolo, f.voiceTrackId)).toBe(true);
    expect(pSolo.tracks.find((t) => t.id === f.musicTrackId)?.muted).toBe(true);
    expect(pSolo.tracks.find((t) => t.id === f.voiceTrackId)?.muted).toBe(false);
    expect(pSolo.tracks.find((t) => t.id === f.sfxTrackId)?.muted).toBe(true);

    const unsoloCmds = buildSoloTrackCommands(pSolo, f.voiceTrackId);
    expect(unsoloCmds).toEqual([
      { op: 'track.update', id: f.musicTrackId, muted: false },
      { op: 'track.update', id: f.sfxTrackId, muted: false },
    ]);

    const unsoloed = commit(
      soloed.value.state,
      {
        projectId: pSolo.id,
        expectedRevision: pSolo.revision,
        requestId: 'req_unsolo',
        commands: unsoloCmds,
      },
      { kind: 'user' },
    );
    expect(unsoloed.ok).toBe(true);
    if (!unsoloed.ok) return;
    expect(isTrackSoloed(unsoloed.value.state.project, f.voiceTrackId)).toBe(false);

    const undone = undo(soloed.value.state, {
      projectId: f.project.id,
      expectedRevision: pSolo.revision,
      requestId: 'req_solo-undo',
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.state.project.tracks.every((t) => !t.muted)).toBe(true);
  });

  it('unmutes the target track when soloing a muted track and ignores non-audio tracks', () => {
    const f = makeAudioFixture();
    const muted = commit(
      initialState(f.project),
      {
        projectId: f.project.id,
        expectedRevision: f.project.revision,
        requestId: 'req_mute',
        commands: [{ op: 'track.update', id: f.voiceTrackId, muted: true }],
      },
      { kind: 'user' },
    );
    if (!muted.ok) throw new Error(muted.error.message);

    const cmds = buildSoloTrackCommands(muted.value.state.project, f.voiceTrackId);
    expect(cmds).toEqual([
      { op: 'track.update', id: f.voiceTrackId, muted: false },
      { op: 'track.update', id: f.musicTrackId, muted: true },
      { op: 'track.update', id: f.sfxTrackId, muted: true },
    ]);

    const videoTrackId = f.project.tracks.find((t) => t.kind === 'video')?.id ?? '';
    expect(buildSoloTrackCommands(f.project, videoTrackId)).toEqual([]);
  });
});
