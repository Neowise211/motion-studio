import { expect, it } from 'vitest';
import { apply, projectWithVideo, titleClip, videoClip } from '../../../tests/acceptance/helpers';
import {
  buildAutoSceneMarkersCommands,
  buildClearMarkersCommands,
  buildImportChaptersCommands,
  buildIntervalMarkersCommands,
  formatChapterTime,
  formatYouTubeChapters,
  parseChapterList,
} from './markerTools';
import { MAX_FRAMES } from './model';

function makeIds() {
  let n = 0;
  return () => `mrk_${++n}`;
}

it('formats timestamps as MM:SS under one hour and H:MM:SS at or above one hour', () => {
  expect(formatChapterTime(0, 30)).toBe('00:00');
  expect(formatChapterTime(90, 30)).toBe('00:03');
  expect(formatChapterTime(1950, 30)).toBe('01:05');
  expect(formatChapterTime(MAX_FRAMES, 30)).toBe('1:00:00');
  expect(formatChapterTime(3724 * 30, 30)).toBe('1:02:04');
});

it('exports sorted YouTube chapters and prepends 00:00 Intro when missing', () => {
  const empty = projectWithVideo().project;
  expect(formatYouTubeChapters(empty)).toBe('');

  const withLate = apply(projectWithVideo(), [
    { op: 'marker.set', id: 'mrk_b', at: 1800, label: 'Deep Dive' },
    { op: 'marker.set', id: 'mrk_a', at: 300, label: 'Overview' },
  ]).project;
  expect(formatYouTubeChapters(withLate)).toBe('00:00 Intro\n00:10 Overview\n01:00 Deep Dive');

  const withZero = apply(projectWithVideo(), [
    { op: 'marker.set', id: 'mrk_0', at: 0, label: 'Opening' },
    { op: 'marker.set', id: 'mrk_1', at: 3600 * 30, label: 'Wrap Up' },
  ]).project;
  expect(formatYouTubeChapters(withZero)).toBe('00:00 Opening\n1:00:00 Wrap Up');
});

it('does not duplicate 00:00 when a marker exists inside the first second', () => {
  const project = apply(projectWithVideo(), [
    { op: 'marker.set', id: 'mrk_1', at: 15, label: 'Hook' },
    { op: 'marker.set', id: 'mrk_2', at: 150, label: 'Demo' },
  ]).project;
  expect(formatYouTubeChapters(project)).toBe('00:00 Hook\n00:05 Demo');
});

it('parses pasted chapter lists accurately across common formats and skips invalid lines', () => {
  const raw = [
    '0:00 Opening Hook',
    '00:15 - Main Feature',
    '- 01:02:03 — Long Section',
    '02:10 | Final Notes',
    'bad line without timestamp',
    '00:75 Invalid Seconds',
    '01:65:00 Invalid Minutes',
    '2:00:00 Past Max Frames',
    '',
  ].join('\n');
  const parsed = parseChapterList(raw, 30);
  expect(parsed).toEqual([
    { at: 0, label: 'Opening Hook' },
    { at: 450, label: 'Main Feature' },
    { at: 3900, label: 'Final Notes' },
  ]);
  expect(parseChapterList('0:10 Halfway\n0:02 Start', 24)).toEqual([
    { at: 48, label: 'Start' },
    { at: 240, label: 'Halfway' },
  ]);
});

it('builds validated marker.set commands for imported chapters', () => {
  const state = projectWithVideo();
  const cmds = buildImportChaptersCommands(
    state.project,
    '00:00 Intro\n00:10 Walkthrough\n00:25 Summary',
    makeIds(),
  );
  expect(cmds).toEqual([
    { op: 'marker.set', id: 'mrk_1', at: 0, label: 'Intro' },
    { op: 'marker.set', id: 'mrk_2', at: 300, label: 'Walkthrough' },
    { op: 'marker.set', id: 'mrk_3', at: 750, label: 'Summary' },
  ]);
  const next = apply(state, cmds).project;
  expect(Object.keys(next.markers)).toHaveLength(3);
});

it('auto-marks primary video track scene boundaries and skips existing marker frames', () => {
  const base = projectWithVideo();
  const c1 = videoClip(base.project, 'clip_1', 0, 90);
  const c2 = videoClip(base.project, 'clip_2', 90, 60);
  const t1 = titleClip(base.project, 'clip_3', 150);
  if (t1.kind !== 'motion') throw new Error('expected motion clip');
  const state = apply(base, [
    { op: 'clip.add', clip: c1 },
    { op: 'clip.add', clip: c2 },
    { op: 'clip.add', clip: { ...t1, trackId: c1.trackId, props: { text: 'Outro Card' } } },
    { op: 'marker.set', id: 'mrk_existing', at: 90, label: 'Keep Me' },
  ]);
  const cmds = buildAutoSceneMarkersCommands(state.project, makeIds());
  expect(cmds).toEqual([
    { op: 'marker.set', id: 'mrk_1', at: 0, label: 'ast_v1' },
    { op: 'marker.set', id: 'mrk_2', at: 150, label: 'Outro Card' },
  ]);
  const next = apply(state, cmds).project;
  expect(next.markers.mrk_existing?.label).toBe('Keep Me');
  expect(Object.keys(next.markers)).toHaveLength(3);
});

it('uses asset names without extension for auto-scene labels', () => {
  const base = projectWithVideo();
  const asset = {
    id: 'ast_intro',
    name: 'Opening-Shot.mp4',
    sha256: '0'.repeat(64),
    mime: 'video/mp4',
    kind: 'video' as const,
    length: 300,
  };
  const clip = { ...videoClip(base.project, 'clip_1', 0, 90), assetId: asset.id };
  const project = {
    ...base.project,
    assets: { [asset.id]: asset },
    clips: { [clip.id]: clip },
  };
  expect(buildAutoSceneMarkersCommands(project, makeIds())).toEqual([
    { op: 'marker.set', id: 'mrk_1', at: 0, label: 'Opening-Shot' },
  ]);
});

it('builds evenly spaced interval markers across project duration and skips occupied frames', () => {
  const empty = projectWithVideo().project;
  expect(buildIntervalMarkersCommands(empty, 30, 'Beat', makeIds())).toEqual([]);

  const base = projectWithVideo();
  const state = apply(base, [
    { op: 'clip.add', clip: videoClip(base.project, 'clip_1', 0, 90) },
    { op: 'marker.set', id: 'mrk_hold', at: 30, label: 'Drop' },
  ]);
  expect(buildIntervalMarkersCommands(state.project, 0, 'Beat', makeIds())).toEqual([]);
  const cmds = buildIntervalMarkersCommands(state.project, 30, 'Bar', makeIds());
  expect(cmds).toEqual([
    { op: 'marker.set', id: 'mrk_1', at: 0, label: 'Bar 1' },
    { op: 'marker.set', id: 'mrk_2', at: 60, label: 'Bar 3' },
  ]);
});

it('emits marker.remove commands for all existing markers in chronological order', () => {
  const state = apply(projectWithVideo(), [
    { op: 'marker.set', id: 'mrk_2', at: 120, label: 'Two' },
    { op: 'marker.set', id: 'mrk_1', at: 30, label: 'One' },
  ]);
  const cmds = buildClearMarkersCommands(state.project);
  expect(cmds).toEqual([
    { op: 'marker.remove', id: 'mrk_1' },
    { op: 'marker.remove', id: 'mrk_2' },
  ]);
  const next = apply(state, cmds).project;
  expect(next.markers).toEqual({});
});
