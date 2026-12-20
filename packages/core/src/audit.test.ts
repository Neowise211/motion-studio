import { describe, expect, it } from 'vitest';
import { auditProject, wcagContrastRatio } from './audit';
import { type Command, type MotionClip, newId, type Project, type Track } from './index';
import { createProject, simulate } from './writer';

function buildProject(preset: '16:9' | '9:16', commands: Command[], base?: Project): Project {
  const project = base ?? createProject({ name: 'Audit Test', preset });
  const res = simulate(project, commands);
  if (!res.ok) throw new Error(`simulate failed: ${res.error.code}: ${res.error.message}`);
  return res.value.project;
}

function trackIdOf(project: Project, kind: Track['kind']): string {
  const t = project.tracks.find((tr) => tr.kind === kind);
  if (!t) throw new Error(`Missing ${kind} track`);
  return t.id;
}

function templateClip(
  trackId: string,
  templateId: string,
  opts: {
    id?: string;
    start?: number;
    length?: number;
    props?: MotionClip['props'];
    values?: MotionClip['values'];
    keys?: MotionClip['keys'];
  } = {},
): MotionClip {
  const length = opts.length ?? 90;
  return {
    id: opts.id ?? newId('clip'),
    trackId,
    kind: 'motion',
    start: opts.start ?? 0,
    length,
    in: 0,
    designDurationInFrames: Math.max(length, 90),
    component: { type: 'template', id: templateId },
    props: opts.props ?? {},
    values: opts.values ?? {},
    keys: opts.keys ?? {},
  };
}

describe('wcagContrastRatio', () => {
  it('computes expected WCAG 2.1 ratios', () => {
    expect(wcagContrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(wcagContrastRatio('#777777', '#777777')).toBeCloseTo(1, 2);
    expect(wcagContrastRatio('#fff', '#101014')).toBeGreaterThan(18);
  });
});

describe('auditProject', () => {
  it('scores a clean well-designed 16:9 project >= 90 (grade A)', () => {
    const base = createProject({ name: 'Clean Project', preset: '16:9' });
    const videoId = trackIdOf(base, 'video');
    const overlayId = trackIdOf(base, 'overlay');
    const camTrackId = newId('trk');

    const project = buildProject(
      '16:9',
      [
        { op: 'track.add', id: camTrackId, kind: 'overlay', name: 'Camera' },
        {
          op: 'clip.add',
          clip: templateClip(videoId, 'background', {
            start: 0,
            length: 120,
            props: { mode: 'solid', color: '#101014' },
          }),
        },
        {
          op: 'clip.add',
          clip: templateClip(overlayId, 'typeText', {
            start: 0,
            length: 90,
            props: { text: 'Clear headline', fontSize: 96, color: '#ffffff', transparent: true },
            keys: {
              opacity: [
                { at: 0, value: 0, ease: 'easeOut' },
                { at: 45, value: 1, ease: 'linear' },
              ],
            },
          }),
        },
        {
          op: 'clip.add',
          clip: templateClip(camTrackId, 'camera', {
            start: 0,
            length: 90,
          }),
        },
      ],
      base,
    );

    const start = performance.now();
    const result = auditProject(project);
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(50);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.grade).toBe('A');
    expect(result.issues).toEqual([]);
  });

  it('flags tiny typography on 16:9 and 9:16', () => {
    const hdBase = createProject({ name: 'Tiny Text HD', preset: '16:9' });
    const hdOverlay = trackIdOf(hdBase, 'overlay');
    const hdClip = templateClip(hdOverlay, 'typeText', {
      props: { text: 'Too small', fontSize: 32 },
    });
    const hdAudit = auditProject(buildProject('16:9', [{ op: 'clip.add', clip: hdClip }], hdBase));
    expect(hdAudit.issues.some((i) => i.category === 'typography' && i.clipId === hdClip.id)).toBe(true);

    const vertBase = createProject({ name: 'Tiny Text Vertical', preset: '9:16' });
    const vertOverlay = trackIdOf(vertBase, 'overlay');
    const vertClip = templateClip(vertOverlay, 'typeText', {
      props: { text: 'Too small', fontSize: 36 },
    });
    const vertAudit = auditProject(buildProject('9:16', [{ op: 'clip.add', clip: vertClip }], vertBase));
    expect(vertAudit.issues.some((i) => i.category === 'typography' && i.clipId === vertClip.id)).toBe(true);
  });

  it('flags tiny UI panels under 35% of frame width', () => {
    const base = createProject({ name: 'Tiny UI', preset: '16:9' });
    const overlayId = trackIdOf(base, 'overlay');
    const panel = templateClip(overlayId, 'uiPanel', {
      props: { width: 400, fontSize: 30 },
    });
    const audit = auditProject(buildProject('16:9', [{ op: 'clip.add', clip: panel }], base));
    expect(audit.issues.some((i) => i.category === 'layout' && i.clipId === panel.id)).toBe(true);
  });

  it('flags safe-area clipping when positioned beyond 45% offset from center', () => {
    const base = createProject({ name: 'Safe Area', preset: '16:9' });
    const overlayId = trackIdOf(base, 'overlay');
    const clip = templateClip(overlayId, 'typeText', {
      props: { text: 'Edge text', fontSize: 72 },
      values: { x: 920, y: 0 },
    });
    const audit = auditProject(buildProject('16:9', [{ op: 'clip.add', clip }], base));
    expect(audit.issues.some((i) => i.category === 'safe-area' && i.clipId === clip.id)).toBe(true);
  });

  it('flags dead static stretches over 120 frames with no entrances, transitions, or keyframes', () => {
    const base = createProject({ name: 'Static Pacing', preset: '16:9' });
    const videoId = trackIdOf(base, 'video');
    const clip = templateClip(videoId, 'background', {
      start: 0,
      length: 180,
      props: { mode: 'solid', color: '#101014' },
    });
    const audit = auditProject(buildProject('16:9', [{ op: 'clip.add', clip }], base));
    expect(audit.issues.some((i) => i.category === 'pacing' && i.frame === 0)).toBe(true);
  });

  it('flags camera clip placed below content tracks', () => {
    const base = createProject({ name: 'Camera Bug', preset: '16:9' });
    const videoId = trackIdOf(base, 'video');
    const overlayId = trackIdOf(base, 'overlay');
    const camClip = templateClip(videoId, 'camera', { start: 0, length: 90 });
    const textClip = templateClip(overlayId, 'typeText', {
      start: 0,
      length: 90,
      props: { text: 'Above camera', fontSize: 80 },
    });
    const audit = auditProject(
      buildProject(
        '16:9',
        [
          { op: 'clip.add', clip: camClip },
          { op: 'clip.add', clip: textClip },
        ],
        base,
      ),
    );
    expect(audit.issues.some((i) => i.category === 'layering' && i.clipId === camClip.id)).toBe(true);
  });

  it('flags low-contrast text over underlying background clip (WCAG < 4.5:1)', () => {
    const base = createProject({ name: 'Low Contrast', preset: '16:9' });
    const videoId = trackIdOf(base, 'video');
    const overlayId = trackIdOf(base, 'overlay');
    const bg = templateClip(videoId, 'background', {
      start: 0,
      length: 90,
      props: { mode: 'solid', color: '#222228' },
    });
    const text = templateClip(overlayId, 'typeText', {
      start: 0,
      length: 90,
      props: { text: 'Hard to read', fontSize: 80, color: '#333344', transparent: true },
    });
    const audit = auditProject(
      buildProject(
        '16:9',
        [
          { op: 'clip.add', clip: bg },
          { op: 'clip.add', clip: text },
        ],
        base,
      ),
    );
    const issue = audit.issues.find((i) => i.category === 'contrast' && i.clipId === text.id);
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('error');
    expect(issue?.message).toMatch(/4\.5:1/);
  });

  it('flags accidental 1-3 frame gaps between consecutive background clips', () => {
    const base = createProject({ name: 'BG Gap', preset: '16:9' });
    const videoId = trackIdOf(base, 'video');
    const first = templateClip(videoId, 'background', {
      start: 0,
      length: 60,
      props: { mode: 'solid', color: '#101014' },
    });
    const second = templateClip(videoId, 'background', {
      start: 61, // 1-frame gap at frame 60
      length: 60,
      props: { mode: 'solid', color: '#181820' },
    });
    const audit = auditProject(
      buildProject(
        '16:9',
        [
          { op: 'clip.add', clip: first },
          { op: 'clip.add', clip: second },
        ],
        base,
      ),
    );
    expect(
      audit.issues.some((i) => i.category === 'continuity' && i.frame === 60 && i.clipId === first.id),
    ).toBe(true);
  });
});
