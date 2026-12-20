import {
  buildExtendToNextClipCommands,
  buildFitMotionDurationCommands,
  buildLoopClipCommands,
  buildTrimToPlayheadCommands,
  type Clip,
  type Command,
  type Id,
  type Project,
} from '@motion-studio/core';
import { useSyncExternalStore } from 'react';
import { playhead, useEditor } from '../state/store';
import './clipTimingBar.css';

const subscribe = (notify: () => void) => playhead.subscribe(notify);
const snapshot = () => playhead.frame;
const DURATION_PRESETS = [1, 2, 3, 5] as const;
const PROBE_ID: Id = 'clip_probe';

function dispatchTiming(commands: Command[], label: string) {
  if (commands.length === 0) return;
  void useEditor.getState().dispatch(commands, label);
}

export function ClipTimingBar({ clip, project }: { clip: Clip; project: Project }) {
  const frame = useSyncExternalStore(subscribe, snapshot);
  const trimIn = buildTrimToPlayheadCommands(clip, frame, 'in');
  const trimOut = buildTrimToPlayheadCommands(clip, frame, 'out');
  const extend = buildExtendToNextClipCommands(project, clip.id);
  const canLoop2 = buildLoopClipCommands(project, clip.id, 1, () => PROBE_ID).length === 1;
  const canLoop3 = buildLoopClipCommands(project, clip.id, 2, () => PROBE_ID).length === 2;

  return (
    <fieldset className="motion-timing-bar" aria-label="Clip timing">
      <div className="motion-timing-row">
        <button
          type="button"
          title="Trim in edge to playhead"
          aria-label="Trim in to playhead"
          disabled={trimIn.length === 0}
          onClick={() => dispatchTiming(trimIn, 'Trim in to playhead')}
        >
          Trim In
        </button>
        <button
          type="button"
          title="Trim out edge to playhead"
          aria-label="Trim out to playhead"
          disabled={trimOut.length === 0}
          onClick={() => dispatchTiming(trimOut, 'Trim out to playhead')}
        >
          Trim Out
        </button>
        <button
          type="button"
          title="Extend clip to next clip on track"
          aria-label="Extend to next clip"
          disabled={extend.length === 0}
          onClick={() => dispatchTiming(extend, 'Extend to next clip')}
        >
          Extend
        </button>
        <button
          type="button"
          title="Add one back-to-back copy"
          aria-label="Loop ×2"
          disabled={!canLoop2}
          onClick={() => dispatchTiming(buildLoopClipCommands(project, clip.id, 1), 'Loop ×2')}
        >
          ×2
        </button>
        <button
          type="button"
          title="Add two back-to-back copies"
          aria-label="Loop ×3"
          disabled={!canLoop3}
          onClick={() => dispatchTiming(buildLoopClipCommands(project, clip.id, 2), 'Loop ×3')}
        >
          ×3
        </button>
      </div>
      {clip.kind === 'motion' && (
        <fieldset className="motion-timing-row" aria-label="Duration presets">
          <span className="motion-timing-label">Fit</span>
          {DURATION_PRESETS.map((seconds) => {
            const target = seconds * project.fps;
            const commands = buildFitMotionDurationCommands(clip, target);
            const active = clip.length === target;
            return (
              <button
                key={seconds}
                type="button"
                title={`Fit motion duration to ${seconds}s (${target} f)`}
                aria-label={`Set duration to ${seconds}s`}
                aria-pressed={active}
                disabled={commands.length === 0}
                onClick={() => dispatchTiming(commands, `Fit duration ${seconds}s`)}
              >
                {seconds}s
              </button>
            );
          })}
        </fieldset>
      )}
    </fieldset>
  );
}
