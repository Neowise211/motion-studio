import { buildCameraRigCommands, type CameraRigPreset, type Clip } from '@motion-studio/core';
import { useEditor } from '../state/store';
import './cameraRigBar.css';

const QUICK_RIGS: readonly { preset: CameraRigPreset; label: string; title: string }[] = [
  {
    preset: 'focusZoom',
    label: 'Focus Zoom',
    title: 'Zoom smoothly in, hold, and ease back out on a top camera layer',
  },
  {
    preset: 'kenBurns',
    label: 'Ken Burns',
    title: 'Slow documentary push-in and pan across this clip window',
  },
  {
    preset: 'punchZoom',
    label: 'Punch In',
    title: 'Energetic backOut punch-in and settle back to 1.0',
  },
  {
    preset: 'subtleDrift',
    label: 'Subtle Drift',
    title: 'Deterministic multi-key micro-pan and tilt across the shot',
  },
];

export function CameraRigBar({ clip }: { clip: Clip }) {
  const project = useEditor((s) => s.project);
  if (!project || clip.kind === 'audio') return null;

  function apply(preset: CameraRigPreset) {
    const state = useEditor.getState();
    const current = state.project;
    if (!current) return;
    const plan = buildCameraRigCommands(current, {
      preset,
      start: clip.start,
      length: clip.length,
    });
    void state.dispatch(plan.commands, plan.summary);
  }

  return (
    <section className="camera-rig-bar" aria-label="Camera rig presets">
      <span className="camera-rig-label">Camera rig</span>
      <div className="camera-rig-buttons">
        {QUICK_RIGS.map(({ preset, label, title }) => (
          <button
            key={preset}
            type="button"
            className="camera-rig-button"
            title={title}
            onClick={() => apply(preset)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
