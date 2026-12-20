import { describe, expect, it } from 'vitest';
import type { CaptionClip, MediaClip, MotionClip, Project } from './model';
import { buildFindReplaceTextCommands, searchProjectClips } from './textReplace';
import { commit, createProject, initialState, undo } from './writer';

function trackIdOf(project: Project, kind: Project['tracks'][number]['kind']): string {
  const track = project.tracks.find((t) => t.kind === kind);
  if (!track) throw new Error(`missing ${kind} track`);
  return track.id;
}

function makeFixture(): Project {
  const base = createProject({ name: 'Promo', preset: '16:9', id: 'prj_find1' });
  const videoTrack = trackIdOf(base, 'video');
  const overlayTrack = trackIdOf(base, 'overlay');
  const audioTrack = trackIdOf(base, 'audio');
  const captionTrack = trackIdOf(base, 'caption');

  const titleClip: MotionClip = {
    id: 'clip_title1',
    kind: 'motion',
    trackId: videoTrack,
    start: 60,
    length: 90,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'title' },
    props: {
      text: 'Autumn Launch Sale',
      subtitle: 'Save big on our launch bundle',
      color: '#ffffff',
      background: '#101014',
      align: 'center',
    },
    designDurationInFrames: 90,
  };

  const endCard: MotionClip = {
    id: 'clip_end1',
    kind: 'motion',
    trackId: overlayTrack,
    start: 180,
    length: 90,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'builtin', id: 'endCard' },
    props: {
      headline: 'Join the Launch today',
      cta: 'Start free',
      url: 'example.com/launch',
      accent: '#6d8dff',
      background: '#101014',
    },
    designDurationInFrames: 90,
  };

  const caption1: CaptionClip = {
    id: 'clip_cap1',
    kind: 'caption',
    trackId: captionTrack,
    start: 0,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    text: 'Re-launching soon — launch your demo today!',
  };

  const caption2: CaptionClip = {
    id: 'clip_cap2',
    kind: 'caption',
    trackId: captionTrack,
    start: 90,
    length: 60,
    in: 0,
    values: {},
    keys: {},
    text: 'Check out the catalog of items',
  };

  const audioClip: MediaClip = {
    id: 'clip_aud1',
    kind: 'audio',
    trackId: audioTrack,
    start: 10,
    length: 120,
    in: 0,
    values: {},
    keys: {},
    assetId: 'ast_bgm1',
  };

  const videoClip: MediaClip = {
    id: 'clip_vid1',
    kind: 'video',
    trackId: videoTrack,
    start: 0,
    length: 50,
    in: 0,
    values: {},
    keys: {},
    assetId: 'ast_intro1',
  };

  return {
    ...base,
    assets: {
      ast_bgm1: {
        id: 'ast_bgm1',
        name: 'upbeat-synth-loop.wav',
        sha256: 'a'.repeat(64),
        mime: 'audio/wav',
        kind: 'audio',
        length: 300,
      },
      ast_intro1: {
        id: 'ast_intro1',
        name: 'studio-intro-broll.mp4',
        sha256: 'b'.repeat(64),
        mime: 'video/mp4',
        kind: 'video',
        length: 150,
        width: 1920,
        height: 1080,
      },
    },
    clips: {
      [titleClip.id]: titleClip,
      [endCard.id]: endCard,
      [caption1.id]: caption1,
      [caption2.id]: caption2,
      [audioClip.id]: audioClip,
      [videoClip.id]: videoClip,
    },
  };
}

describe('searchProjectClips', () => {
  it('returns all clips sorted by start frame when query is empty', () => {
    const project = makeFixture();
    const matches = searchProjectClips(project, '');
    expect(matches.map((m) => m.clipId)).toEqual([
      'clip_cap1',
      'clip_vid1',
      'clip_aud1',
      'clip_title1',
      'clip_cap2',
      'clip_end1',
    ]);
  });

  it('searches across captions, motion string props, component names, and asset names', () => {
    const project = makeFixture();

    const launchHits = searchProjectClips(project, 'launch');
    expect(launchHits.map((m) => ({ id: m.clipId, field: m.matchedField }))).toEqual([
      { id: 'clip_cap1', field: 'text' },
      { id: 'clip_title1', field: 'text' },
      { id: 'clip_end1', field: 'headline' },
    ]);

    const componentHit = searchProjectClips(project, 'end card');
    expect(componentHit.map((m) => m.clipId)).toEqual(['clip_end1']);
    expect(componentHit[0]?.matchedField).toBe('component');

    const audioHit = searchProjectClips(project, 'synth');
    expect(audioHit.map((m) => ({ id: m.clipId, field: m.matchedField }))).toEqual([
      { id: 'clip_aud1', field: 'asset' },
    ]);

    const brollHit = searchProjectClips(project, 'broll');
    expect(brollHit.map((m) => m.clipId)).toEqual(['clip_vid1']);
  });

  it('filters by trackKind and templateId', () => {
    const project = makeFixture();

    expect(searchProjectClips(project, 'launch', { trackKind: 'caption' }).map((m) => m.clipId)).toEqual([
      'clip_cap1',
    ]);
    expect(searchProjectClips(project, '', { trackKind: 'audio' }).map((m) => m.clipId)).toEqual([
      'clip_aud1',
    ]);
    expect(searchProjectClips(project, 'launch', { templateId: 'endCard' }).map((m) => m.clipId)).toEqual([
      'clip_end1',
    ]);
  });
});

describe('buildFindReplaceTextCommands', () => {
  it('returns empty result for empty query', () => {
    const project = makeFixture();
    expect(buildFindReplaceTextCommands(project, { find: '', replace: 'Drop' })).toEqual({
      commands: [],
      matchCount: 0,
      clipCount: 0,
      skippedLocked: 0,
      truncatedCount: 0,
    });
  });

  it('replaces case-insensitively across captions and motion text props', () => {
    const project = makeFixture();
    const res = buildFindReplaceTextCommands(project, {
      find: 'launch',
      replace: 'Release',
    });

    expect(res.clipCount).toBe(3);
    expect(res.matchCount).toBe(6); // cap1: 2 (Re-launching, launch), title1: 2 (text, subtitle), end1: 2 (headline, url)
    expect(res.skippedLocked).toBe(0);
    expect(res.commands).toHaveLength(3);
  });

  it('supports case-sensitive matching', () => {
    const project = makeFixture();
    const res = buildFindReplaceTextCommands(project, {
      find: 'Launch',
      replace: 'Drop',
      caseSensitive: true,
    });

    expect(res.clipCount).toBe(2);
    expect(res.matchCount).toBe(2);
    expect(res.commands).toEqual([
      {
        op: 'clip.props',
        id: 'clip_title1',
        patch: { text: 'Autumn Drop Sale' },
      },
      {
        op: 'clip.props',
        id: 'clip_end1',
        patch: { headline: 'Join the Drop today' },
      },
    ]);
  });

  it('supports whole-word matching including hyphen/punctuation boundaries', () => {
    const project = makeFixture();
    const catRes = buildFindReplaceTextCommands(project, {
      find: 'cat',
      replace: 'dog',
      wholeWord: true,
    });
    expect(catRes.matchCount).toBe(0);
    expect(catRes.commands).toEqual([]);

    const launchRes = buildFindReplaceTextCommands(project, {
      find: 'launch',
      replace: 'release',
      wholeWord: true,
    });
    // cap1: "Re-launching" skipped, "launch" matched (1)
    // title1: "Launch" (1), "launch" (1)
    // end1: "Launch" (1), "launch" in "example.com/launch" (1)
    expect(launchRes.clipCount).toBe(3);
    expect(launchRes.matchCount).toBe(5);
  });

  it('skips locked tracks and reports skippedLocked', () => {
    const project = makeFixture();
    const captionTrackId = trackIdOf(project, 'caption');
    const lockedProject: Project = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === captionTrackId ? { ...t, locked: true } : t)),
    };

    const res = buildFindReplaceTextCommands(lockedProject, {
      find: 'launch',
      replace: 'release',
      wholeWord: true,
    });

    expect(res.skippedLocked).toBe(1);
    expect(res.clipCount).toBe(2);
    expect(res.commands.every((c) => c.id !== 'clip_cap1')).toBe(true);
  });

  it('restricts replacement to clipIds when provided', () => {
    const project = makeFixture();
    const res = buildFindReplaceTextCommands(project, {
      find: 'launch',
      replace: 'drop',
      clipIds: ['clip_title1'],
    });
    expect(res.clipCount).toBe(1);
    expect(res.commands.map((c) => c.id)).toEqual(['clip_title1']);
  });

  it('treats replacement strings with $ literally and escapes regex characters', () => {
    const project = makeFixture();
    const cap = project.clips.clip_cap1 as CaptionClip;
    cap.text = 'Only v1.0 (beta) today';

    const res = buildFindReplaceTextCommands(project, {
      find: 'v1.0 (beta)',
      replace: '$10',
    });
    expect(res.matchCount).toBe(1);
    expect(res.commands).toEqual([{ op: 'caption.text', id: 'clip_cap1', text: 'Only $10 today' }]);
  });

  it('clamps replacements to field maxLength and ignores non-text fields', () => {
    const project = makeFixture();
    // endCard.cta has maxLength 40; align is enum; color is hex color.
    const longReplacement = 'X'.repeat(60);
    const res = buildFindReplaceTextCommands(project, {
      find: 'free',
      replace: longReplacement,
    });
    expect(res.truncatedCount).toBe(1);
    const cmd = res.commands.find((c) => c.id === 'clip_end1');
    expect(cmd).toMatchObject({ op: 'clip.props', id: 'clip_end1' });
    if (cmd && cmd.op === 'clip.props') {
      const nextCta = cmd.patch.cta;
      expect(typeof nextCta).toBe('string');
      expect((nextCta as string).length).toBe(40);
    }

    // Should never touch color/enum props even if the text matches.
    const enumRes = buildFindReplaceTextCommands(project, { find: 'center', replace: 'left' });
    expect(enumRes.commands).toEqual([]);

    // Caption text clamps cleanly at 500 chars.
    const cap = project.clips.clip_cap1 as CaptionClip;
    cap.text = 'Short caption token';
    const capRes = buildFindReplaceTextCommands(project, {
      find: 'token',
      replace: 'Z'.repeat(520),
    });
    expect(capRes.truncatedCount).toBe(1);
    expect(capRes.commands).toHaveLength(1);
    const capCmd = capRes.commands[0];
    if (capCmd && capCmd.op === 'caption.text') {
      expect(capCmd.text.length).toBe(500);
    }

    // Identical find/replace produces no commands.
    const noopRes = buildFindReplaceTextCommands(project, {
      find: 'Launch',
      replace: 'Launch',
      caseSensitive: true,
    });
    expect(noopRes.commands).toEqual([]);
    expect(noopRes.matchCount).toBe(0);
    expect(noopRes.clipCount).toBe(0);
  });

  it('commits cleanly and restores everything in a single undo step', () => {
    const project = makeFixture();
    const originalSnap = structuredClone(project);
    const state = initialState(project);

    const res = buildFindReplaceTextCommands(state.project, {
      find: 'launch',
      replace: 'debut',
      wholeWord: true,
    });
    expect(res.commands.length).toBe(3);

    const committed = commit(
      state,
      {
        projectId: state.project.id,
        expectedRevision: state.project.revision,
        requestId: 'req_replace1',
        commands: res.commands,
        label: 'Replace text',
      },
      { kind: 'user' },
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    const after = committed.value.state.project;
    expect((after.clips.clip_cap1 as CaptionClip).text).toBe('Re-launching soon — debut your demo today!');
    expect((after.clips.clip_title1 as MotionClip).props.text).toBe('Autumn debut Sale');
    expect((after.clips.clip_title1 as MotionClip).props.subtitle).toBe('Save big on our debut bundle');
    expect((after.clips.clip_end1 as MotionClip).props.headline).toBe('Join the debut today');

    const undone = undo(committed.value.state, {
      projectId: after.id,
      expectedRevision: after.revision,
      requestId: 'req_undo1',
    });
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;

    expect(undone.value.state.project.clips).toEqual(originalSnap.clips);
  });
});
