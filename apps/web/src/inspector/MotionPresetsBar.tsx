import {
  buildMotionPresetCommands,
  type Clip,
  getMotionPreset,
  type MotionPresetId,
} from '@motion-studio/core';
import { useEditor } from '../state/store';
import './motionPresets.css';

const QUICK_PRESET_IDS: readonly MotionPresetId[] = [
  'heroPopIn',
  'slideUpReveal',
  'elasticDrop',
  'flipIn3d',
  'gentleFloat',
  'smoothFadeOut',
  'cinematicPushIn',
];

export function MotionPresetsBar({ clip }: { clip: Clip }) {
  function apply(presetId: MotionPresetId) {
    const preset = getMotionPreset(presetId);
    const commands = buildMotionPresetCommands(clip, presetId);
    void useEditor.getState().dispatch(commands, `Apply ${preset.label}`);
  }

  return (
    <div className="motion-presets">
      <span className="motion-presets-label">Motion Presets</span>
      <fieldset className="motion-presets-pills" aria-label="Motion Presets">
        {QUICK_PRESET_IDS.map((presetId) => {
          const preset = getMotionPreset(presetId);
          return (
            <button
              key={preset.id}
              type="button"
              className="motion-preset-pill"
              title={preset.description}
              onClick={() => apply(preset.id)}
            >
              {preset.label}
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}
