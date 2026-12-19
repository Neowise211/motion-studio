// M4 locked acceptance: generated components are defined through commands (server-prepared), and their clips are
// trimmed, split, moved and concatenated like footage; a split piece continues the animation.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Clip, sourceFrameAt } from '@motion-studio/core';
import { compileDefinition, createSceneRunner } from '@motion-studio/sandbox';
import { createApp } from '@motion-studio/server';
import { describe, expect, it } from 'vitest';
import { apply, expectError, projectWithVideo, rid, trackId, tryApply } from '../helpers';

const SOURCE = `
import { interpolate } from 'remotion';
export default function Wipe({ frame, duration, props }) {
  const x = interpolate(frame, [0, duration - 1], [0, 100]);
  return <div style={{ width: x + '%', backgroundColor: props.color }}>{props.label + ' ' + Math.round(x)}</div>;
}`;
const FIELDS = {
  label: { type: 'text', default: 'Wipe', maxLength: 40, multiline: false },
  color: { type: 'color', default: '#6d8dff' },
} as const;

function genClip(trackIdValue: string, id: string, start: number, length: number): Clip {
  return {
    id,
    kind: 'motion',
    trackId: trackIdValue,
    start,
    length,
    in: 0,
    values: {},
    keys: {},
    component: { type: 'generated', id: 'cmp_wipe' },
    props: {},
    designDurationInFrames: length,
  };
}

describe('M4 generated clips behave like footage', () => {
  it('rejects an unprepared motion.define and accepts a prepared one', () => {
    const s = projectWithVideo();
    const define = {
      op: 'motion.define' as const,
      id: 'cmp_wipe',
      name: 'Wipe',
      source: SOURCE,
      fields: FIELDS,
    };
    expectError(tryApply(s, [define]), 'COMPILE_ERROR');
    const compiled = compileDefinition(SOURCE);
    if (!compiled.ok) throw new Error('compile failed');
    const s2 = apply(s, [define], { cmp_wipe: { compiled: compiled.value.compiled } });
    expect(s2.project.components.cmp_wipe?.compiled.length).toBeGreaterThan(0);
    expect(s2.project.components.cmp_wipe?.fields).toEqual(FIELDS);
  });

  it('trims, splits, moves and concatenates; the split piece continues the animation', async () => {
    const compiled = compileDefinition(SOURCE);
    if (!compiled.ok) throw new Error('compile failed');
    let s = projectWithVideo();
    const ov = trackId(s.project, 'overlay');
    s = apply(
      s,
      [
        { op: 'motion.define', id: 'cmp_wipe', name: 'Wipe', source: SOURCE, fields: FIELDS },
        { op: 'clip.add', clip: genClip(ov, 'clip_g1', 0, 60) },
        { op: 'clip.add', clip: genClip(ov, 'clip_g2', 100, 60) },
      ],
      { cmp_wipe: { compiled: compiled.value.compiled } },
    );
    s = apply(s, [{ op: 'clip.split', id: 'clip_g1', at: 20, rightId: 'clip_g1b' }]);
    s = apply(s, [{ op: 'clip.trim', id: 'clip_g2', start: 110, length: 40 }]);
    s = apply(s, [{ op: 'clip.move', id: 'clip_g1b', trackId: ov, start: 300 }]);
    s = apply(s, [{ op: 'clips.concat', ids: ['clip_g2', 'clip_g1', 'clip_g1b'], trackId: ov, start: 0 }]);
    const right = s.project.clips.clip_g1b as Clip;
    expect(right).toMatchObject({ in: 20, length: 40, designDurationInFrames: 60 });

    const runner = await createSceneRunner();
    const code = s.project.components.cmp_wipe?.compiled as string;
    const at = (frame: number) => {
      runner.beginFrame();
      const res = runner.render(code, {
        frame,
        duration: 60,
        fps: 30,
        width: 1920,
        height: 1080,
        props: { label: 'Wipe', color: '#6d8dff' },
      });
      if (!res.ok) throw new Error(res.error.message);
      return JSON.stringify(res.value);
    };
    // The right piece's first timeline frame shows source frame 20 of the original animation, not frame 0.
    expect(at(sourceFrameAt(right, right.start))).toBe(at(20));
    expect(at(sourceFrameAt(right, right.start))).not.toBe(at(0));
  });

  it('compiles motion.define on the server and reports compile errors with diagnostics', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-m4-'));
    const app = await createApp({ dataDir: dir });
    const headers = { host: '127.0.0.1:4317' };
    const p = (
      await app.inject({
        method: 'POST',
        url: '/api/projects',
        headers,
        payload: { name: 'g', preset: '16:9' },
      })
    ).json().project;
    const post = (source: string, expectedRevision: number) =>
      app.inject({
        method: 'POST',
        url: `/api/projects/${p.id}/edits`,
        headers,
        payload: {
          projectId: p.id,
          expectedRevision,
          requestId: rid(),
          commands: [{ op: 'motion.define', id: 'cmp_wipe', name: 'Wipe', source, fields: FIELDS }],
        },
      });
    const bad = await post(`import fs from 'fs';\nexport default function S(){ return <div/> }`, p.revision);
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('COMPILE_ERROR');
    const good = await post(SOURCE, p.revision);
    expect(good.statusCode).toBe(200);
    const got = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}`, headers })).json();
    expect(got.project.components.cmp_wipe.compiled.length).toBeGreaterThan(0);
    // Clients can never supply compiled code.
    const forged = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/edits`,
      headers,
      payload: {
        projectId: p.id,
        expectedRevision: got.project.revision,
        requestId: rid(),
        commands: [
          { op: 'motion.define', id: 'cmp_x', name: 'X', source: SOURCE, fields: FIELDS, compiled: 'evil()' },
        ],
      },
    });
    expect(forged.statusCode).toBe(422);
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
