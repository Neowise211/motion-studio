import { join } from 'node:path';
import {
  audioBeatsToTimelineFrames,
  BeatPulseChannelSchema,
  BeatPulsePresetSchema,
  buildBeatMarkerCommands,
  buildBeatPulseCommands,
  buildSnapClipsToBeatsCommands,
  type Command,
  IdSchema,
  normalizeBeatFrames,
  type Project,
} from '@motion-studio/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { invalid, missing } from '../http/errors';
import type { DiskStore } from '../projects/store';
import { analyzeBeats } from './beats';

export const AUDIO_SYNC_BATCH_LIMIT = 100;

export const AudioSyncPlanBodySchema = z.strictObject({
  audioAssetId: IdSchema,
  clipIds: z.array(IdSchema).max(100).default([]),
  mode: z.enum(['pulse', 'snap', 'markers']),
  preset: BeatPulsePresetSchema.optional(),
  intensity: z.number().min(0).max(1).optional(),
  everyNthBeat: z.number().int().min(1).max(16).optional(),
  channel: BeatPulseChannelSchema.optional(),
  attackFrames: z.number().int().min(0).max(30).optional(),
  decayFrames: z.number().int().min(1).max(60).optional(),
  maxShiftFrames: z.number().int().min(0).max(60).optional(),
  snapEnd: z.boolean().optional(),
  beatsPerBar: z.number().int().min(1).max(16).optional(),
});
export type AudioSyncPlanBody = z.infer<typeof AudioSyncPlanBodySchema>;

export interface AudioSyncPlanResult {
  bpm: number;
  /** Detected beats mapped onto timeline frames (sorted unique integers). */
  beats: number[];
  /** Raw detected beat timestamps in seconds within the audio asset. */
  beatSeconds: number[];
  /** Ready-to-commit Command batch (`key.set`, `clip.move`, `clip.trim`, or `marker.set`). */
  commands: Command[];
  summary: {
    mode: AudioSyncPlanBody['mode'];
    audioAssetId: string;
    bpm: number;
    beatCount: number;
    commandCount: number;
    clipCount: number;
    exceedsBatchLimit: boolean;
    description: string;
  };
}

/**
 * Pure read-only beat-sync planner shared by the HTTP route and the `audio_sync_plan` MCP tool.
 * Detects beats on the audio asset via `analyzeBeats` and maps them onto the timeline frames of matching
 * audio clips (or starting at frame 0 when no clip references the asset yet).
 */
export async function planAudioSync(
  dataDir: string,
  project: Project,
  rawInput: AudioSyncPlanBody,
  analyze: typeof analyzeBeats = analyzeBeats,
): Promise<AudioSyncPlanResult> {
  const input = AudioSyncPlanBodySchema.parse(rawInput);
  const asset = project.assets[input.audioAssetId];
  if (!asset || !Object.hasOwn(project.assets, input.audioAssetId)) throw missing('Asset not found.');
  if (asset.kind !== 'audio' || !asset.length) throw invalid('Beat analysis requires audio.', 422);

  const mediaPath = join(dataDir, 'projects', project.id, 'media', asset.sha256);
  const analysis = await analyze(mediaPath, asset.length);

  // Map beats through audio clips that place this asset on the timeline; otherwise assume frame 0.
  const audioClips = Object.values(project.clips).filter((c) => c.kind === 'audio' && c.assetId === asset.id);
  const mappedBeats = audioClips.length
    ? normalizeBeatFrames(
        audioClips.flatMap((c) => audioBeatsToTimelineFrames(c, analysis.beats, project.fps)),
      )
    : audioBeatsToTimelineFrames({ start: 0, in: 0, length: asset.length }, analysis.beats, project.fps);

  let commands: Command[] = [];
  let clipCount = 0;
  let description = '';

  if (input.mode === 'pulse') {
    const preset = input.preset ?? 'scalePop';
    if (!input.clipIds.length) throw invalid('Select at least one clipId for pulse mode.', 422);
    const seen = new Set<string>();
    for (const clipId of input.clipIds) {
      if (seen.has(clipId)) continue;
      seen.add(clipId);
      const clip = project.clips[clipId];
      if (!clip || !Object.hasOwn(project.clips, clipId)) throw missing(`Clip not found: ${clipId}.`);
      clipCount++;
      commands.push(
        ...buildBeatPulseCommands({
          clip,
          beatFrames: mappedBeats,
          preset,
          intensity: input.intensity,
          channel: input.channel,
          attackFrames: input.attackFrames,
          decayFrames: input.decayFrames,
          everyNthBeat: input.everyNthBeat,
        }),
      );
    }
    description = `Generated ${commands.length} ${preset} keyframes across ${clipCount} clip(s) at ${analysis.bpm} BPM.`;
  } else if (input.mode === 'snap') {
    const uniqueIds = [...new Set(input.clipIds)];
    if (!uniqueIds.length) throw invalid('Select at least one clipId for snap mode.', 422);
    for (const clipId of uniqueIds) {
      if (!project.clips[clipId] || !Object.hasOwn(project.clips, clipId))
        throw missing(`Clip not found: ${clipId}.`);
    }
    clipCount = uniqueIds.length;
    commands = buildSnapClipsToBeatsCommands({
      project,
      clipIds: uniqueIds,
      beatFrames: mappedBeats,
      maxShiftFrames: input.maxShiftFrames,
      snapEnd: input.snapEnd,
      everyNthBeat: input.everyNthBeat,
    });
    description = `Generated ${commands.length} clip boundary snap command(s) for ${clipCount} clip(s) at ${analysis.bpm} BPM.`;
  } else {
    commands = buildBeatMarkerCommands({
      beatFrames: mappedBeats,
      existingMarkers: project.markers,
      beatsPerBar: input.beatsPerBar,
      everyNthBeat: input.everyNthBeat,
    });
    description = `Generated ${commands.length} beat marker(s) from ${mappedBeats.length} detected beats at ${analysis.bpm} BPM.`;
  }

  return {
    bpm: analysis.bpm,
    beats: mappedBeats,
    beatSeconds: analysis.beats,
    commands,
    summary: {
      mode: input.mode,
      audioAssetId: asset.id,
      bpm: analysis.bpm,
      beatCount: mappedBeats.length,
      commandCount: commands.length,
      clipCount,
      exceedsBatchLimit: commands.length > AUDIO_SYNC_BATCH_LIMIT,
      description,
    },
  };
}

export function registerBeatSync(app: FastifyInstance, store: DiskStore) {
  app.post<{ Params: { projectId: string } }>('/api/projects/:projectId/audio-sync/plan', async (request) => {
    const { projectId } = request.params;
    const body = AudioSyncPlanBodySchema.safeParse(request.body);
    if (!body.success) throw invalid(body.error.issues[0]?.message ?? 'Invalid audio-sync input.', 422);
    const { project } = await store.require(projectId);
    // Derive dataDir from store.directory(projectId) = <dataDir>/projects/<projectId>.
    const dataDir = join(store.directory(projectId), '..', '..');
    return planAudioSync(dataDir, project, body.data);
  });
}
