import {
  type Asset,
  type Command,
  CommandSchema,
  createProject,
  MAX_FRAMES,
  type Project,
  simulate,
} from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import {
  buildInsertAssetCommand,
  countAssetsByKind,
  filterAssetSummaries,
  formatAssetDuration,
  formatAssetResolution,
  isSupportedMediaFile,
  summarizeProjectAssets,
} from './assetBinModel';

const SHA = 'a'.repeat(64);

function makeAsset(overrides: Partial<Asset> & Pick<Asset, 'id' | 'name' | 'kind'>): Asset {
  return {
    sha256: SHA,
    mime: overrides.kind === 'image' ? 'image/png' : overrides.kind === 'video' ? 'video/mp4' : 'audio/mpeg',
    length: overrides.kind === 'image' ? null : 90,
    ...overrides,
  };
}

function apply(base: Project, commands: Command[]): Project {
  const result = simulate(base, commands);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

describe('assetBinModel', () => {
  it('formats durations and resolutions cleanly', () => {
    expect(formatAssetDuration(null, 30)).toBeNull();
    expect(formatAssetDuration(1350, 30)).toBe('45.0s');
    expect(formatAssetDuration(75, 30)).toBe('2.5s');
    expect(formatAssetResolution(1920, 1080)).toBe('1920×1080');
    expect(formatAssetResolution(1920, undefined)).toBeNull();
    expect(formatAssetResolution(0, 1080)).toBeNull();
  });

  it('checks supported media files by MIME or extension fallback', () => {
    expect(isSupportedMediaFile({ name: 'cover.png', type: 'image/png' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'photo.JPG', type: '' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'poster.webp', type: '' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'clip.mp4', type: 'video/mp4' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'bed.mp3', type: '' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'sfx.wav', type: '' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'voice.m4a', type: '' })).toBe(true);
    expect(isSupportedMediaFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
    expect(isSupportedMediaFile({ name: 'report.pdf', type: 'application/pdf' })).toBe(false);
  });

  it('summarizes project assets with usage counts, metadata, and kind/name sorting', () => {
    const base = createProject({ name: 'Bin Test', preset: '16:9' });
    const imgB = makeAsset({ id: 'ast_img_b', name: 'zeta.png', kind: 'image', width: 800, height: 600 });
    const imgA = makeAsset({ id: 'ast_img_a', name: 'Alpha.webp', kind: 'image', width: 1280, height: 720 });
    const vid = makeAsset({
      id: 'ast_vid',
      name: 'intro.mp4',
      kind: 'video',
      length: 1350,
      width: 1920,
      height: 1080,
    });
    const aud = makeAsset({
      id: 'ast_aud',
      name: 'music.m4a',
      kind: 'audio',
      length: 300,
      mime: 'audio/mp4',
    });

    const videoTrack = base.tracks.find((t) => t.kind === 'video');
    const overlayTrack = base.tracks.find((t) => t.kind === 'overlay');
    if (!videoTrack || !overlayTrack) throw new Error('Expected default tracks');

    const project: Project = {
      ...base,
      assets: {
        [aud.id]: aud,
        [imgB.id]: imgB,
        [vid.id]: vid,
        [imgA.id]: imgA,
      },
      clips: {
        clip_2: {
          id: 'clip_2',
          kind: 'video',
          assetId: vid.id,
          trackId: videoTrack.id,
          start: 100,
          length: 90,
          in: 0,
          values: {},
          keys: {},
        },
        clip_1: {
          id: 'clip_1',
          kind: 'video',
          assetId: vid.id,
          trackId: videoTrack.id,
          start: 0,
          length: 90,
          in: 0,
          values: {},
          keys: {},
        },
        clip_motion: {
          id: 'clip_motion',
          kind: 'motion',
          component: { type: 'builtin', id: 'title' },
          props: {},
          designDurationInFrames: 90,
          trackId: overlayTrack.id,
          start: 0,
          length: 90,
          in: 0,
          values: {},
          keys: {},
        },
      },
    };

    const summaries = summarizeProjectAssets(project);
    expect(summaries.map((s) => s.asset.id)).toEqual(['ast_img_a', 'ast_img_b', 'ast_vid', 'ast_aud']);
    expect(summaries[0]).toMatchObject({
      kind: 'image',
      usageCount: 0,
      usedInClipIds: [],
      formattedDuration: null,
      resolutionLabel: '1280×720',
    });
    expect(summaries[2]).toMatchObject({
      kind: 'video',
      usageCount: 2,
      usedInClipIds: ['clip_1', 'clip_2'],
      formattedDuration: '45.0s',
      resolutionLabel: '1920×1080',
    });
    expect(summaries[3]).toMatchObject({
      kind: 'audio',
      usageCount: 0,
      formattedDuration: '10.0s',
      resolutionLabel: null,
    });

    expect(countAssetsByKind(summaries)).toEqual({ all: 4, image: 2, video: 1, audio: 1 });
    expect(filterAssetSummaries(summaries, { kind: 'video' }).map((s) => s.asset.id)).toEqual(['ast_vid']);
    expect(filterAssetSummaries(summaries, { query: '  1920×1080 ' }).map((s) => s.asset.id)).toEqual([
      'ast_vid',
    ]);
    expect(filterAssetSummaries(summaries, { query: 'music' }).map((s) => s.asset.id)).toEqual(['ast_aud']);
    expect(filterAssetSummaries(summaries, { kind: 'audio', query: 'alpha' })).toEqual([]);
  });

  it('builds validated clip.add commands for image, video, and audio at playhead', () => {
    const base = createProject({ name: 'Insert Test', preset: '16:9' });
    const img = makeAsset({ id: 'ast_img', name: 'card.png', kind: 'image' });
    const aud = makeAsset({ id: 'ast_aud', name: 'bed.wav', kind: 'audio', length: 120, mime: 'audio/wav' });
    const project: Project = { ...base, assets: { [img.id]: img, [aud.id]: aud } };

    const imgCmds = buildInsertAssetCommand(project, img, 42.9);
    expect(imgCmds).toHaveLength(1);
    expect(CommandSchema.parse(imgCmds[0])).toEqual(imgCmds[0]);
    expect(imgCmds[0]).toMatchObject({
      op: 'clip.add',
      clip: {
        kind: 'image',
        assetId: img.id,
        trackId: base.tracks[0]?.id,
        start: 42,
        length: 150,
      },
    });
    expect(apply(project, imgCmds)).toBeTruthy();

    const audCmds = buildInsertAssetCommand(project, aud, -10);
    expect(audCmds).toHaveLength(1);
    expect(audCmds[0]).toMatchObject({
      op: 'clip.add',
      clip: {
        kind: 'audio',
        assetId: aud.id,
        trackId: base.tracks[2]?.id,
        start: 0,
        length: 120,
      },
    });
    expect(apply(project, audCmds)).toBeTruthy();
  });

  it('uses an unlocked free overlay track before advancing an occupied video track', () => {
    const base = createProject({ name: 'Overlay Slot', preset: '16:9' });
    const vid = makeAsset({ id: 'ast_vid', name: 'broll.mp4', kind: 'video', length: 60 });
    const existingVid = makeAsset({ id: 'ast_vidbg', name: 'bg.mp4', kind: 'video', length: 120 });
    const videoTrack = base.tracks.find((t) => t.kind === 'video');
    const overlayTrack = base.tracks.find((t) => t.kind === 'overlay');
    if (!videoTrack || !overlayTrack) throw new Error('Expected default tracks');

    const occupied = apply({ ...base, assets: { [vid.id]: vid, [existingVid.id]: existingVid } }, [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_existing',
          kind: 'video',
          assetId: existingVid.id,
          trackId: videoTrack.id,
          start: 0,
          length: 100,
          in: 0,
          values: {},
          keys: {},
        },
      },
    ]);

    const cmds = buildInsertAssetCommand(occupied, vid, 20);
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({
      op: 'clip.add',
      clip: { trackId: overlayTrack.id, start: 20, length: 60 },
    });
    expect(apply(occupied, cmds)).toBeTruthy();
  });

  it('advances past occupied spans when all compatible tracks are busy', () => {
    const base = createProject({ name: 'Advance Slot', preset: '16:9' });
    const vid = makeAsset({ id: 'ast_vid', name: 'clip.mp4', kind: 'video', length: 60 });
    const longVid = makeAsset({ id: 'ast_vidlong', name: 'long.mp4', kind: 'video', length: 150 });
    const videoTrack = base.tracks.find((t) => t.kind === 'video');
    const overlayTrack = base.tracks.find((t) => t.kind === 'overlay');
    if (!videoTrack || !overlayTrack) throw new Error('Expected default tracks');

    const occupied = apply({ ...base, assets: { [vid.id]: vid, [longVid.id]: longVid } }, [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_v',
          kind: 'video',
          assetId: longVid.id,
          trackId: videoTrack.id,
          start: 0,
          length: 120,
          in: 0,
          values: {},
          keys: {},
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_o',
          kind: 'video',
          assetId: longVid.id,
          trackId: overlayTrack.id,
          start: 0,
          length: 80,
          in: 0,
          values: {},
          keys: {},
        },
      },
    ]);

    const cmds = buildInsertAssetCommand(occupied, vid, 30);
    expect(cmds[0]).toMatchObject({
      op: 'clip.add',
      clip: { trackId: overlayTrack.id, start: 80, length: 60 },
    });
    expect(apply(occupied, cmds)).toBeTruthy();
  });

  it('creates a compatible track via track.add when existing tracks are locked', () => {
    const base = createProject({ name: 'Locked Track', preset: '16:9' });
    const aud = makeAsset({ id: 'ast_aud', name: 'vo.mp3', kind: 'audio', length: 90 });
    const audioTrack = base.tracks.find((t) => t.kind === 'audio');
    if (!audioTrack) throw new Error('Expected audio track');

    const locked = apply({ ...base, assets: { [aud.id]: aud } }, [
      { op: 'track.update', id: audioTrack.id, locked: true },
    ]);

    const cmds = buildInsertAssetCommand(locked, aud, 50);
    expect(cmds).toHaveLength(2);
    expect(cmds[0]).toMatchObject({ op: 'track.add', kind: 'audio' });
    const newTrackId = cmds[0]?.op === 'track.add' ? cmds[0].id : '';
    expect(cmds[1]).toMatchObject({
      op: 'clip.add',
      clip: { trackId: newTrackId, start: 50, length: 90, assetId: aud.id },
    });
    expect(apply(locked, cmds)).toBeTruthy();
  });

  it('rejects inserting beyond MAX_FRAMES', () => {
    const base = createProject({ name: 'Too Late', preset: '16:9' });
    const vid = makeAsset({ id: 'ast_vid', name: 'long.mp4', kind: 'video', length: 120 });
    const project: Project = { ...base, assets: { [vid.id]: vid } };

    expect(() => buildInsertAssetCommand(project, vid, MAX_FRAMES - 10)).toThrow(
      'Move the playhead earlier to fit this clip.',
    );
  });
});
