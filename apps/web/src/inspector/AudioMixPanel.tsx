import {
  buildAudioFadeCommands,
  buildAutoDuckCommands,
  buildSoloTrackCommands,
  CHANNEL_DEFAULTS,
  isTrackSoloed,
  type MediaClip,
} from '@motion-studio/core';
import { useId, useState } from 'react';
import { useEditor } from '../state/store';
import './audioMixPanel.css';

export function AudioMixPanel({ clip, fps }: { clip: MediaClip; fps: number }) {
  const prefix = useId();
  const project = useEditor((s) => s.project);
  const [selectedVoiceTrackId, setSelectedVoiceTrackId] = useState<string>('');
  const [duckLevel, setDuckLevel] = useState<number>(0.25);

  if (!project) return null;

  const currentVolume = clip.values.volume ?? CHANNEL_DEFAULTS.volume;
  const audioTracks = project.tracks.filter((t) => t.kind === 'audio');
  const voiceTracks = audioTracks.filter((t) => t.id !== clip.trackId);
  const activeVoiceTrackId =
    voiceTracks.find((t) => t.id === selectedVoiceTrackId)?.id ?? voiceTracks[0]?.id ?? '';

  const soloed = isTrackSoloed(project, clip.trackId);
  const soloCommands = buildSoloTrackCommands(project, clip.trackId);
  const duckCommands = activeVoiceTrackId
    ? buildAutoDuckCommands(project, {
        musicClipId: clip.id,
        voiceTrackId: activeVoiceTrackId,
        duckLevel,
        normalLevel: currentVolume,
      })
    : [];

  function applyFade(fadeInSeconds: number, fadeOutSeconds: number, label: string) {
    const commands = buildAudioFadeCommands(clip, {
      fadeInFrames: Math.round(fadeInSeconds * fps),
      fadeOutFrames: Math.round(fadeOutSeconds * fps),
      peakVolume: currentVolume,
    });
    if (commands.length > 0) void useEditor.getState().dispatch(commands, label);
  }

  function applyAutoDuck() {
    if (duckCommands.length > 0) {
      void useEditor.getState().dispatch(duckCommands, 'Auto-duck audio');
    }
  }

  function toggleSolo() {
    if (soloCommands.length > 0) {
      void useEditor.getState().dispatch(soloCommands, soloed ? 'Unsolo track' : 'Solo track');
    }
  }

  return (
    <section className="audio-mix-panel" aria-label="Audio mixer">
      <div className="audio-mix-header">
        <h4 className="audio-mix-title">Mixer &amp; Ducking</h4>
        <button
          type="button"
          className="audio-mix-btn audio-mix-btn-solo"
          aria-pressed={soloed}
          disabled={soloCommands.length === 0}
          onClick={toggleSolo}
        >
          {soloed ? 'Soloed' : 'Solo Track'}
        </button>
      </div>

      <div className="audio-mix-group">
        <span className="audio-mix-label">Fade Presets</span>
        <div className="audio-mix-presets">
          <button
            type="button"
            className="audio-mix-btn"
            onClick={() => applyFade(0.5, 0.5, 'Apply 0.5s fade')}
          >
            0.5s Fade In/Out
          </button>
          <button
            type="button"
            className="audio-mix-btn"
            onClick={() => applyFade(1.0, 1.0, 'Apply 1.0s cinematic fade')}
          >
            1.0s Cinematic Fade
          </button>
          <button
            type="button"
            className="audio-mix-btn audio-mix-clear"
            onClick={() => applyFade(0, 0, 'Clear fades')}
          >
            Clear Fades
          </button>
        </div>
      </div>

      <div className="audio-mix-group">
        <label className="audio-mix-label" htmlFor={`${prefix}voice`}>
          Auto-Duck Under Voice Track
        </label>
        <select
          id={`${prefix}voice`}
          value={activeVoiceTrackId}
          disabled={voiceTracks.length === 0}
          onChange={(e) => setSelectedVoiceTrackId(e.target.value)}
        >
          {voiceTracks.length === 0 ? (
            <option value="">No other audio tracks</option>
          ) : (
            voiceTracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.name}
              </option>
            ))
          )}
        </select>

        <label className="audio-mix-label" htmlFor={`${prefix}depth`}>
          <span>Duck depth</span>
          <span className="audio-mix-value">{Math.round(duckLevel * 100)}%</span>
        </label>
        <input
          id={`${prefix}depth`}
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={duckLevel}
          disabled={voiceTracks.length === 0}
          onChange={(e) => setDuckLevel(Number(e.target.value))}
        />

        <button
          type="button"
          className="audio-mix-btn audio-mix-btn-primary"
          disabled={duckCommands.length === 0}
          onClick={applyAutoDuck}
        >
          Apply Auto-Duck
        </button>

        {voiceTracks.length === 0 && (
          <p className="audio-mix-hint">Add another audio track to enable auto-ducking.</p>
        )}
        {voiceTracks.length > 0 && duckCommands.length === 0 && (
          <p className="audio-mix-hint">No voice clips overlap this clip on the selected track.</p>
        )}
      </div>
    </section>
  );
}
