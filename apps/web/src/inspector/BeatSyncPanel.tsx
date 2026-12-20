import {
  BEAT_PULSE_PRESETS,
  type BeatPulsePreset,
  BeatPulsePresetSchema,
  buildBeatPulseCommands,
  type Clip,
  clipEnd,
  type MediaClip,
} from '@motion-studio/core';
import { useId, useState } from 'react';
import { audioSyncPlan } from '../api/client';
import { useEditor } from '../state/store';

const BATCH_LIMIT = 100;
const BEAT_MARKER_RE = /\b(beat|bar)\b/i;

export function BeatSyncPanel({ clip }: { clip: Clip }) {
  const prefix = useId();
  const project = useEditor((s) => s.project);
  const [preset, setPreset] = useState<BeatPulsePreset>('scalePop');
  const [intensity, setIntensity] = useState(0.6);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!project || clip.kind === 'audio') return null;

  const beatMarkers = Object.values(project.markers)
    .filter((m) => BEAT_MARKER_RE.test(m.label))
    .map((m) => m.at);
  const audioClips = Object.values(project.clips).filter((c): c is MediaClip => c.kind === 'audio');

  if (!beatMarkers.length && !audioClips.length) return null;

  const clipStart = clip.start;
  const clipStop = clipEnd(clip);
  const markersInClip = beatMarkers.filter((at) => at >= clipStart && at < clipStop);
  const overlappingAudio = audioClips.find((c) => clipEnd(c) > clipStart && c.start < clipStop);
  const sourceAudio = overlappingAudio ?? audioClips[0];

  async function applyPulse() {
    const current = useEditor.getState().project;
    if (!current) return;
    setBusy(true);
    setStatus(null);
    try {
      let commands = markersInClip.length
        ? buildBeatPulseCommands({ clip, beatFrames: markersInClip, preset, intensity })
        : [];
      let sourceLabel = 'markers';

      if (!commands.length && sourceAudio) {
        const plan = await audioSyncPlan(current.id, {
          audioAssetId: sourceAudio.assetId,
          clipIds: [clip.id],
          mode: 'pulse',
          preset,
          intensity,
        });
        const latest = useEditor.getState().project;
        if (latest?.id !== current.id) return;
        commands = plan.commands;
        sourceLabel = plan.bpm > 0 ? `${Math.round(plan.bpm)} BPM` : 'audio';
      }

      if (!commands.length) {
        setStatus({ kind: 'error', text: 'No beats found inside this clip.' });
        return;
      }
      if (commands.length > BATCH_LIMIT) {
        setStatus({
          kind: 'error',
          text: `Found ${commands.length} keyframes (limit ${BATCH_LIMIT} per edit). Trim the clip to apply.`,
        });
        return;
      }

      const result = await useEditor.getState().dispatch(commands, 'Apply beat pulse');
      if (!result.ok) {
        setStatus({ kind: 'error', text: result.error ?? 'Could not apply beat pulse.' });
        return;
      }
      setStatus({
        kind: 'ok',
        text: `Applied ${commands.length} keyframes (${BEAT_PULSE_PRESETS[preset].label}, ${sourceLabel}).`,
      });
    } catch (error) {
      setStatus({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Beat sync failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="motion-beat-sync" aria-label="Sync to Beat">
      <h3 className="motion-transform">
        Sync to Beat <small>{markersInClip.length ? `${markersInClip.length} markers` : 'Audio'}</small>
      </h3>
      <div className="motion-fields">
        <label htmlFor={`${prefix}preset`}>
          <span>Preset</span>
          <select
            id={`${prefix}preset`}
            value={preset}
            onChange={(event) => {
              const next = BeatPulsePresetSchema.safeParse(event.target.value);
              if (next.success) setPreset(next.data);
            }}
          >
            {BeatPulsePresetSchema.options.map((id) => (
              <option key={id} value={id}>
                {BEAT_PULSE_PRESETS[id].label}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={`${prefix}intensity`}>
          <span className="motion-beat-intensity">
            Intensity <strong>{Math.round(intensity * 100)}%</strong>
          </span>
          <input
            id={`${prefix}intensity`}
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={intensity}
            onChange={(event) => setIntensity(Number(event.target.value))}
          />
        </label>
        <button type="button" className="motion-beat-apply" disabled={busy} onClick={() => void applyPulse()}>
          {busy ? 'Analyzing beats…' : 'Apply Beat Pulse'}
        </button>
        {status && (
          <p className={`motion-beat-status ${status.kind === 'error' ? 'is-error' : ''}`} role="status">
            {status.text}
          </p>
        )}
      </div>
    </section>
  );
}
