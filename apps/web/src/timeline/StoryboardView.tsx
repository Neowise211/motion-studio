import type { Project } from '@motion-studio/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { framePreview } from '../api/client';
import { playhead, useEditor } from '../state/store';
import {
  buildReorderScenesCommands,
  canReorderScenes,
  extractScenes,
  formatSceneTimecode,
  moveSceneOrder,
  type StoryboardScene,
  summarizePacing,
} from './storyboardModel';
import './storyboard.css';

const THUMB_CONCURRENCY = 2;
const THUMB_SCALE = 0.2;

type ThumbStatus = 'loading' | 'error';

function sceneNumber(index: number): string {
  return `#${String(index + 1).padStart(2, '0')}`;
}

export function StoryboardView() {
  const project = useEditor((s) => s.project);
  if (!project) {
    return <div className="sb-empty">Open a project to view its storyboard</div>;
  }
  return <StoryboardBoard project={project} />;
}

function StoryboardBoard({ project }: { project: Project }) {
  const selection = useEditor((s) => s.selection);
  const scenes = useMemo(() => extractScenes(project), [project]);
  const summary = useMemo(() => summarizePacing(scenes), [scenes]);
  const reorderable = useMemo(() => canReorderScenes(project, scenes), [project, scenes]);
  const versionKey = `${project.id}:${project.revision}`;

  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [thumbStatus, setThumbStatus] = useState<Record<string, ThumbStatus>>({});
  const [batchLoading, setBatchLoading] = useState(false);

  const objectUrlsRef = useRef<string[]>([]);
  const activeVersionRef = useRef(versionKey);
  const queueRef = useRef<number[]>([]);
  const inFlightRef = useRef(0);
  const requestedRef = useRef<Set<string>>(new Set());

  const revokeAll = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  }, []);

  useEffect(() => {
    activeVersionRef.current = versionKey;
    queueRef.current = [];
    inFlightRef.current = 0;
    requestedRef.current.clear();
    revokeAll();
    setThumbs({});
    setThumbStatus({});
    setBatchLoading(false);
    return () => {
      activeVersionRef.current = '';
      queueRef.current = [];
      revokeAll();
    };
  }, [versionKey, revokeAll]);

  const pumpQueue = useCallback((projectId: string, key: string) => {
    while (inFlightRef.current < THUMB_CONCURRENCY && queueRef.current.length > 0) {
      const frame = queueRef.current.shift();
      if (frame === undefined) break;
      const slot = `${key}:${frame}`;
      if (requestedRef.current.has(slot)) continue;
      requestedRef.current.add(slot);
      inFlightRef.current++;
      setThumbStatus((prev) => ({ ...prev, [slot]: 'loading' }));

      void framePreview(projectId, { frame, scale: THUMB_SCALE })
        .then((blob) => {
          if (activeVersionRef.current !== key) return;
          const url = URL.createObjectURL(blob);
          objectUrlsRef.current.push(url);
          setThumbs((prev) => ({ ...prev, [slot]: url }));
          setThumbStatus((prev) => {
            const next = { ...prev };
            delete next[slot];
            return next;
          });
        })
        .catch(() => {
          if (activeVersionRef.current !== key) return;
          requestedRef.current.delete(slot);
          setThumbStatus((prev) => ({ ...prev, [slot]: 'error' }));
        })
        .finally(() => {
          if (activeVersionRef.current !== key) return;
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          if (queueRef.current.length > 0) pumpQueue(projectId, key);
          else if (inFlightRef.current === 0) setBatchLoading(false);
        });
    }
  }, []);

  const enqueueFrames = useCallback(
    (frames: number[]) => {
      const key = versionKey;
      let added = 0;
      for (const frame of frames) {
        const slot = `${key}:${frame}`;
        if (thumbs[slot] || requestedRef.current.has(slot) || queueRef.current.includes(frame)) continue;
        queueRef.current.push(frame);
        added++;
      }
      if (added > 0) {
        setBatchLoading(true);
        pumpQueue(project.id, key);
      }
    },
    [project.id, pumpQueue, thumbs, versionKey],
  );

  const handleLoadAll = () => {
    enqueueFrames(scenes.map((scene) => scene.midFrame));
  };

  const handleSeek = (scene: StoryboardScene) => {
    playhead.seek(scene.midFrame);
    const targetId = scene.primaryClipId ?? scene.clipIds[0];
    if (targetId) useEditor.getState().select([targetId]);
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    if (!reorderable) return;
    const ids = scenes.flatMap((s) => (s.primaryClipId ? [s.primaryClipId] : []));
    const nextOrder = moveSceneOrder(ids, fromIndex, toIndex);
    if (nextOrder === ids) return;
    const commands = buildReorderScenesCommands(project, nextOrder);
    if (commands.length) void useEditor.getState().dispatch(commands, 'Reorder scenes');
  };

  const loadedCount = scenes.filter((s) => Boolean(thumbs[`${versionKey}:${s.midFrame}`])).length;

  return (
    <div className="sb" data-testid="storyboard-view">
      <div className="sb-bar">
        <div className="sb-metrics" data-testid="storyboard-summary">
          <strong>
            {summary.totalScenes} {summary.totalScenes === 1 ? 'scene' : 'scenes'}
          </strong>
          <span className="sb-stat">{summary.totalDurationSec.toFixed(1)}s total</span>
          {summary.totalScenes > 0 && (
            <>
              <span className="sb-stat">avg {summary.avgDurationSec.toFixed(1)}s</span>
              {summary.shortest && summary.longest && summary.totalScenes > 1 && (
                <span className="sb-stat">
                  short {summary.shortest.durationSec.toFixed(1)}s · long{' '}
                  {summary.longest.durationSec.toFixed(1)}s
                </span>
              )}
            </>
          )}
          {summary.longStaticCount > 0 && (
            <span className="sb-warn" role="status">
              {summary.longStaticCount} {summary.longStaticCount === 1 ? 'shot' : 'shots'} &gt; 5s static
            </span>
          )}
        </div>
        <div className="sb-bar-actions">
          <button
            type="button"
            disabled={scenes.length === 0 || batchLoading || loadedCount === scenes.length}
            onClick={handleLoadAll}
          >
            {batchLoading
              ? `Loading ${loadedCount}/${scenes.length}…`
              : loadedCount === scenes.length && scenes.length > 0
                ? 'Thumbnails loaded'
                : 'Load thumbnails'}
          </button>
        </div>
      </div>

      {scenes.length === 0 ? (
        <div className="sb-empty">Add clips to the timeline to populate the storyboard.</div>
      ) : (
        <div className="sb-grid-scroll">
          <div className="sb-grid">
            {scenes.map((scene) => {
              const slot = `${versionKey}:${scene.midFrame}`;
              const thumbUrl = thumbs[slot];
              const status = thumbStatus[slot];
              const isSelected = Boolean(scene.primaryClipId && selection.includes(scene.primaryClipId));
              const num = sceneNumber(scene.index);
              return (
                <article
                  key={scene.primaryClipId ?? `scene-${scene.start}-${scene.index}`}
                  className="sb-card"
                  data-testid="storyboard-card"
                  data-selected={isSelected || undefined}
                >
                  <div
                    className="sb-accent"
                    style={scene.bgColor ? { background: scene.bgColor } : undefined}
                  />
                  <button
                    type="button"
                    className="sb-card-main"
                    aria-pressed={isSelected}
                    aria-label={`Jump to scene ${num} ${scene.label}`}
                    onClick={() => handleSeek(scene)}
                  >
                    <div className="sb-head">
                      <span className="sb-pill">{num}</span>
                      <span className="sb-time">
                        {formatSceneTimecode(scene.start, project.fps)} · {scene.durationSec.toFixed(1)}s
                      </span>
                    </div>
                    <div className="sb-thumb" data-preset={project.preset}>
                      {thumbUrl ? (
                        <img src={thumbUrl} alt={`Frame preview for scene ${num} ${scene.label}`} />
                      ) : (
                        <div
                          className="sb-thumb-placeholder"
                          style={
                            scene.bgColor
                              ? { background: `linear-gradient(135deg, ${scene.bgColor}, #13161c)` }
                              : undefined
                          }
                        >
                          {status === 'loading' ? (
                            <span>Rendering…</span>
                          ) : status === 'error' ? (
                            <span className="sb-thumb-error">Preview unavailable</span>
                          ) : (
                            <span>{scene.midFrame}f</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="sb-label" title={scene.label}>
                      {scene.label}
                    </div>
                    <div className="sb-badges">
                      {scene.hasCameraMove && (
                        <span className="sb-badge" data-kind="camera">
                          Camera
                        </span>
                      )}
                      {scene.hasUi && (
                        <span className="sb-badge" data-kind="ui">
                          UI
                        </span>
                      )}
                      {scene.hasAudio && (
                        <span className="sb-badge" data-kind="audio">
                          Audio
                        </span>
                      )}
                      {scene.hasTransitionIn && (
                        <span className="sb-badge" data-kind="transition">
                          Transition
                        </span>
                      )}
                      {scene.hasMotion && !scene.hasCameraMove && !scene.hasUi && (
                        <span className="sb-badge" data-kind="motion">
                          Motion
                        </span>
                      )}
                      {scene.longStaticWarning && (
                        <span className="sb-badge" data-kind="static">
                          &gt;5s static
                        </span>
                      )}
                    </div>
                  </button>
                  <div className="sb-card-actions">
                    <div className="sb-order-btns">
                      {reorderable ? (
                        <>
                          <button
                            type="button"
                            aria-label={`Move scene ${num} left`}
                            title="Move left"
                            disabled={scene.index === 0}
                            onClick={() => handleReorder(scene.index, scene.index - 1)}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            aria-label={`Move scene ${num} right`}
                            title="Move right"
                            disabled={scene.index === scenes.length - 1}
                            onClick={() => handleReorder(scene.index, scene.index + 1)}
                          >
                            →
                          </button>
                        </>
                      ) : (
                        <span className="sb-lock-note">Fixed order</span>
                      )}
                    </div>
                    {!thumbUrl && (
                      <button
                        type="button"
                        className="sb-thumb-btn"
                        aria-label={`Preview frame for scene ${num}`}
                        disabled={status === 'loading'}
                        onClick={() => enqueueFrames([scene.midFrame])}
                      >
                        {status === 'loading' ? '…' : 'Preview'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
