import {
  buildDuplicateTrackCommands,
  buildIsolateTrackVisibilityCommands,
  buildLockOtherTracksCommands,
  buildMoveTrackStepCommands,
  isTrackLockIsolated,
  isTrackVisibilityIsolated,
} from '@motion-studio/core';
import { useEditor } from '../state/store';
import { send } from './actions';
import './trackOpsBar.css';

export function TrackOpsBar() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);

  const selectedClip = project
    ? selection.map((id) => project.clips[id]).find((clip) => clip !== undefined)
    : undefined;
  const trackIndex =
    project && selectedClip ? project.tracks.findIndex((t) => t.id === selectedClip.trackId) : -1;
  const track = project && trackIndex >= 0 ? project.tracks[trackIndex] : undefined;

  const canDuplicate = !!project && !!track && project.tracks.length < 32;
  const canSoloVisible = !!project && !!track && track.kind !== 'audio' && project.tracks.length > 1;
  const canIsolateLock = !!project && !!track && project.tracks.length > 1;
  const canMoveTop = !!project && !!track && trackIndex < project.tracks.length - 1;
  const canMoveBottom = !!project && !!track && trackIndex > 0;

  const soloVisible = !!project && !!track && isTrackVisibilityIsolated(project, track.id);
  const lockIsolated = !!project && !!track && isTrackLockIsolated(project, track.id);

  const hint = track ? track.name : 'Select a clip';

  return (
    <fieldset className="tl-track-ops" aria-label="Track operations">
      <span className="tl-track-ops-name" title={hint}>
        {track ? track.name : 'Track'}
      </span>
      <button
        type="button"
        disabled={!canDuplicate}
        title={track ? `Duplicate ${track.name}` : 'Select a clip to duplicate its track'}
        onClick={() => {
          if (project && track) send(buildDuplicateTrackCommands(project, track.id), 'Duplicate track');
        }}
      >
        Duplicate Track
      </button>
      <button
        type="button"
        disabled={!canSoloVisible}
        aria-pressed={soloVisible}
        title={
          !track
            ? 'Select a clip to solo its track'
            : track.kind === 'audio'
              ? 'Audio tracks are not visual'
              : soloVisible
                ? 'Show all visual tracks'
                : `Solo ${track.name} visibility`
        }
        onClick={() => {
          if (project && track)
            send(
              buildIsolateTrackVisibilityCommands(project, track.id),
              soloVisible ? 'Show all tracks' : 'Solo track visibility',
            );
        }}
      >
        Solo Visible
      </button>
      <button
        type="button"
        disabled={!canIsolateLock}
        aria-pressed={lockIsolated}
        title={
          !track
            ? 'Select a clip to isolate its track lock'
            : lockIsolated
              ? 'Unlock all tracks'
              : `Lock all tracks except ${track.name}`
        }
        onClick={() => {
          if (project && track)
            send(
              buildLockOtherTracksCommands(project, track.id),
              lockIsolated ? 'Unlock all tracks' : 'Isolate track lock',
            );
        }}
      >
        Isolate Lock
      </button>
      <button
        type="button"
        disabled={!canMoveTop}
        title={track ? `Bring ${track.name} to top` : 'Select a clip to move its track'}
        onClick={() => {
          if (project && track)
            send(buildMoveTrackStepCommands(project, track.id, 'top'), 'Bring track to top');
        }}
      >
        Bring to Top
      </button>
      <button
        type="button"
        disabled={!canMoveBottom}
        title={track ? `Send ${track.name} to bottom` : 'Select a clip to move its track'}
        onClick={() => {
          if (project && track)
            send(buildMoveTrackStepCommands(project, track.id, 'bottom'), 'Send track to bottom');
        }}
      >
        Send to Bottom
      </button>
    </fieldset>
  );
}
