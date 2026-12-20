import type { MediaClip } from '@motion-studio/core';
import { useId } from 'react';
import { useEditor } from '../state/store';
import { AudioMixPanel } from './AudioMixPanel';
import { type AudioEnvelope, envelopeCommands, readEnvelope } from './audioEnvelope';
import { NumericInput } from './FieldsForm';

export function AudioFields({ clip, fps }: { clip: MediaClip; fps: number }) {
  const prefix = useId();
  const envelope = readEnvelope(clip);
  const seconds = (frames: number) => Number((frames / fps).toFixed(2));
  function change(patch: Partial<AudioEnvelope>) {
    void useEditor.getState().dispatch(envelopeCommands(clip, { ...envelope, ...patch }), 'Edit audio');
  }
  return (
    <>
      <h3 className="motion-transform">Audio</h3>
      <div className="motion-channels">
        <div className="motion-channel">
          <label htmlFor={`${prefix}volume`}>Volume</label>
          <NumericInput
            key={clip.id}
            id={`${prefix}volume`}
            min={0}
            step={0.05}
            value={Number(envelope.volume.toFixed(3))}
            onChange={(volume) => change({ volume })}
          />
        </div>
        <div className="motion-channel">
          <label htmlFor={`${prefix}in`}>Fade in (s)</label>
          <NumericInput
            key={clip.id}
            id={`${prefix}in`}
            min={0}
            step={0.1}
            value={seconds(envelope.fadeIn)}
            onChange={(s) => change({ fadeIn: s * fps })}
          />
        </div>
        <div className="motion-channel">
          <label htmlFor={`${prefix}out`}>Fade out (s)</label>
          <NumericInput
            key={clip.id}
            id={`${prefix}out`}
            min={0}
            step={0.1}
            value={seconds(envelope.fadeOut)}
            onChange={(s) => change({ fadeOut: s * fps })}
          />
        </div>
      </div>
      <AudioMixPanel clip={clip} fps={fps} />
    </>
  );
}
