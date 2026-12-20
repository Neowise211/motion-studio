import {
  buildCloseGapsCommands,
  buildDuplicateClipCommands,
  buildRippleDeleteCommands,
  buildSplitAtMarkersCommands,
  newId,
} from '@motion-studio/core';
import { useEditor } from '../state/store';
import './proActions.css';

export function ProActions() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);

  if (!project) return null;

  const selectedClip = selection.length === 1 ? project.clips[selection[0] ?? ''] : undefined;
  const selectedTrackId =
    selectedClip?.trackId ?? (selection.length > 0 ? project.clips[selection[0] ?? '']?.trackId : undefined);
  const selectedTrack = selectedTrackId ? project.tracks.find((t) => t.id === selectedTrackId) : undefined;
  const trackUnlocked = selectedTrack !== undefined && !selectedTrack.locked;

  const canDuplicate = Boolean(selectedClip && trackUnlocked);
  const rippleCommands = selectedClip ? buildRippleDeleteCommands(project, selectedClip.id) : [];
  const splitAtMarkersCommands = selectedClip ? buildSplitAtMarkersCommands(project, selectedClip.id) : [];
  const closeGapsCommands = selectedTrackId ? buildCloseGapsCommands(project, selectedTrackId) : [];

  return (
    <div className="tl-pro-actions" role="toolbar" aria-label="Timeline pro actions">
      <button
        type="button"
        disabled={!canDuplicate}
        title="Duplicate selected clip after itself (or next free gap)"
        onClick={() => {
          if (!selectedClip) return;
          const commands = buildDuplicateClipCommands(project, selectedClip.id, newId('clip'));
          if (commands.length) void useEditor.getState().dispatch(commands, 'Duplicate clip');
        }}
      >
        Duplicate
      </button>
      <button
        type="button"
        className="tl-pro-danger"
        disabled={!rippleCommands.length}
        title="Remove selected clip and shift later clips on the track to close the gap"
        onClick={() => {
          if (rippleCommands.length) void useEditor.getState().dispatch(rippleCommands, 'Ripple delete clip');
        }}
      >
        Ripple Delete
      </button>
      <button
        type="button"
        disabled={!splitAtMarkersCommands.length}
        title="Split selected clip at every marker inside its range"
        onClick={() => {
          if (splitAtMarkersCommands.length)
            void useEditor.getState().dispatch(splitAtMarkersCommands, 'Split clip at markers');
        }}
      >
        Split at Markers
      </button>
      <button
        type="button"
        disabled={!closeGapsCommands.length}
        title="Pack all clips on the selected clip's track from frame 0"
        onClick={() => {
          if (closeGapsCommands.length)
            void useEditor.getState().dispatch(closeGapsCommands, 'Close track gaps');
        }}
      >
        Close Track Gaps
      </button>
    </div>
  );
}
