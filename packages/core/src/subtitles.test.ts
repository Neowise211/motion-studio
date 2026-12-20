import { describe, expect, it } from 'vitest';
import { CommandSchema } from './commands';
import { buildImportSubtitlesCommands, exportSrt, exportVtt, parseSubtitles } from './subtitles';
import { createProject, initialState, simulate } from './writer';

describe('parseSubtitles', () => {
  it('parses SRT cues with HH:MM:SS,mmm timestamps and multi-line text', () => {
    const raw = [
      '1',
      '00:00:00,000 --> 00:00:02,500',
      'First line',
      'Second line',
      '',
      '2',
      '00:00:03,000 --> 00:00:04,500',
      'Next cue',
    ].join('\r\n');

    expect(parseSubtitles(raw, 30)).toEqual([
      { start: 0, length: 75, text: 'First line\nSecond line' },
      { start: 90, length: 45, text: 'Next cue' },
    ]);
  });

  it('parses WebVTT with BOM, header, NOTE/STYLE blocks, MM:SS.mmm timestamps, and settings', () => {
    const raw = [
      '\uFEFFWEBVTT - Demo captions',
      '',
      'STYLE',
      '::cue { color: yellow; }',
      '',
      'NOTE comment block',
      'ignored line',
      '',
      'intro',
      '00:01.000 --> 00:02.500 align:start line:0%',
      '<i>Hello</i> <c.accent>world</c> &amp; friends <00:01.500>!',
      '',
      '00:03.000 --> 00:05.000',
      'We <3 clean captions',
    ].join('\n');

    expect(parseSubtitles(raw, 30)).toEqual([
      { start: 30, length: 45, text: 'Hello world & friends !' },
      { start: 90, length: 60, text: 'We <3 clean captions' },
    ]);
  });

  it('sorts out-of-order cues and clamps overlaps cleanly', () => {
    const raw = [
      '1',
      '00:00:02,000 --> 00:00:04,000',
      'Second',
      '',
      '2',
      '00:00:00,000 --> 00:00:03,000',
      'First',
    ].join('\n');

    expect(parseSubtitles(raw, 30)).toEqual([
      { start: 0, length: 60, text: 'First' },
      { start: 60, length: 60, text: 'Second' },
    ]);
  });

  it('handles identical start frames, skips empty/invalid cues, and clamps text to 500 chars', () => {
    const longText = 'a'.repeat(550);
    const raw = [
      '1',
      '00:00:01,000 --> 00:00:01,500',
      'Alpha',
      '',
      '2',
      '00:00:01,000 --> 00:00:02,000',
      'Beta',
      '',
      '3',
      '00:00:05,000 --> 00:00:04,000',
      'Invalid range',
      '',
      '4',
      '00:00:06,000 --> 00:00:07,000',
      '<b></b>   ',
      '',
      '5',
      '00:00:08,000 --> 00:00:10,000',
      longText,
    ].join('\n');

    const cues = parseSubtitles(raw, 30);
    expect(cues).toHaveLength(3);
    expect(cues[0]).toEqual({ start: 30, length: 15, text: 'Alpha' });
    expect(cues[1]).toEqual({ start: 45, length: 15, text: 'Beta' });
    expect(cues[2]?.text).toHaveLength(500);
  });
});

describe('exportSrt and exportVtt', () => {
  it('exports empty strings/header when project has no caption clips', () => {
    const project = createProject({ name: 'Empty', preset: '16:9' });
    expect(exportSrt(project)).toBe('');
    expect(exportVtt(project)).toBe('WEBVTT\n');
  });

  it('exports caption clips sorted by start time in valid SRT and VTT formats', () => {
    const base = createProject({ name: 'Captions', preset: '9:16' });
    const captionTrack = base.tracks.find((t) => t.kind === 'caption');
    if (!captionTrack) throw new Error('missing caption track');

    const res = simulate(base, [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_b',
          trackId: captionTrack.id,
          kind: 'caption',
          start: 90,
          length: 45,
          in: 0,
          values: {},
          keys: {},
          text: 'Second caption',
        },
      },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_a',
          trackId: captionTrack.id,
          kind: 'caption',
          start: 15,
          length: 60,
          in: 0,
          values: {},
          keys: {},
          text: 'First line\nSecond line',
        },
      },
    ]);
    if (!res.ok) throw new Error(res.error.message);

    expect(exportSrt(res.value.project)).toBe(
      [
        '1',
        '00:00:00,500 --> 00:00:02,500',
        'First line',
        'Second line',
        '',
        '2',
        '00:00:03,000 --> 00:00:04,500',
        'Second caption',
        '',
      ].join('\n'),
    );

    expect(exportVtt(res.value.project)).toBe(
      [
        'WEBVTT',
        '',
        '00:00:00.500 --> 00:00:02.500',
        'First line',
        'Second line',
        '',
        '00:00:03.000 --> 00:00:04.500',
        'Second caption',
        '',
      ].join('\n'),
    );
  });
});

describe('buildImportSubtitlesCommands', () => {
  const sampleSrt = [
    '1',
    '00:00:00,000 --> 00:00:01,500',
    'Hook line',
    '',
    '2',
    '00:00:01,500 --> 00:00:03,000',
    'Payoff line',
  ].join('\n');

  it('reuses existing caption track and emits valid clip.add commands', () => {
    const project = createProject({ name: 'Import test', preset: '16:9' });
    const captionTrack = project.tracks.find((t) => t.kind === 'caption');
    const commands = buildImportSubtitlesCommands(project, sampleSrt);

    expect(commands).toHaveLength(2);
    expect(commands.every((cmd) => CommandSchema.safeParse(cmd).success)).toBe(true);
    expect(commands.every((cmd) => cmd.op === 'clip.add')).toBe(true);

    const simulated = simulate(initialState(project).project, commands);
    expect(simulated.ok).toBe(true);
    if (!simulated.ok) return;
    const clips = Object.values(simulated.value.project.clips);
    expect(clips).toHaveLength(2);
    expect(clips.every((c) => c.trackId === captionTrack?.id)).toBe(true);
  });

  it('adds a caption track when none exists and round-trips through exportSrt/exportVtt', () => {
    const base = createProject({ name: 'No captions track', preset: '9:16' });
    const project = { ...base, tracks: base.tracks.filter((t) => t.kind !== 'caption') };
    const commands = buildImportSubtitlesCommands(project, sampleSrt, { trackName: 'Imported Captions' });

    expect(commands).toHaveLength(3);
    expect(commands[0]).toMatchObject({ op: 'track.add', kind: 'caption', name: 'Imported Captions' });

    const simulated = simulate(project, commands);
    expect(simulated.ok).toBe(true);
    if (!simulated.ok) return;
    const exported = exportSrt(simulated.value.project);
    expect(parseSubtitles(exported, simulated.value.project.fps)).toEqual(parseSubtitles(sampleSrt, 30));
  });

  it('removes existing captions when replaceExisting is true', () => {
    const base = createProject({ name: 'Replace test', preset: '16:9' });
    const captionTrack = base.tracks.find((t) => t.kind === 'caption');
    if (!captionTrack) throw new Error('missing caption track');

    const withOld = simulate(base, [
      {
        op: 'clip.add',
        clip: {
          id: 'clip_old',
          trackId: captionTrack.id,
          kind: 'caption',
          start: 0,
          length: 90,
          in: 0,
          values: {},
          keys: {},
          text: 'Old caption',
        },
      },
    ]);
    if (!withOld.ok) throw new Error(withOld.error.message);

    const commands = buildImportSubtitlesCommands(withOld.value.project, sampleSrt, {
      replaceExisting: true,
    });
    expect(commands[0]).toEqual({ op: 'clip.remove', id: 'clip_old' });

    const simulated = simulate(withOld.value.project, commands);
    expect(simulated.ok).toBe(true);
    if (!simulated.ok) return;
    expect(Object.keys(simulated.value.project.clips)).not.toContain('clip_old');
    expect(Object.values(simulated.value.project.clips)).toHaveLength(2);
  });

  it('returns an empty command list when input has no valid cues', () => {
    const project = createProject({ name: 'Invalid', preset: '16:9' });
    expect(buildImportSubtitlesCommands(project, 'WEBVTT\n\nNOTE nothing here')).toEqual([]);
  });
});
