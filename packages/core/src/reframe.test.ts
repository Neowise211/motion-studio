import { describe, expect, it } from 'vitest';
import { CommandSchema } from './commands';
import { type MotionClip, PRESET_SIZE, type Project, type Track } from './model';
import { buildReframeCommands } from './reframe';
import { commit, createProject, initialState, newId, simulate } from './writer';

function trackIdOf(project: Project, kind: Track['kind']): string {
  const t = project.tracks.find((tr) => tr.kind === kind);
  if (!t) throw new Error(`Missing ${kind} track`);
  return t.id;
}

function makeSceneProject(preset: '16:9' | '9:16'): {
  project: Project;
  textId: string;
  panelId: string;
  camId: string;
} {
  const base = createProject({ name: 'Reframe Test', preset });
  const videoId = trackIdOf(base, 'video');
  const overlayId = trackIdOf(base, 'overlay');
  const panelTrackId = newId('trk');
  const camTrackId = newId('trk');
  const textId = newId('clip');
  const panelId = newId('clip');
  const camId = newId('clip');

  const isLandscape = preset === '16:9';
  const textClip: MotionClip = {
    id: textId,
    trackId: overlayId,
    kind: 'motion',
    start: 0,
    length: 90,
    in: 0,
    designDurationInFrames: 90,
    component: { type: 'template', id: 'typeText' },
    props: { text: 'Reframe me', fontSize: isLandscape ? 96 : 64, padding: 64 },
    values: { x: isLandscape ? 600 : 300, y: isLandscape ? -200 : -400 },
    keys: {
      x: [
        { at: 0, value: isLandscape ? -800 : -420, ease: 'easeOut' },
        { at: 45, value: isLandscape ? 800 : 420, ease: 'linear' },
      ],
    },
  };
  const panelClip: MotionClip = {
    id: panelId,
    trackId: panelTrackId,
    kind: 'motion',
    start: 0,
    length: 90,
    in: 0,
    designDurationInFrames: 90,
    component: { type: 'template', id: 'uiPanel' },
    props: {
      width: isLandscape ? 1200 : 900,
      height: isLandscape ? 600 : 900,
      fontSize: isLandscape ? 32 : 28,
      x: isLandscape ? 400 : 200,
      y: isLandscape ? 150 : 300,
    },
    values: {},
    keys: {},
  };
  const camClip: MotionClip = {
    id: camId,
    trackId: camTrackId,
    kind: 'motion',
    start: 0,
    length: 90,
    in: 0,
    designDurationInFrames: 90,
    component: { type: 'template', id: 'camera' },
    props: { originX: isLandscape ? 200 : 100, originY: isLandscape ? -100 : -200 },
    values: {},
    keys: {},
  };
  const bgClip: MotionClip = {
    id: newId('clip'),
    trackId: videoId,
    kind: 'motion',
    start: 0,
    length: 90,
    in: 0,
    designDurationInFrames: 90,
    component: { type: 'template', id: 'background' },
    props: { mode: 'solid', color: '#101014' },
    values: {},
    keys: {},
  };

  const sim = simulate(base, [
    { op: 'track.add', id: panelTrackId, kind: 'overlay', name: 'Panel' },
    { op: 'track.add', id: camTrackId, kind: 'overlay', name: 'Camera' },
    { op: 'clip.add', clip: bgClip },
    { op: 'clip.add', clip: textClip },
    { op: 'clip.add', clip: panelClip },
    { op: 'clip.add', clip: camClip },
  ]);
  if (!sim.ok) throw new Error(`${sim.error.code}: ${sim.error.message}`);
  return { project: sim.value.project, textId, panelId, camId };
}

describe('buildReframeCommands', () => {
  it('returns empty commands with a warning when already in target preset', () => {
    const project = createProject({ name: 'Same Preset', preset: '16:9' });
    const plan = buildReframeCommands(project, '16:9');
    expect(plan.targetPreset).toBe('16:9');
    expect(plan.commands).toEqual([]);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });

  it('adapts 16:9 -> 9:16 with valid commands that commit cleanly inside target bounds', () => {
    const { project, textId, panelId, camId } = makeSceneProject('16:9');
    const plan = buildReframeCommands(project, '9:16');
    const target = PRESET_SIZE['9:16'];
    const maxSafeX = Math.floor(target.width * 0.42);
    const maxSafeY = Math.floor(target.height * 0.42);

    expect(plan.targetPreset).toBe('9:16');
    expect(plan.commands.length).toBeGreaterThan(0);
    for (const cmd of plan.commands) {
      expect(() => CommandSchema.parse(cmd)).not.toThrow();
    }

    const committed = commit(
      initialState(project),
      {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: newId('req'),
        commands: plan.commands,
        label: 'Reframe to 9:16',
      },
      { kind: 'user' },
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    const updated = committed.value.state.project;
    const text = updated.clips[textId] as MotionClip;
    const panel = updated.clips[panelId] as MotionClip;
    const cam = updated.clips[camId] as MotionClip;

    expect(Math.abs(text.values.x ?? 0)).toBeLessThanOrEqual(maxSafeX);
    expect(Math.abs(text.values.y ?? 0)).toBeLessThanOrEqual(maxSafeY);
    for (const k of text.keys.x ?? []) {
      expect(Math.abs(k.value)).toBeLessThanOrEqual(maxSafeX);
    }
    expect(Number(text.props.fontSize)).toBeLessThan(96);
    expect(Number(text.props.fontSize)).toBeGreaterThanOrEqual(42);

    expect(Number(panel.props.width)).toBeLessThanOrEqual(Math.floor(target.width * 0.9));
    expect(Number(panel.props.height)).toBeLessThanOrEqual(Math.floor(target.height * 0.85));
    expect(Math.abs(Number(panel.props.x ?? 0))).toBeLessThanOrEqual(maxSafeX);
    expect(Math.abs(Number(cam.props.originX ?? 0))).toBeLessThanOrEqual(maxSafeX);
  });

  it('adapts 9:16 -> 16:9 with valid commands that commit cleanly inside target bounds', () => {
    const { project, textId, panelId } = makeSceneProject('9:16');
    const plan = buildReframeCommands(project, '16:9');
    const target = PRESET_SIZE['16:9'];
    const maxSafeX = Math.floor(target.width * 0.42);
    const maxSafeY = Math.floor(target.height * 0.42);

    expect(plan.targetPreset).toBe('16:9');
    expect(plan.commands.length).toBeGreaterThan(0);
    for (const cmd of plan.commands) {
      expect(() => CommandSchema.parse(cmd)).not.toThrow();
    }

    const committed = commit(
      initialState(project),
      {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: newId('req'),
        commands: plan.commands,
        label: 'Reframe to 16:9',
      },
      { kind: 'user' },
    );
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    const updated = committed.value.state.project;
    const text = updated.clips[textId] as MotionClip;
    const panel = updated.clips[panelId] as MotionClip;

    expect(Math.abs(text.values.x ?? 0)).toBeLessThanOrEqual(maxSafeX);
    expect(Math.abs(text.values.y ?? 0)).toBeLessThanOrEqual(maxSafeY);
    expect(Number(text.props.fontSize)).toBeGreaterThan(64);

    expect(Number(panel.props.width)).toBeLessThanOrEqual(Math.floor(target.width * 0.9));
    expect(Number(panel.props.height)).toBeLessThanOrEqual(Math.floor(target.height * 0.85));
  });
});
