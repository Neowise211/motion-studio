import {
  type AnyCommand,
  type Command,
  CommandSchema,
  createProject,
  PresetSchema,
  type Project,
  simulate,
} from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import launch from '../../../../samples/launch.json';
import reel from '../../../../samples/reel.json';
import {
  buildReorderScenesCommands,
  canReorderScenes,
  extractScenes,
  formatSceneTimecode,
  moveSceneOrder,
  summarizePacing,
} from './storyboardModel';

function makeProject(sample: { name: string; preset: string; commands: unknown[] }): Project {
  const base = createProject({ name: sample.name, preset: PresetSchema.parse(sample.preset) });
  const commands = CommandSchema.array().parse(sample.commands);
  const result = simulate(base, commands);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.project;
}

describe('storyboardModel', () => {
  it('extracts scenes from the launch sample with markers, labels, and colors', () => {
    const project = makeProject(launch);
    const scenes = extractScenes(project);

    expect(scenes).toHaveLength(3);
    expect(scenes[0]).toMatchObject({
      index: 0,
      label: 'First light',
      start: 0,
      length: 90,
      durationSec: 3,
      midFrame: 45,
      primaryClipId: 'clip_launch1',
      bgColor: '#142241',
      hasTransitionIn: false,
      hasCameraMove: false,
      hasMotion: true,
      longStaticWarning: false,
    });
    expect(scenes[1]).toMatchObject({
      index: 1,
      label: 'Aurora',
      start: 90,
      length: 75,
      durationSec: 2.5,
      midFrame: 127,
      primaryClipId: 'clip_launch2',
    });
    expect(scenes[2]).toMatchObject({
      index: 2,
      label: 'Call to action',
      start: 165,
      length: 90,
      durationSec: 3,
      midFrame: 210,
      primaryClipId: 'clip_launch3',
    });
    expect(canReorderScenes(project, scenes)).toBe(true);
  });

  it('extracts scenes from the reel sample', () => {
    const project = makeProject(reel);
    const scenes = extractScenes(project);

    expect(scenes).toHaveLength(3);
    expect(scenes.map((s) => s.label)).toEqual(['After dark', 'steps', 'Daybreak']);
    expect(scenes.map((s) => s.bgColor)).toEqual(['#301c45', '#301c45', '#ffc787']);
  });

  it('returns an empty list for an empty project', () => {
    const project = createProject({ name: 'Empty', preset: '16:9' });
    expect(extractScenes(project)).toEqual([]);
    expect(summarizePacing([])).toMatchObject({
      totalScenes: 0,
      totalDurationSec: 0,
      avgDurationSec: 0,
      shortest: null,
      longest: null,
      longStaticCount: 0,
    });
  });

  it('segments by markers when a single background spans the timeline', () => {
    const base = createProject({ name: 'Marker driven', preset: '16:9' });
    const commands: Command[] = [
      { op: 'track.add', id: 'trk_bg', kind: 'video', name: 'BG' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_bg',
          kind: 'motion',
          trackId: 'trk_bg',
          start: 0,
          length: 300,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'template', id: 'background' },
          props: { mode: 'solid', color: '#0b1020' },
          designDurationInFrames: 300,
        },
      },
      { op: 'marker.set', id: 'mrk_1', at: 0, label: 'Hook' },
      { op: 'marker.set', id: 'mrk_2', at: 90, label: 'Problem' },
      { op: 'marker.set', id: 'mrk_3', at: 210, label: 'CTA' },
    ];
    const result = simulate(base, commands);
    if (!result.ok) throw new Error(result.error.message);

    const scenes = extractScenes(result.value.project);
    expect(scenes).toHaveLength(3);
    expect(scenes.map((s) => [s.label, s.start, s.length])).toEqual([
      ['Hook', 0, 90],
      ['Problem', 90, 120],
      ['CTA', 210, 90],
    ]);
    expect(scenes.every((s) => s.bgColor === '#0b1020')).toBe(true);
    expect(canReorderScenes(result.value.project, scenes)).toBe(false);
  });

  it('detects camera, UI, audio, transition, and long static warnings', () => {
    const base = createProject({ name: 'Rich', preset: '16:9' });
    const [videoTrack, overlayTrack, audioTrack] = base.tracks;
    if (!videoTrack || !overlayTrack || !audioTrack) throw new Error('Missing default tracks');
    const commands: AnyCommand[] = [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_s1',
          kind: 'motion',
          trackId: videoTrack.id,
          start: 0,
          length: 180,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'builtin', id: 'title' },
          props: { text: 'Slow intro' },
          designDurationInFrames: 180,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_s2',
          kind: 'motion',
          trackId: videoTrack.id,
          start: 165,
          length: 120,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'template', id: 'typeText' },
          props: { text: 'Typed headline' },
          designDurationInFrames: 120,
        },
      },
      {
        op: 'transition.set',
        transition: {
          id: 'trn_1',
          left: 'clip_s1',
          right: 'clip_s2',
          frames: 15,
          kind: 'fade',
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_cam',
          kind: 'motion',
          trackId: overlayTrack.id,
          start: 165,
          length: 120,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'template', id: 'camera' },
          props: {},
          designDurationInFrames: 120,
        },
      },
      {
        op: 'track.add',
        id: 'trk_ui',
        kind: 'overlay',
        name: 'UI',
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_ui',
          kind: 'motion',
          trackId: 'trk_ui',
          start: 165,
          length: 120,
          in: 0,
          values: {},
          keys: {},
          component: { type: 'template', id: 'appWindow' },
          props: {},
          designDurationInFrames: 120,
        },
      },
      {
        op: 'asset.register',
        asset: {
          id: 'ast_vo',
          name: 'vo.mp3',
          sha256: 'a'.repeat(64),
          mime: 'audio/mpeg',
          kind: 'audio',
          length: 120,
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_aud',
          kind: 'audio',
          trackId: audioTrack.id,
          start: 170,
          length: 90,
          in: 0,
          values: {},
          keys: {},
          assetId: 'ast_vo',
        },
      },
    ];
    const result = simulate(base, commands);
    if (!result.ok) throw new Error(result.error.message);

    const scenes = extractScenes(result.value.project);
    expect(scenes).toHaveLength(2);
    expect(scenes[0]?.longStaticWarning).toBe(true);
    expect(scenes[0]?.hasTransitionIn).toBe(false);
    expect(scenes[1]).toMatchObject({
      label: 'Typed headline',
      hasTransitionIn: true,
      hasCameraMove: true,
      hasUi: true,
      hasAudio: true,
      longStaticWarning: false,
    });
  });

  it('builds valid clips.concat commands to reorder scenes', () => {
    const project = makeProject(launch);
    const scenes = extractScenes(project);
    const ordered = moveSceneOrder(
      scenes.map((s) => s.primaryClipId as string),
      2,
      0,
    );
    expect(ordered).toEqual(['clip_launch3', 'clip_launch1', 'clip_launch2']);

    const commands = buildReorderScenesCommands(project, ordered);
    expect(commands).toEqual([
      {
        op: 'clips.concat',
        ids: ['clip_launch3', 'clip_launch1', 'clip_launch2'],
        trackId: 'trk_motion',
        start: 0,
      },
    ]);

    const applied = simulate(project, commands);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.value.project.clips.clip_launch3?.start).toBe(0);
    expect(applied.value.project.clips.clip_launch1?.start).toBe(90);
    expect(applied.value.project.clips.clip_launch2?.start).toBe(180);
  });

  it('rejects duplicate ids or locked tracks when building reorder commands', () => {
    const project = makeProject(launch);
    expect(buildReorderScenesCommands(project, ['clip_launch1', 'clip_launch1'])).toEqual([]);
    expect(buildReorderScenesCommands(project, ['clip_missing'])).toEqual([]);

    const locked = simulate(project, [{ op: 'track.update', id: 'trk_motion', locked: true }]);
    if (!locked.ok) throw new Error(locked.error.message);
    const scenes = extractScenes(locked.value.project);
    expect(canReorderScenes(locked.value.project, scenes)).toBe(false);
    expect(buildReorderScenesCommands(locked.value.project, ['clip_launch2', 'clip_launch1'])).toEqual([]);
  });

  it('formats timecodes and summarizes pacing cleanly', () => {
    expect(formatSceneTimecode(0)).toBe('00:00.0');
    expect(formatSceneTimecode(60)).toBe('00:02.0');
    expect(formatSceneTimecode(195)).toBe('00:06.5');
    expect(formatSceneTimecode(1875)).toBe('01:02.5');

    const project = makeProject(launch);
    const summary = summarizePacing(extractScenes(project));
    expect(summary).toEqual({
      totalScenes: 3,
      totalDurationSec: 8.5,
      avgDurationSec: 2.8,
      shortest: { index: 1, label: 'Aurora', durationSec: 2.5 },
      longest: { index: 0, label: 'First light', durationSec: 3 },
      longStaticCount: 0,
    });
  });
});
