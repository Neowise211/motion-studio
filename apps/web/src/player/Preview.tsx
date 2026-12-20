import type { Project } from '@motion-studio/core';
import { TimelineComposition, timelineMetadata } from '@motion-studio/motion';
import { type CallbackListener, Player, type PlayerRef } from '@remotion/player';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { assetUrlsFor } from './assetUrls';
import './Preview.css';
import {
  CYCLE_GUIDES_EVENT,
  computeContainedSize,
  GUIDE_MODES,
  type GuideMode,
  nextGuideMode,
  PreviewOverlays,
  readStoredGuideMode,
  saveGuideMode,
} from './PreviewOverlays';

const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;
type ZoomMode = 'fit' | '0.5' | '1';
type ClockMode = 'timecode' | 'frames';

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

function formatTimecode(frame: number, fps: number): string {
  const clamped = Math.max(0, Math.floor(frame));
  const seconds = Math.floor(clamped / fps);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, clamped % fps]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function formatFrameCount(frame: number, durationInFrames: number): string {
  const clamped = Math.max(0, Math.floor(frame));
  const digits = Math.max(4, String(durationInFrames).length);
  return `F ${String(clamped).padStart(digits, '0')} / ${durationInFrames}`;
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
  const stageRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const guidesMenuRef = useRef<HTMLDivElement>(null);
  const currentFrameRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [guideMode, setGuideMode] = useState<GuideMode>(() => readStoredGuideMode());
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [loop, setLoop] = useState(false);
  const [zoom, setZoom] = useState<ZoomMode>('fit');
  const [clockMode, setClockMode] = useState<ClockMode>('timecode');
  const [copied, setCopied] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  const inputProps = useMemo(
    () => ({
      project,
      assetUrls: assetUrlsFor(project, committed, proposalId),
    }),
    [project, committed, proposalId],
  );
  const { width, height, fps, durationInFrames } = useMemo(() => timelineMetadata(project), [project]);

  const formatClock = useCallback(
    (frame: number) =>
      clockMode === 'timecode' ? formatTimecode(frame, fps) : formatFrameCount(frame, durationInFrames),
    [clockMode, durationInFrames, fps],
  );

  // Sync guide mode updates to localStorage.
  const applyGuideMode = useCallback((next: GuideMode) => {
    setGuideMode(next);
    saveGuideMode(next);
  }, []);

  // React to global G shortcut event.
  useEffect(() => {
    const onCycle = () => {
      setGuideMode((current) => {
        const next = nextGuideMode(current, project.preset);
        saveGuideMode(next);
        return next;
      });
    };
    window.addEventListener(CYCLE_GUIDES_EVENT, onCycle);
    return () => window.removeEventListener(CYCLE_GUIDES_EVENT, onCycle);
  }, [project.preset]);

  // Close guides popover on outside click or Escape.
  useEffect(() => {
    if (!guidesOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !guidesMenuRef.current?.contains(event.target)) {
        setGuidesOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setGuidesOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [guidesOpen]);

  // Measure the preview stage so the canvas + guide overlay match the exact video aspect ratio.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const style = window.getComputedStyle(stage);
      const padX = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
      const padY = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
      const nextWidth = Math.max(0, stage.clientWidth - padX);
      const nextHeight = Math.max(0, stage.clientHeight - padY);
      setStageSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Immediately refresh clock display whenever timecode/frame mode changes.
  useEffect(() => {
    if (clockRef.current) {
      clockRef.current.textContent = formatClock(currentFrameRef.current);
    }
  }, [formatClock]);

  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    const update = (frame: number) => {
      currentFrameRef.current = frame;
      if (clockRef.current) clockRef.current.textContent = formatClock(frame);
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
  }, [formatClock]);

  useEffect(() => {
    const previous = playhead.seek;
    const seek = (frame: number) => {
      const clamped = Math.min(durationInFrames - 1, Math.max(0, Math.round(frame)));
      currentFrameRef.current = clamped;
      ref.current?.seekTo(clamped);
    };
    playhead.seek = seek;
    if (playhead.frame >= durationInFrames) seek(durationInFrames - 1);
    return () => {
      if (playhead.seek === seek) playhead.seek = previous;
    };
  }, [durationInFrames]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  function step(delta: number) {
    const player = ref.current;
    if (!player) return;
    player.pause();
    playhead.seek(player.getCurrentFrame() + delta);
  }

  async function copyFrame() {
    const text = String(Math.max(0, Math.floor(currentFrameRef.current)));
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1200);
    } catch {
      // Ignore clipboard failures in restricted browser contexts.
    }
  }

  const canvasStyle = useMemo<CSSProperties>(() => {
    if (zoom === 'fit') {
      const fitted = computeContainedSize(stageSize.width, stageSize.height, width, height);
      if (fitted.width > 0 && fitted.height > 0) {
        return { width: `${fitted.width}px`, height: `${fitted.height}px` };
      }
      return { width: '100%', height: '100%', aspectRatio: `${width} / ${height}` };
    }
    const scale = Number(zoom);
    return {
      width: `${Math.round(width * scale)}px`,
      height: `${Math.round(height * scale)}px`,
    };
  }, [height, stageSize.height, stageSize.width, width, zoom]);

  const activeGuide = GUIDE_MODES.find((m) => m.id === guideMode) ?? GUIDE_MODES[0];

  return (
    <section className="ms-preview" aria-label="Preview">
      <div ref={stageRef} className="ms-preview-stage" data-zoom={zoom} data-preset={project.preset}>
        <div className="ms-preview-canvas" style={canvasStyle}>
          <Player
            ref={ref}
            component={TimelineComposition}
            inputProps={inputProps}
            compositionWidth={width}
            compositionHeight={height}
            durationInFrames={durationInFrames}
            fps={fps}
            playbackRate={playbackRate}
            loop={loop}
            style={{ width: '100%', height: '100%' }}
            moveToBeginningWhenEnded={false}
          />
          <PreviewOverlays mode={guideMode} preset={project.preset} compWidth={width} compHeight={height} />
        </div>
      </div>

      <div className="ms-transport" data-testid="preview-transport">
        <div className="ms-transport-time">
          <button
            type="button"
            className="ms-clock"
            title={clockMode === 'timecode' ? 'Click to show frame counter' : 'Click to show timecode'}
            onClick={() => setClockMode((mode) => (mode === 'timecode' ? 'frames' : 'timecode'))}
          >
            <span role="timer" ref={clockRef} aria-label="Current timecode">
              {formatClock(0)}
            </span>
          </button>
          <button
            type="button"
            className={`ms-icon-btn ms-copy-btn${copied ? ' is-active' : ''}`}
            aria-label="Copy frame number"
            title={copied ? 'Copied frame number' : 'Copy current frame number'}
            onClick={() => void copyFrame()}
          >
            {copied ? (
              <Icon path="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" size={14} />
            ) : (
              <Icon
                path="M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z"
                size={14}
              />
            )}
          </button>
          <span className="ms-duration" title="Duration">
            {clockMode === 'timecode' ? formatTimecode(durationInFrames, fps) : `${durationInFrames}f`}
          </span>
        </div>

        <div className="ms-transport-playback">
          <button type="button" className="ms-icon-btn" aria-label="Previous frame" onClick={() => step(-1)}>
            <Icon path="M4 5h2v14H4zM19 5v14L8 12z" />
          </button>
          <button
            type="button"
            className="ms-icon-btn ms-play-btn"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={(event) => ref.current?.toggle(event)}
          >
            <Icon path={playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M6 3v18l15-9z'} />
          </button>
          <button type="button" className="ms-icon-btn" aria-label="Next frame" onClick={() => step(1)}>
            <Icon path="M18 5h2v14h-2zM5 5v14l11-7z" />
          </button>
          <button
            type="button"
            className={`ms-icon-btn${loop ? ' is-active' : ''}`}
            aria-label="Toggle loop"
            aria-pressed={loop}
            title={loop ? 'Loop enabled' : 'Loop disabled'}
            onClick={() => setLoop((value) => !value)}
          >
            <Icon path="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" size={16} />
          </button>
        </div>

        <div className="ms-transport-tools">
          <select
            className="ms-transport-select"
            aria-label="Playback speed"
            title="Playback speed"
            value={String(playbackRate)}
            onChange={(event) => setPlaybackRate(Number(event.target.value))}
          >
            {SPEED_OPTIONS.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate}×
              </option>
            ))}
          </select>

          <select
            className="ms-transport-select"
            aria-label="Preview zoom"
            title="Preview zoom"
            value={zoom}
            onChange={(event) => setZoom(event.target.value as ZoomMode)}
          >
            <option value="fit">Fit</option>
            <option value="0.5">50%</option>
            <option value="1">100%</option>
          </select>

          <div className="ms-guides-control" ref={guidesMenuRef}>
            <button
              type="button"
              className={`ms-guides-trigger${guideMode !== 'off' ? ' is-active' : ''}`}
              aria-label="Guides"
              aria-haspopup="menu"
              aria-expanded={guidesOpen}
              title={`Guides: ${activeGuide?.label ?? 'Off'} (G)`}
              onClick={() => setGuidesOpen((open) => !open)}
            >
              <Icon
                path="M3 3h18v18H3V3zm2 2v4h4V5H5zm6 0v4h2V5h-2zm4 0v4h4V5h-4zM5 11v2h4v-2H5zm6 0v2h2v-2h-2zm4 0v2h4v-2h-4zM5 15v4h4v-4H5zm6 0v4h2v-4h-2zm4 0v4h4v-4h-4z"
                size={14}
              />
              <span className="ms-guides-label">
                {guideMode === 'off' ? 'Guides' : (activeGuide?.shortLabel ?? 'Guides')}
              </span>
            </button>
            {guidesOpen && (
              <div className="ms-guides-menu" role="menu" aria-label="Preview guides">
                {GUIDE_MODES.map((option) => {
                  const isSocialHighlight = option.id === 'social' && project.preset === '9:16';
                  const selected = option.id === guideMode;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`ms-guides-item${selected ? ' is-selected' : ''}${
                        isSocialHighlight ? ' is-recommended' : ''
                      }`}
                      onClick={() => {
                        applyGuideMode(option.id);
                        setGuidesOpen(false);
                      }}
                    >
                      <span className="ms-guides-item-title">
                        {option.label}
                        {isSocialHighlight && <span className="ms-guides-badge">9:16</span>}
                      </span>
                      <span className="ms-guides-item-desc">{option.description}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Icon({ path, size = 18 }: { path: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d={path} />
    </svg>
  );
}
