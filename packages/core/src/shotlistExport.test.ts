import { describe, expect, it } from 'vitest';
import { FPS, type Project } from './model';
import {
  buildShotlist,
  exportCmxEdl,
  exportShotlistCsv,
  exportShotlistMarkdown,
  extractShotRows,
  formatTimecode,
} from './shotlistExport';
import { commit, createProject, initialState } from './writer';

function buildSampleProject(): Project {
  const base = createProject({ name: 'Product Launch, Cut "A" | Demo', preset: '16:9' });
  const state = initialState(base);
  const videoTrack = base.tracks.find((t) => t.kind === 'video');
  const overlayTrack = base.tracks.find((t) => t.kind === 'overlay');
  if (!videoTrack || !overlayTrack) throw new Error('Expected default tracks.');

  const result = commit(
    state,
    {
      projectId: base.id,
      requestId: 'req_shotlist-seed',
      expectedRevision: 0,
      commands: [
        { op: 'track.add', id: 'trk_audio', kind: 'audio', name: 'Voiceover' },
        { op: 'track.add', id: 'trk_cap', kind: 'caption', name: 'Captions' },
        {
          op: 'asset.register',
          asset: {
            id: 'ast_intro',
            name: 'intro-broll.mp4',
            sha256: 'a'.repeat(64),
            mime: 'video/mp4',
            kind: 'video',
            length: 180,
            width: 1920,
            height: 1080,
          },
        },
        {
          op: 'asset.register',
          asset: {
            id: 'ast_vo',
            name: 'narration.wav',
            sha256: 'b'.repeat(64),
            mime: 'audio/wav',
            kind: 'audio',
            length: 150,
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: 'clip_vid-a',
            trackId: videoTrack.id,
            kind: 'video',
            assetId: 'ast_intro',
            start: 0,
            length: 90,
            in: 10,
            values: {},
            keys: {},
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: 'clip_title-b',
            trackId: videoTrack.id,
            kind: 'motion',
            component: { type: 'builtin', id: 'title' },
            props: { text: 'Faster Workflows', subtitle: 'Built for teams' },
            designDurationInFrames: 90,
            start: 75,
            length: 90,
            in: 0,
            values: {},
            keys: {},
          },
        },
        {
          op: 'transition.set',
          transition: {
            id: 'trn_cross',
            left: 'clip_vid-a',
            right: 'clip_title-b',
            frames: 15,
            kind: 'fade',
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: 'clip_counter',
            trackId: overlayTrack.id,
            kind: 'motion',
            component: { type: 'builtin', id: 'counter' },
            props: { from: 0, to: 42, prefix: '', suffix: '%', label: 'faster' },
            designDurationInFrames: 60,
            start: 30,
            length: 60,
            in: 0,
            values: {},
            keys: {},
          },
        },
        {
          op: 'clip.add',
          clip: {
            id: 'clip_vo',
            trackId: 'trk_audio',
            kind: 'audio',
            assetId: 'ast_vo',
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
            id: 'clip_cap',
            trackId: 'trk_cap',
            kind: 'caption',
            text: 'Line one,\nwith "quotes" | pipe',
            start: 90,
            length: 60,
            in: 0,
            values: {},
            keys: {},
          },
        },
        { op: 'marker.set', id: 'mrk_hook', at: 15, label: 'Hook beat' },
        { op: 'marker.set', id: 'mrk_cta', at: 105, label: 'Key claim' },
        { op: 'marker.set', id: 'mrk_cue', at: 100, label: 'Cue in' },
      ],
    },
    { kind: 'user' },
  );

  if (!result.ok) throw new Error(`Seed commit failed: ${result.error.message}`);
  return result.value.state.project;
}

describe('formatTimecode', () => {
  it('formats non-drop SMPTE HH:MM:SS:FF timecode accurately', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00');
    expect(formatTimecode(29, 30)).toBe('00:00:00:29');
    expect(formatTimecode(30, 30)).toBe('00:00:01:00');
    expect(formatTimecode(1800, 30)).toBe('00:01:00:00');
    expect(formatTimecode(107999, 30)).toBe('00:59:59:29');
    expect(formatTimecode(108000, 30)).toBe('01:00:00:00');
    expect(formatTimecode(48, 24)).toBe('00:00:02:00');
  });

  it('clamps negative and non-finite frames safely', () => {
    expect(formatTimecode(-12, 30)).toBe('00:00:00:00');
    expect(formatTimecode(Number.NaN, 30)).toBe('00:00:00:00');
    expect(formatTimecode(31.9, 30)).toBe('00:00:01:01');
  });
});

describe('extractShotRows', () => {
  it('returns sorted shots with metadata, transitions, and ordered markers without mutating project', () => {
    const project = buildSampleProject();
    const snapshot = JSON.stringify(project);

    const rows = extractShotRows(project);

    expect(JSON.stringify(project)).toBe(snapshot);
    expect(rows.map((r) => r.clipId)).toEqual([
      'clip_vid-a',
      'clip_vo',
      'clip_counter',
      'clip_title-b',
      'clip_cap',
    ]);
    expect(rows.map((r) => r.index)).toEqual([1, 2, 3, 4, 5]);

    expect(rows[0]).toEqual({
      index: 1,
      clipId: 'clip_vid-a',
      trackName: 'Video',
      trackKind: 'video',
      startFrame: 0,
      endFrame: 90,
      lengthFrames: 90,
      startTimecode: '00:00:00:00',
      endTimecode: '00:00:03:00',
      durationSec: 3,
      componentLabel: 'Video',
      textSummary: 'intro-broll.mp4',
      transitionIn: null,
      markerLabels: ['Hook beat'],
    });

    expect(rows[2]).toMatchObject({
      clipId: 'clip_counter',
      componentLabel: 'Counter',
      textSummary: '0 → 42% faster',
    });

    expect(rows[3]).toMatchObject({
      clipId: 'clip_title-b',
      startTimecode: '00:00:02:15',
      endTimecode: '00:00:05:15',
      componentLabel: 'Title',
      textSummary: 'Faster Workflows — Built for teams',
      transitionIn: 'fade (15f)',
      markerLabels: ['Cue in', 'Key claim'],
    });

    expect(rows[4]).toMatchObject({
      clipId: 'clip_cap',
      componentLabel: 'Caption',
      textSummary: 'Line one, with "quotes" | pipe',
      markerLabels: ['Cue in', 'Key claim'],
    });
  });

  it('handles an empty project cleanly', () => {
    const empty = createProject({ name: 'Empty Reel', preset: '9:16' });
    expect(extractShotRows(empty)).toEqual([]);
    expect(buildShotlist(empty)).toMatchObject({
      name: 'Empty Reel',
      preset: '9:16',
      width: 1080,
      height: 1920,
      fps: FPS,
      durationFrames: 0,
      durationSec: 0,
      durationTimecode: '00:00:00:00',
      clipCount: 0,
      transitionCount: 0,
      markerCount: 0,
      shots: [],
    });
  });
});

describe('exportShotlistMarkdown', () => {
  it('generates project header, escaped pipe table rows, and counts', () => {
    const project = buildSampleProject();
    const md = exportShotlistMarkdown(project);

    expect(md).toContain('# Shot List — Product Launch, Cut "A" | Demo');
    expect(md).toContain('- **Preset:** 16:9 (1920×1080)');
    expect(md).toContain('- **Frame rate:** 30 fps');
    expect(md).toContain('- **Duration:** 00:00:05:15 (5.50s, 165 frames)');
    expect(md).toContain('- **Counts:** 6 tracks · 5 clips · 1 transition · 3 markers');
    expect(md).toContain('| # | Track | Kind | Start TC | End TC | Length | Component | Summary |');
    expect(md).toContain('Line one, with "quotes" \\| pipe');
    expect(md).toContain('fade (15f)');
    expect(md).toContain('Cue in; Key claim');
  });

  it('renders an empty-state message when there are no shots', () => {
    const empty = createProject({ name: 'Blank', preset: '9:16' });
    const md = exportShotlistMarkdown(empty);
    expect(md).toContain('_No shots in timeline._');
  });
});

describe('exportShotlistCsv', () => {
  it('emits RFC-4180 CRLF lines with properly escaped quotes and commas', () => {
    const project = buildSampleProject();
    const csv = exportShotlistCsv(project);

    expect(csv.endsWith('\r\n')).toBe(true);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe(
      'Index,Clip ID,Track,Kind,Start Frame,End Frame,Length Frames,Start TC,End TC,Duration (s),Component,Summary,Transition In,Markers',
    );
    expect(lines[1]).toBe(
      '1,clip_vid-a,Video,video,0,90,90,00:00:00:00,00:00:03:00,3.00,Video,intro-broll.mp4,,Hook beat',
    );
    // Row 5 contains comma, quotes, and normalized newline inside Summary.
    expect(lines[5]).toContain('"Line one, with ""quotes"" | pipe"');
    expect(lines[4]).toContain('fade (15f)');
    expect(lines[4]).toContain('Cue in; Key claim');
  });
});

describe('exportCmxEdl', () => {
  it('emits valid CMX 3600 cuts and dissolves with synchronized source and record timecodes', () => {
    const project = buildSampleProject();
    const edl = exportCmxEdl(project);

    expect(edl).toContain('TITLE: Product Launch, Cut "A" | Demo\n');
    expect(edl).toContain('FCM: NON-DROP FRAME\n');
    expect(edl).toContain('001  AX       V     C        00:00:00:10 00:00:02:25 00:00:00:00 00:00:02:15');
    expect(edl).toContain('* FROM CLIP NAME: intro-broll.mp4');
    expect(edl).toContain('* MARKER: 00:00:00:15 Hook beat');
    expect(edl).toContain('002  AX       V     C        00:00:02:25 00:00:02:25 00:00:02:15 00:00:02:15');
    expect(edl).toContain('002  AX       V     D    015 00:00:00:00 00:00:03:00 00:00:02:15 00:00:05:15');
    expect(edl).toContain('* FROM CLIP NAME: Title - Faster Workflows — Built for teams');
    expect(edl).toContain('* TRANSITION: fade (15f)');
    expect(edl).toContain('* MARKER: 00:00:03:10 Cue in');
    expect(edl).toContain('* MARKER: 00:00:03:15 Key claim');
  });

  it('emits a header-only valid EDL for projects without video clips', () => {
    const empty = createProject({ name: 'No Video Yet', preset: '16:9' });
    expect(exportCmxEdl(empty)).toBe('TITLE: No Video Yet\nFCM: NON-DROP FRAME\n');
  });
});
