import { describe, expect, it } from 'vitest';
import { CommandSchema } from './commands';
import type { MotionClip, Preset } from './model';
import { checkOccupancy } from './occupancy';
import { buildSceneComposeCommands, SCENE_COMPOSE_LAYOUTS } from './sceneComposer';
import { commit, createProject, initialState, newId } from './writer';

function trackIndexOf(tracks: { id: string }[], id: string): number {
  return tracks.findIndex((t) => t.id === id);
}

function getMotionClips(clips: Record<string, { kind: string }>): MotionClip[] {
  return Object.values(clips).filter((c): c is MotionClip => c.kind === 'motion');
}

describe('buildSceneComposeCommands', () => {
  for (const preset of ['16:9', '9:16'] as const satisfies readonly Preset[]) {
    for (const layout of SCENE_COMPOSE_LAYOUTS) {
      it(`composes ${layout} on ${preset} with valid commands, zero overlap, and camera on top`, () => {
        const project = createProject({ name: `Test ${layout} ${preset}`, preset });
        const plan = buildSceneComposeCommands(project, {
          layout,
          start: 0,
          length: 90,
          title: 'Build faster with clarity',
          subtitle: 'Ready to ship',
          bgColor: '#0b1020',
          accentColor: '#3b82f6',
          textColor: '#f8fafc',
          includeCamera: true,
        });

        expect(plan.commands.length).toBeGreaterThan(0);
        expect(plan.clipIds.length).toBeGreaterThan(0);
        expect(plan.trackIds.length).toBeGreaterThan(0);
        expect(plan.summary.length).toBeGreaterThan(0);

        for (const cmd of plan.commands) {
          expect(CommandSchema.safeParse(cmd).success).toBe(true);
        }

        const result = commit(
          initialState(project),
          {
            projectId: project.id,
            expectedRevision: project.revision,
            requestId: newId('req'),
            commands: plan.commands,
            label: `Compose ${layout}`,
          },
          { kind: 'user' },
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;

        const next = result.value.state.project;
        expect(checkOccupancy(next)).toBeUndefined();

        const motionClips = getMotionClips(next.clips);
        const cameraClips = motionClips.filter(
          (c) => c.component.type === 'template' && c.component.id === 'camera',
        );
        const contentClips = motionClips.filter(
          (c) => !(c.component.type === 'template' && c.component.id === 'camera'),
        );

        expect(cameraClips).toHaveLength(1);
        const camClip = cameraClips[0] as MotionClip;
        const camIdx = trackIndexOf(next.tracks, camClip.trackId);
        expect(camIdx).toBeGreaterThanOrEqual(0);
        for (const content of contentClips) {
          expect(camIdx).toBeGreaterThan(trackIndexOf(next.tracks, content.trackId));
        }

        const bgClip = contentClips.find(
          (c) => c.component.type === 'template' && c.component.id === 'background',
        );
        expect(bgClip).toBeDefined();
        if (bgClip) {
          const bgIdx = trackIndexOf(next.tracks, bgClip.trackId);
          for (const other of contentClips) {
            if (other.id === bgClip.id) continue;
            expect(trackIndexOf(next.tracks, other.trackId)).toBeGreaterThan(bgIdx);
          }
        }
      });
    }
  }

  it('uses expected headline font sizes for heroTitle and uiShowcase across presets', () => {
    for (const [preset, heroSize, showcaseSize] of [
      ['16:9', 104, 72],
      ['9:16', 82, 58],
    ] as const) {
      const heroProject = createProject({ name: 'Hero', preset });
      const heroPlan = buildSceneComposeCommands(heroProject, {
        layout: 'heroTitle',
        start: 0,
        length: 90,
        title: 'Headline',
      });
      const heroText = heroPlan.commands.find(
        (c) =>
          c.op === 'clip.add' &&
          c.clip.kind === 'motion' &&
          c.clip.component.type === 'template' &&
          c.clip.component.id === 'typeText',
      );
      expect(
        heroText?.op === 'clip.add' && heroText.clip.kind === 'motion' && heroText.clip.props.fontSize,
      ).toBe(heroSize);

      const uiProject = createProject({ name: 'UI', preset });
      const uiPlan = buildSceneComposeCommands(uiProject, {
        layout: 'uiShowcase',
        start: 0,
        length: 90,
        title: 'UI Headline',
      });
      const uiText = uiPlan.commands.find(
        (c) =>
          c.op === 'clip.add' &&
          c.clip.kind === 'motion' &&
          c.clip.component.type === 'template' &&
          c.clip.component.id === 'typeText',
      );
      expect(uiText?.op === 'clip.add' && uiText.clip.kind === 'motion' && uiText.clip.props.fontSize).toBe(
        showcaseSize,
      );
    }
  });

  it('omits camera clip and keys when includeCamera is false', () => {
    const project = createProject({ name: 'No cam', preset: '16:9' });
    const plan = buildSceneComposeCommands(project, {
      layout: 'closingCard',
      start: 0,
      length: 60,
      includeCamera: false,
    });
    expect(
      plan.commands.some(
        (c) =>
          c.op === 'clip.add' &&
          c.clip.kind === 'motion' &&
          c.clip.component.type === 'template' &&
          c.clip.component.id === 'camera',
      ),
    ).toBe(false);
    expect(plan.commands.some((c) => c.op === 'key.set')).toBe(false);

    const res = commit(
      initialState(project),
      {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: plan.commands,
      },
      { kind: 'user' },
    );
    expect(res.ok).toBe(true);
  });

  it('reuses tracks cleanly for sequential scenes and avoids overlaps for colliding ranges', () => {
    let state = initialState(createProject({ name: 'Seq', preset: '16:9' }));

    const scene1 = buildSceneComposeCommands(state.project, {
      layout: 'heroTitle',
      start: 0,
      length: 90,
      title: 'Scene 1',
      subtitle: 'Opening',
    });
    const r1 = commit(
      state,
      {
        projectId: state.project.id,
        expectedRevision: state.project.revision,
        requestId: newId('req'),
        commands: scene1.commands,
      },
      { kind: 'user' },
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    state = r1.value.state;
    const trackCountAfter1 = state.project.tracks.length;

    // Non-overlapping follow-up scene reuses every track.
    const scene2 = buildSceneComposeCommands(state.project, {
      layout: 'closingCard',
      start: 90,
      length: 90,
      title: 'Scene 2',
      subtitle: 'Try now',
    });
    expect(scene2.commands.filter((c) => c.op === 'track.add')).toHaveLength(0);
    const r2 = commit(
      state,
      {
        projectId: state.project.id,
        expectedRevision: state.project.revision,
        requestId: newId('req'),
        commands: scene2.commands,
      },
      { kind: 'user' },
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    state = r2.value.state;
    expect(state.project.tracks.length).toBe(trackCountAfter1);

    // Mixed layout needing content2 keeps existing Camera strictly on top.
    const scene3 = buildSceneComposeCommands(state.project, {
      layout: 'twoUpCompare',
      start: 180,
      length: 90,
      title: 'Compare',
    });
    const r3 = commit(
      state,
      {
        projectId: state.project.id,
        expectedRevision: state.project.revision,
        requestId: newId('req'),
        commands: scene3.commands,
      },
      { kind: 'user' },
    );
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    state = r3.value.state;
    expect(checkOccupancy(state.project)).toBeUndefined();

    const motionClips = getMotionClips(state.project.clips);
    const maxCamIdx = Math.max(
      ...motionClips
        .filter((c) => c.component.type === 'template' && c.component.id === 'camera')
        .map((c) => trackIndexOf(state.project.tracks, c.trackId)),
    );
    for (const content of motionClips.filter(
      (c) => !(c.component.type === 'template' && c.component.id === 'camera'),
    )) {
      expect(maxCamIdx).toBeGreaterThan(trackIndexOf(state.project.tracks, content.trackId));
    }

    // Overlapping window adds non-colliding tracks cleanly.
    const overlapping = buildSceneComposeCommands(state.project, {
      layout: 'heroTitle',
      start: 30,
      length: 60,
      title: 'Overlay beat',
    });
    expect(overlapping.commands.filter((c) => c.op === 'track.add').length).toBeGreaterThan(0);
    const r4 = commit(
      state,
      {
        projectId: state.project.id,
        expectedRevision: state.project.revision,
        requestId: newId('req'),
        commands: overlapping.commands,
      },
      { kind: 'user' },
    );
    expect(r4.ok).toBe(true);
    if (!r4.ok) return;
    expect(checkOccupancy(r4.value.state.project)).toBeUndefined();
  });

  it('balances twoUpCompare side-by-side on 16:9 and stacked vertically on 9:16', () => {
    const p16 = createProject({ name: '16:9', preset: '16:9' });
    const plan16 = buildSceneComposeCommands(p16, { layout: 'twoUpCompare', start: 0, length: 90 });
    const panels16 = plan16.commands.filter(
      (c): c is Extract<typeof c, { op: 'clip.add' }> =>
        c.op === 'clip.add' &&
        c.clip.kind === 'motion' &&
        c.clip.component.type === 'template' &&
        c.clip.component.id === 'uiPanel',
    );
    expect(panels16).toHaveLength(2);
    const [l16, r16] = panels16.map((p) => (p.clip as MotionClip).props);
    expect(Number(l16?.x)).toBeLessThan(0);
    expect(Number(r16?.x)).toBeGreaterThan(0);
    expect(Number(l16?.y)).toBe(Number(r16?.y));

    const p9 = createProject({ name: '9:16', preset: '9:16' });
    const plan9 = buildSceneComposeCommands(p9, { layout: 'twoUpCompare', start: 0, length: 90 });
    const panels9 = plan9.commands.filter(
      (c): c is Extract<typeof c, { op: 'clip.add' }> =>
        c.op === 'clip.add' &&
        c.clip.kind === 'motion' &&
        c.clip.component.type === 'template' &&
        c.clip.component.id === 'uiPanel',
    );
    expect(panels9).toHaveLength(2);
    const [t9, b9] = panels9.map((p) => (p.clip as MotionClip).props);
    expect(Number(t9?.x)).toBe(0);
    expect(Number(b9?.x)).toBe(0);
    expect(Number(t9?.y)).toBeLessThan(Number(b9?.y));
    // Verify vertical gutter between stacked cards: bottom edge of top card < top edge of bottom card.
    const topBottomEdge = Number(t9?.y) + Number(t9?.height) / 2;
    const bottomTopEdge = Number(b9?.y) - Number(b9?.height) / 2;
    expect(bottomTopEdge - topBottomEdge).toBeGreaterThan(0);
  });

  it('handles length: 1 without duplicate keyframe errors and preserves purity', () => {
    const project = createProject({ name: 'Short', preset: '16:9' });
    const snapshot = structuredClone(project);
    const plan = buildSceneComposeCommands(project, {
      layout: 'uiShowcase',
      start: 0,
      length: 1,
      title: 'Flash',
      includeCamera: true,
    });
    expect(project).toEqual(snapshot);
    const res = commit(
      initialState(project),
      {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: plan.commands,
      },
      { kind: 'user' },
    );
    expect(res.ok).toBe(true);
  });
});
