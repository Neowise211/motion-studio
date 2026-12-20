import type { Project, VisionMode } from '@motion-studio/core';
import { TimelineComposition, timelineMetadata } from '@motion-studio/motion';
import { type CallbackListener, Player, type PlayerRef } from '@remotion/player';
import { useEffect, useMemo, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { assetUrlsFor } from './assetUrls';
import './Preview.css';
import { VisionMonitor, visionStageStyle } from './VisionMonitor';

export function Preview() {
  const project = useEditor((s) => s.previewProject ?? s.project);
  const committed = useEditor((s) => s.project);
  const proposalId = useEditor((s) => (s.previewProject ? (s.previewProposal?.id ?? null) : null));
  return project ? (
    <Transport key={project.id} project={project} committed={committed} proposalId={proposalId} />
  ) : (
    <div className="slot-placeholder">No project loaded</div>
  );
}

function timecode(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % fps]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function Transport({
  project,
  committed,
  proposalId,
}: {
  project: Project;
  committed: Project | null;
  proposalId: string | null;
}) {
  const ref = useRef<PlayerRef>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(false);
  const [vision, setVision] = useState<VisionMode>('normal');
  const inputProps = useMemo(
    () => ({
      project,
      assetUrls: assetUrlsFor(project, committed, proposalId),
    }),
    [project, committed, proposalId],
  );
  const { width, height, fps, durationInFrames } = useMemo(() => timelineMetadata(project), [project]);

  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    const update = (frame: number) => {
      if (clock.current) clock.current.textContent = timecode(frame, fps);
      playhead.set(frame);
    };
    const onFrame: CallbackListener<'frameupdate'> = ({ detail }) => update(detail.frame);
    const syncPlaying = (active: boolean) => {
      playhead.playing = active;
      setPlaying(active);
    };
    const play = () => syncPlaying(true);
    const pause = () => syncPlaying(false);
    const previousToggle = playhead.toggle;
    const toggle = () => ref.current?.toggle();
    playhead.toggle = toggle;
    syncPlaying(player.isPlaying());
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', play);
    player.addEventListener('pause', pause);
    player.addEventListener('ended', pause);
    update(player.getCurrentFrame());
    return () => {
      if (playhead.toggle === toggle) {
        playhead.toggle = previousToggle;
        playhead.playing = false;
      }
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('play', play);
      player.removeEventListener('pause', pause);
      player.removeEventListener('ended', pause);
    };
  }, [fps]);

  useEffect(() => {
    const previous = playhead.seek;
    const seek = (frame: number) => {
      ref.current?.seekTo(Math.min(durationInFrames - 1, Math.max(0, Math.round(frame))));
    };
    playhead.seek = seek;
    if (playhead.frame >= durationInFrames) seek(durationInFrames - 1);
    return () => {
      if (playhead.seek === seek) playhead.seek = previous;
    };
  }, [durationInFrames]);

  function step(delta: number) {
    const player = ref.current;
    if (!player) return;
    player.pause();
    playhead.seek(player.getCurrentFrame() + delta);
  }

  return (
    <section className="ms-preview" aria-label="Preview">
      <div className="ms-preview-stage" style={visionStageStyle(vision)}>
        <Player
          ref={ref}
          component={TimelineComposition}
          inputProps={inputProps}
          compositionWidth={width}
          compositionHeight={height}
          durationInFrames={durationInFrames}
          fps={fps}
          style={{ width: '100%', height: '100%' }}
          moveToBeginningWhenEnded={false}
        />
      </div>
      <div className="ms-transport">
        <span role="timer" ref={clock} aria-label="Current timecode" />
        <div>
          <button type="button" aria-label="Previous frame" onClick={() => step(-1)}>
            <Icon path="M4 5h2v14H4zM19 5v14L8 12z" />
          </button>
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={(event) => ref.current?.toggle(event)}
          >
            <Icon path={playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M6 3v18l15-9z'} />
          </button>
          <button type="button" aria-label="Next frame" onClick={() => step(1)}>
            <Icon path="M18 5h2v14h-2zM5 5v14l11-7z" />
          </button>
        </div>
        <span>
          <VisionMonitor mode={vision} onChange={setVision} />
          <span title="Duration">{timecode(durationInFrames, fps)}</span>
        </span>
      </div>
    </section>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d={path} />
    </svg>
  );
}
