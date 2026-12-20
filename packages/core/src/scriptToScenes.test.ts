import { describe, expect, it } from 'vitest';
import { CommandSchema } from './commands';
import { FPS, type MotionClip } from './model';
import { checkOccupancy } from './occupancy';
import {
  buildScriptStoryboardCommands,
  parseScriptBeats,
  planScriptStoryboard,
  STORYBOARD_PALETTES,
  type StoryboardPaletteId,
} from './scriptToScenes';
import { clipEnd } from './time';
import { commit, createProject, initialState, newId } from './writer';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function commitCommands(
  project: ReturnType<typeof createProject>,
  commands: ReturnType<typeof buildScriptStoryboardCommands>,
) {
  for (const cmd of commands) {
    const parsed = CommandSchema.safeParse(cmd);
    expect(parsed.success, `Command failed schema: ${JSON.stringify(cmd)}`).toBe(true);
  }
  const res = commit(
    initialState(project),
    {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: newId('req'),
      commands,
      label: 'Script storyboard',
    },
    { kind: 'user' },
  );
  if (!res.ok) {
    throw new Error(`commit failed: ${res.error.code} (${res.error.commandIndex}): ${res.error.message}`);
  }
  return res.value.state.project;
}

describe('parseScriptBeats', () => {
  it('returns empty array for blank scripts', () => {
    expect(parseScriptBeats('')).toEqual([]);
    expect(parseScriptBeats('   \n\n\t  ')).toEqual([]);
  });

  it('parses numbered lines, *word* / **phrase** highlights, duration hints, and inline sublines', () => {
    const script = [
      '1. Build *faster* | Ship every week [2.5s]',
      '2) Zero **friction work** — Ready from frame one',
      '3. Own your timeline [4s]',
    ].join('\n');

    expect(parseScriptBeats(script)).toEqual([
      { headline: 'Build faster', subline: 'Ship every week', highlightWord: 'faster', durationSec: 2.5 },
      { headline: 'Zero friction work', subline: 'Ready from frame one', highlightWord: 'friction work' },
      { headline: 'Own your timeline', durationSec: 4 },
    ]);
  });

  it('strips bullet prefixes without eating inline highlight markers', () => {
    const script = [
      '- Launch *today*',
      '* Keep the *beat*',
      '• **Bold** opener [1.8s]',
      'Scene 4: Clean ending',
    ].join('\n');

    expect(parseScriptBeats(script)).toEqual([
      { headline: 'Launch today', highlightWord: 'today' },
      { headline: 'Keep the beat', highlightWord: 'beat' },
      { headline: 'Bold opener', highlightWord: 'Bold', durationSec: 1.8 },
      { headline: 'Clean ending' },
    ]);
  });

  it('parses blank-line-separated multi-line blocks as headline + subline', () => {
    const script = [
      '1. Stop guessing [2s]',
      'Your timeline deserves clarity.',
      '',
      '2. Start *shipping* [3s]',
      'Frame-accurate cuts in seconds.',
    ].join('\n');

    expect(parseScriptBeats(script)).toEqual([
      { headline: 'Stop guessing', subline: 'Your timeline deserves clarity.', durationSec: 2 },
      {
        headline: 'Start shipping',
        subline: 'Frame-accurate cuts in seconds.',
        highlightWord: 'shipping',
        durationSec: 3,
      },
    ]);
  });

  it('supports duration hints at the start of a line', () => {
    expect(parseScriptBeats('[3s] Hook the *viewer*')).toEqual([
      { headline: 'Hook the viewer', highlightWord: 'viewer', durationSec: 3 },
    ]);
  });
});

describe('STORYBOARD_PALETTES contrast & alternation', () => {
  const paletteIds: StoryboardPaletteId[] = ['studioDark', 'editorialCream', 'midnightNeon', 'swissBold'];

  for (const id of paletteIds) {
    it(`palette ${id} alternates dark/light and maintains high WCAG contrast`, () => {
      const [a, b] = STORYBOARD_PALETTES[id];
      expect(a.polarity).not.toBe(b.polarity);

      for (const theme of [a, b]) {
        for (const bg of [theme.bgColor, theme.bgColor2]) {
          expect(contrastRatio(theme.textColor, bg), `${id} text vs ${bg}`).toBeGreaterThanOrEqual(7);
          expect(contrastRatio(theme.sublineColor, bg), `${id} subline vs ${bg}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(theme.highlightColor, bg), `${id} highlight vs ${bg}`).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      }
    });
  }
});

describe('planScriptStoryboard & buildScriptStoryboardCommands', () => {
  const sampleScript = [
    '1. Make *every* frame count',
    '2. Cut the noise | Clean tracks in one pass',
    '3. Bold **type** moves smoothly',
    '4. Ship your story *today* [2.5s]',
  ].join('\n');

  for (const preset of ['16:9', '9:16'] as const) {
    it(`builds and commits cleanly for ${preset} with taste defaults and exact overlaps`, () => {
      const project = createProject({ name: 'Promo Test', preset });
      const plan = planScriptStoryboard(project, {
        script: sampleScript,
        presetPalette: 'studioDark',
        transitionKind: 'slide',
        transitionFrames: 12,
      });

      expect(plan.beats).toHaveLength(4);
      expect(plan.exceedsBatchLimit).toBe(false);
      expect(plan.totalFrames).toBeGreaterThan(0);
      expect(plan.summary).toContain('4 scenes');
      expect(plan.commands).toEqual(expect.arrayContaining([expect.objectContaining({ op: 'track.add' })]));

      const after = commitCommands(project, plan.commands);
      expect(checkOccupancy(after)).toBeUndefined();

      // Track ordering: Background < Headlines < Sublines < Camera
      const idx = (name: string) => after.tracks.findIndex((t) => t.name === name);
      expect(idx('Background')).toBeGreaterThanOrEqual(0);
      expect(idx('Headlines')).toBeGreaterThan(idx('Background'));
      expect(idx('Sublines')).toBeGreaterThan(idx('Headlines'));
      expect(idx('Camera')).toBeGreaterThan(idx('Sublines'));

      // Every transition overlap matches exact transition.frames
      const transitions = Object.values(after.transitions);
      expect(transitions.length).toBe(6); // 3 background + 3 headline transitions
      for (const trn of transitions) {
        const left = after.clips[trn.left];
        const right = after.clips[trn.right];
        if (!left || !right) throw new Error(`Missing transition endpoints for ${trn.id}`);
        expect(trn.kind).toBe('slide');
        expect(trn.frames).toBe(12);
        expect(clipEnd(left) - right.start).toBe(trn.frames);
      }

      // Headline font size taste defaults
      const headlineTrack = after.tracks[idx('Headlines')];
      if (!headlineTrack) throw new Error('Missing Headlines track');
      const headlineClips = Object.values(after.clips)
        .filter((c): c is MotionClip => c.trackId === headlineTrack.id && c.kind === 'motion')
        .sort((a, b) => a.start - b.start);
      expect(headlineClips).toHaveLength(4);

      const [minFont, maxFont] = preset === '16:9' ? [96, 108] : [76, 88];
      for (const clip of headlineClips) {
        const size = Number(clip.props.fontSize);
        expect(size).toBeGreaterThanOrEqual(minFont);
        expect(size).toBeLessThanOrEqual(maxFont);
        expect(clip.in + clip.length).toBeLessThanOrEqual(clip.designDurationInFrames);
        expect(Number.isInteger(clip.start)).toBe(true);
        expect(Number.isInteger(clip.length)).toBe(true);
      }

      // Highlight accent applied on marked words
      expect(headlineClips[0]?.props.highlight).toBe('every');
      expect(headlineClips[0]?.props.highlightColor).toBe(STORYBOARD_PALETTES.studioDark[0].highlightColor);
      expect(headlineClips[2]?.props.highlight).toBe('type');
      expect(headlineClips[2]?.props.highlightColor).toBe(STORYBOARD_PALETTES.studioDark[0].highlightColor);
      expect(headlineClips[3]?.props.highlight).toBe('today');
      expect(headlineClips[3]?.props.highlightColor).toBe(STORYBOARD_PALETTES.studioDark[1].highlightColor);

      // Alternating dark/light themes
      expect(plan.beats.map((b) => b.theme)).toEqual(['dark', 'light', 'dark', 'light']);

      // Camera push-in keyframes on top track
      const cameraTrack = after.tracks[idx('Camera')];
      if (!cameraTrack) throw new Error('Missing Camera track');
      const cameraClips = Object.values(after.clips)
        .filter((c): c is MotionClip => c.trackId === cameraTrack.id && c.kind === 'motion')
        .sort((a, b) => a.start - b.start);
      expect(cameraClips).toHaveLength(4);
      for (const cam of cameraClips) {
        const scaleKeys = cam.keys.scale ?? [];
        expect(scaleKeys).toHaveLength(2);
        expect(scaleKeys[0]?.value).toBe(1);
        expect(scaleKeys[1]?.value).toBeGreaterThan(1);
      }

      // Markers emitted at each scene start
      const markers = Object.values(after.markers).sort((a, b) => a.at - b.at);
      expect(markers).toHaveLength(4);
      expect(markers.map((m) => m.at)).toEqual(plan.beats.map((b) => b.start));
    });
  }

  it('allocates word-count proportional durations clamped to 1.5s-4.5s at 30fps', () => {
    const project = createProject({ name: 'Pacing', preset: '16:9' });
    const script = [
      'Go',
      'One two three four five six',
      'This is an intentionally long headline packed with many extra words so pacing clamps cleanly at four point five seconds',
    ].join('\n');

    const plan = planScriptStoryboard(project, { script });
    const [len0, len1, len2] = plan.beats.map((b) => b.length);
    for (const len of [len0, len1, len2]) {
      if (len === undefined) throw new Error('Expected 3 beat lengths');
      expect(Number.isInteger(len)).toBe(true);
      expect(len).toBeGreaterThanOrEqual(Math.round(1.5 * FPS));
      expect(len).toBeLessThanOrEqual(Math.round(4.5 * FPS));
    }
    expect(len0).toBeLessThan(len1 ?? 0);
    expect(len1).toBeLessThan(len2 ?? 0);
    expect(len2).toBe(Math.round(4.5 * FPS));
  });

  it('matches totalDurationSec exactly with valid overlaps', () => {
    const project = createProject({ name: 'Exact Total', preset: '16:9' });
    const plan = planScriptStoryboard(project, {
      script: sampleScript,
      totalDurationSec: 12,
      transitionFrames: 10,
    });
    expect(plan.totalFrames).toBe(12 * FPS);
    const after = commitCommands(project, plan.commands);
    expect(checkOccupancy(after)).toBeUndefined();
    for (const trn of Object.values(after.transitions)) {
      const left = after.clips[trn.left];
      const right = after.clips[trn.right];
      if (!left || !right) throw new Error(`Missing transition endpoints for ${trn.id}`);
      expect(clipEnd(left) - right.start).toBe(trn.frames);
    }
  });

  it('handles very tight totalDurationSec without 3-way overlaps or invalid transitions', () => {
    const project = createProject({ name: 'Tight', preset: '9:16' });
    const plan = planScriptStoryboard(project, {
      script: '1. One\n2. Two\n3. Three\n4. Four\n5. Five',
      totalDurationSec: 2,
      transitionFrames: 15,
    });
    const after = commitCommands(project, plan.commands);
    expect(checkOccupancy(after)).toBeUndefined();
  });

  it('reuses existing Background, Headlines, and Camera tracks and moves Camera on top', () => {
    const base = createProject({ name: 'Reuse', preset: '16:9' });
    const withTracks = commitCommands(base, [
      { op: 'track.add', id: newId('trk'), kind: 'video', name: 'Background', index: 0 },
      { op: 'track.add', id: newId('trk'), kind: 'overlay', name: 'Camera', index: 1 },
      { op: 'track.add', id: newId('trk'), kind: 'overlay', name: 'Headlines', index: 2 },
    ]);

    const commands = buildScriptStoryboardCommands(withTracks, {
      script: '1. First *beat*\n2. Second beat',
      transitionFrames: 8,
    });

    expect(commands.filter((c) => c.op === 'track.add')).toHaveLength(0);
    expect(commands.filter((c) => c.op === 'track.move').length).toBeGreaterThanOrEqual(1);

    const after = commitCommands(withTracks, commands);
    const idx = (name: string) => after.tracks.findIndex((t) => t.name === name);
    expect(idx('Camera')).toBeGreaterThan(idx('Headlines'));
    expect(idx('Headlines')).toBeGreaterThan(idx('Background'));
    expect(checkOccupancy(after)).toBeUndefined();
  });

  it('supports hard cuts (transitionFrames: 0), no camera, no markers, and custom startFrame', () => {
    const project = createProject({ name: 'Minimal', preset: '16:9' });
    const plan = planScriptStoryboard(project, {
      script: '1. Hello\n2. World',
      transitionFrames: 0,
      includeCamera: false,
      includeMarkers: false,
      startFrame: 60,
    });

    expect(plan.beats[0]?.start).toBe(60);
    expect(plan.beats[1]?.start).toBe(60 + (plan.beats[0]?.length ?? 0));
    const after = commitCommands(project, plan.commands);
    expect(Object.keys(after.transitions)).toHaveLength(0);
    expect(Object.keys(after.markers)).toHaveLength(0);
    expect(after.tracks.some((t) => t.name === 'Camera')).toBe(false);
    expect(checkOccupancy(after)).toBeUndefined();
  });

  it('creates transitions on Sublines track when adjacent beats both have sublines', () => {
    const project = createProject({ name: 'Sublines', preset: '16:9' });
    const plan = planScriptStoryboard(project, {
      script: ['1. First | Sub one', '2. Second | Sub two', '3. Third', '4. Fourth | Sub four'].join('\n'),
      transitionFrames: 10,
    });
    const after = commitCommands(project, plan.commands);
    expect(checkOccupancy(after)).toBeUndefined();
    const subTrack = after.tracks.find((t) => t.name === 'Sublines');
    if (!subTrack) throw new Error('Missing Sublines track');
    const subTransitions = Object.values(after.transitions).filter(
      (t) => after.clips[t.left]?.trackId === subTrack.id,
    );
    expect(subTransitions).toHaveLength(1);
    expect(subTransitions[0]?.frames).toBe(10);
  });

  it('flags exceedsBatchLimit when a long script produces more than 100 commands', () => {
    const project = createProject({ name: 'Long', preset: '16:9' });
    const lines = Array.from({ length: 18 }, (_, i) => `${i + 1}. Scene *${i + 1}* | Line ${i + 1}`);
    const plan = planScriptStoryboard(project, { script: lines.join('\n') });
    expect(plan.commands.length).toBeGreaterThan(100);
    expect(plan.exceedsBatchLimit).toBe(true);
    expect(plan.summary).toContain('exceeds 100-command batch limit');
  });

  it('returns empty plan for blank script', () => {
    const project = createProject({ name: 'Empty', preset: '16:9' });
    const plan = planScriptStoryboard(project, { script: '   \n  ' });
    expect(plan.beats).toEqual([]);
    expect(plan.commands).toEqual([]);
    expect(plan.totalFrames).toBe(0);
    expect(plan.exceedsBatchLimit).toBe(false);
  });
});
