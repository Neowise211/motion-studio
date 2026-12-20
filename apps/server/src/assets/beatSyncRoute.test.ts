import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_CATALOG, materializeProps, newId } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { planAudioSync } from './beatSyncRoute';

const installed = ['ffmpeg', 'ffprobe'].every(
  (bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0,
);

function makeClickWav() {
  return spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=sin(2*PI*880*t)*lt(mod(t\\,0.5)\\,0.01):s=8000:d=4',
      '-f',
      'wav',
      '-',
    ],
    { windowsHide: true },
  ).stdout;
}

describe('audio-sync/plan', () => {
  it('plans pulse, snap, and markers read-only using an injected beat analyzer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'beatsync-unit-'));
    const app = await createApp({ dataDir: dir });
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: { name: 'BeatSync Unit', preset: '16:9' },
      });
      const project = created.json().project;
      const audioAsset = {
        id: 'ast_audio1',
        name: 'track.wav',
        sha256: 'a'.repeat(64),
        mime: 'audio/wav',
        kind: 'audio' as const,
        length: 120,
      };
      const withAssets = {
        ...project,
        assets: { [audioAsset.id]: audioAsset },
        clips: {
          clip_audio: {
            id: 'clip_audio',
            trackId: project.tracks[2].id,
            kind: 'audio' as const,
            assetId: audioAsset.id,
            start: 10,
            in: 0,
            length: 120,
            values: {},
            keys: {},
          },
          clip_vis: {
            id: 'clip_vis',
            trackId: project.tracks[0].id,
            kind: 'motion' as const,
            start: 12,
            in: 0,
            length: 60,
            designDurationInFrames: 120,
            component: { type: 'builtin' as const, id: 'title' as const },
            props: materializeProps(BUILTIN_CATALOG.title.fields),
            values: {},
            keys: {},
          },
        },
      };

      const fakeAnalyze = async () => ({
        bpm: 120,
        beats: [0, 0.5, 1, 1.5, 2, 2.5],
        onsets: [0, 0.5, 1, 1.5, 2, 2.5],
      });

      const pulse = await planAudioSync(
        dir,
        withAssets,
        {
          audioAssetId: audioAsset.id,
          clipIds: ['clip_vis'],
          mode: 'pulse',
          preset: 'scalePop',
          intensity: 0.75,
        },
        fakeAnalyze,
      );
      expect(pulse.bpm).toBe(120);
      expect(pulse.beats).toEqual([10, 25, 40, 55, 70, 85]);
      expect(pulse.commands.length).toBeGreaterThan(0);
      expect(pulse.commands.every((c) => c.op === 'key.set')).toBe(true);
      expect(pulse.summary.mode).toBe('pulse');

      const snap = await planAudioSync(
        dir,
        withAssets,
        {
          audioAssetId: audioAsset.id,
          clipIds: ['clip_vis'],
          mode: 'snap',
          maxShiftFrames: 6,
        },
        fakeAnalyze,
      );
      expect(snap.commands).toEqual([
        { op: 'clip.move', id: 'clip_vis', trackId: project.tracks[0].id, start: 10 },
      ]);

      const markers = await planAudioSync(
        dir,
        withAssets,
        {
          audioAssetId: audioAsset.id,
          clipIds: [],
          mode: 'markers',
          beatsPerBar: 4,
          everyNthBeat: 2,
        },
        fakeAnalyze,
      );
      expect(markers.commands).toHaveLength(3);
      expect(markers.commands.map((c) => (c.op === 'marker.set' ? [c.at, c.label] : []))).toEqual([
        [10, 'Bar 1'],
        [40, 'Beat 3'],
        [70, 'Bar 2'],
      ]);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!installed)(
    'serves POST /api/projects/:projectId/audio-sync/plan read-only and commits cleanly',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'beatsync-route-'));
      const app = await createApp({ dataDir: dir });
      try {
        const created = await app.inject({
          method: 'POST',
          url: '/api/projects',
          payload: { name: 'BeatSync HTTP', preset: '16:9' },
        });
        const project = created.json().project;
        const base = `/api/projects/${project.id}`;

        const upload = await app.inject({
          method: 'POST',
          url: `${base}/assets?name=clicks.wav`,
          headers: { 'content-type': 'audio/wav' },
          payload: makeClickWav(),
        });
        expect(upload.statusCode).toBe(200);
        const asset = upload.json().asset;
        const revAfterUpload = upload.json().revision;

        const addClips = await app.inject({
          method: 'POST',
          url: `${base}/edits`,
          payload: {
            projectId: project.id,
            expectedRevision: revAfterUpload,
            requestId: newId('req'),
            commands: [
              {
                op: 'clip.add',
                clip: {
                  id: 'clip_audio',
                  trackId: project.tracks[2].id,
                  kind: 'audio',
                  assetId: asset.id,
                  start: 0,
                  in: 0,
                  length: asset.length,
                  values: {},
                  keys: {},
                },
              },
              {
                op: 'clip.add',
                clip: {
                  id: 'clip_title',
                  trackId: project.tracks[0].id,
                  kind: 'motion',
                  start: 0,
                  in: 0,
                  length: 90,
                  designDurationInFrames: 90,
                  component: { type: 'builtin', id: 'title' },
                  props: materializeProps(BUILTIN_CATALOG.title.fields),
                  values: {},
                  keys: {},
                },
              },
            ],
          },
        });
        expect(addClips.statusCode).toBe(200);
        const revBeforePlan = addClips.json().revision;

        const missingAsset = await app.inject({
          method: 'POST',
          url: `${base}/audio-sync/plan`,
          payload: { audioAssetId: 'ast_missing', mode: 'markers' },
        });
        expect(missingAsset.statusCode).toBe(404);

        const planRes = await app.inject({
          method: 'POST',
          url: `${base}/audio-sync/plan`,
          payload: {
            audioAssetId: asset.id,
            clipIds: ['clip_title'],
            mode: 'pulse',
            preset: 'scalePop',
            intensity: 0.7,
          },
        });
        expect(planRes.statusCode).toBe(200);
        const plan = planRes.json();
        expect(plan.bpm).toBe(120);
        expect(plan.beats).toEqual([0, 15, 30, 45, 60, 75, 90, 105]);
        expect(plan.commands.length).toBeGreaterThan(0);
        expect(plan.summary.commandCount).toBe(plan.commands.length);

        // Verify read-only: revision unchanged after calling plan.
        const checkProj = await app.inject({ url: base });
        expect(checkProj.json().project.revision).toBe(revBeforePlan);

        // Apply returned commands cleanly via /edits.
        const applyRes = await app.inject({
          method: 'POST',
          url: `${base}/edits`,
          payload: {
            projectId: project.id,
            expectedRevision: revBeforePlan,
            requestId: newId('req'),
            commands: plan.commands,
            label: 'Apply beat pulse',
          },
        });
        expect(applyRes.statusCode).toBe(200);
        expect(applyRes.json().revision).toBe(revBeforePlan + 1);
      } finally {
        await app.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
});
