import { projectDuration } from '@motion-studio/core';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '../state/store';
import './historyDrawer.css';

const MAX_SNAPSHOTS = 50;

export type SnapshotSummary = {
  id: string;
  name: string;
  revision: number;
  createdAt: string;
  clipCount: number;
  trackCount: number;
  durationFrames: number;
};

export type ProjectDiffSummary = {
  addedClips: number;
  removedClips: number;
  addedTracks: number;
  removedTracks: number;
  clipDelta: number;
  trackDelta: number;
  durationDeltaFrames: number;
  currentDurationFrames: number;
  snapshotDurationFrames: number;
  revisionDelta: number;
};

function snapshotsUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/snapshots`;
}

function formatDelta(value: number, unit: string, plural?: string): string {
  const sign = value > 0 ? '+' : '';
  const word = Math.abs(value) === 1 ? unit : (plural ?? `${unit}s`);
  return `${sign}${value} ${word}`.trim();
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function readErrorMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `Request failed (HTTP ${response.status})`;
}

export function HistoryDrawer() {
  const project = useEditor((s) => s.project);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);

  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<{ id: string; diff: ProjectDiffSummary } | null>(null);
  const requestSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const projectId = project?.id;

  const loadSnapshots = useCallback(async (id: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(snapshotsUrl(id));
      if (!response.ok) throw new Error(await readErrorMessage(response));
      const data = (await response.json()) as { snapshots: SnapshotSummary[] };
      if (seq === requestSeq.current) {
        setSnapshots(data.snapshots);
      }
    } catch (cause) {
      if (seq === requestSeq.current) {
        setError(cause instanceof Error ? cause.message : 'Unable to load snapshots.');
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSnapshots([]);
    setInspected(null);
    setError(null);
    if (open && projectId) {
      void loadSnapshots(projectId);
      inputRef.current?.focus();
    }
  }, [open, projectId, loadSnapshots]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!projectId || !trimmed || saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(snapshotsUrl(projectId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      const data = (await response.json()) as { snapshot: SnapshotSummary };
      setSnapshots((prev) => [data.snapshot, ...prev.filter((item) => item.id !== data.snapshot.id)]);
      setName('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const handleInspect = async (snapshotId: string) => {
    if (!projectId) return;
    if (inspected?.id === snapshotId) {
      setInspected(null);
      return;
    }
    setError(null);
    try {
      const response = await fetch(`${snapshotsUrl(projectId)}/${encodeURIComponent(snapshotId)}`);
      if (!response.ok) throw new Error(await readErrorMessage(response));
      const data = (await response.json()) as { diff: ProjectDiffSummary };
      setInspected({ id: snapshotId, diff: data.diff });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to inspect snapshot.');
    }
  };

  const handleDelete = async (snapshotId: string) => {
    if (!projectId || deletingId) return;
    setDeletingId(snapshotId);
    setError(null);
    try {
      const response = await fetch(`${snapshotsUrl(projectId)}/${encodeURIComponent(snapshotId)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(await readErrorMessage(response));
      setSnapshots((prev) => prev.filter((item) => item.id !== snapshotId));
      setInspected((prev) => (prev?.id === snapshotId ? null : prev));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete snapshot.');
    } finally {
      setDeletingId(null);
    }
  };

  const currentClipCount = project ? Object.keys(project.clips).length : 0;
  const currentTrackCount = project ? project.tracks.length : 0;
  const currentDurationFrames = project ? projectDuration(project) : 0;
  const currentSeconds = project ? (currentDurationFrames / project.fps).toFixed(1) : '0.0';

  return (
    <>
      <button
        type="button"
        className="ms-snapshots-trigger"
        aria-label="Snapshots"
        aria-expanded={open}
        disabled={!project}
        onClick={() => setOpen(true)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l4 2" />
        </svg>
        <span>Snapshots</span>
      </button>

      {open && project && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: Escape key is handled globally on window.
        // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click dismisses drawer.
        <div
          className="ms-drawer-backdrop"
          data-testid="snapshots-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="ms-drawer" role="dialog" aria-modal="true" aria-label="History & Snapshots">
            <div className="ms-drawer-header">
              <h2>History &amp; Snapshots</h2>
              <button
                type="button"
                className="ms-drawer-close"
                aria-label="Close snapshots drawer"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="ms-drawer-body">
              <section className="ms-drawer-card" aria-label="Current revision">
                <div className="ms-drawer-card-row">
                  <span className="ms-drawer-label">Current revision</span>
                  <span className="ms-rev-badge" data-testid="current-revision-badge">
                    r{project.revision}
                  </span>
                </div>
                <div className="ms-drawer-meta">
                  {currentClipCount} {currentClipCount === 1 ? 'clip' : 'clips'} · {currentTrackCount}{' '}
                  {currentTrackCount === 1 ? 'track' : 'tracks'} · {currentDurationFrames}f ({currentSeconds}
                  s)
                </div>
                <div className="ms-drawer-quick-history">
                  <button type="button" disabled={!canUndo} onClick={() => void undo()}>
                    ↶ Undo
                  </button>
                  <button type="button" disabled={!canRedo} onClick={() => void redo()}>
                    ↷ Redo
                  </button>
                </div>
              </section>

              <form className="ms-snapshot-form" onSubmit={(event) => void handleSave(event)}>
                <input
                  ref={inputRef}
                  type="text"
                  value={name}
                  maxLength={80}
                  aria-label="Snapshot name"
                  placeholder="e.g. Rough Cut"
                  onChange={(event) => setName(event.target.value)}
                />
                <button type="submit" disabled={saving || !name.trim() || snapshots.length >= MAX_SNAPSHOTS}>
                  {saving ? 'Saving…' : 'Save Snapshot'}
                </button>
              </form>

              {error && (
                <div className="ms-drawer-error" role="alert">
                  {error}
                </div>
              )}

              <div className="ms-snapshot-list-head">
                <span className="ms-drawer-label">Saved snapshots</span>
                <span className="ms-snapshot-count">
                  {snapshots.length} / {MAX_SNAPSHOTS}
                </span>
              </div>

              {loading ? (
                <div className="ms-snapshot-empty">Loading snapshots…</div>
              ) : snapshots.length === 0 ? (
                <div className="ms-snapshot-empty">
                  No snapshots saved yet. Save a milestone like &ldquo;Rough Cut&rdquo; before making big
                  edits.
                </div>
              ) : (
                <ul className="ms-snapshot-list">
                  {snapshots.map((snapshot) => {
                    const clipDelta = currentClipCount - snapshot.clipCount;
                    const trackDelta = currentTrackCount - snapshot.trackCount;
                    const durationDelta = currentDurationFrames - snapshot.durationFrames;
                    const unchanged = clipDelta === 0 && trackDelta === 0 && durationDelta === 0;
                    const detail = inspected?.id === snapshot.id ? inspected.diff : null;
                    return (
                      <li key={snapshot.id} className="ms-snapshot-item" data-testid="snapshot-item">
                        <div className="ms-snapshot-item-top">
                          <span className="ms-snapshot-name">{snapshot.name}</span>
                          <span className="ms-rev-badge">r{snapshot.revision}</span>
                        </div>
                        <div className="ms-drawer-meta">
                          {formatTimestamp(snapshot.createdAt)} · {snapshot.clipCount}{' '}
                          {snapshot.clipCount === 1 ? 'clip' : 'clips'} · {snapshot.trackCount}{' '}
                          {snapshot.trackCount === 1 ? 'track' : 'tracks'} · {snapshot.durationFrames}f
                        </div>
                        <div className="ms-snapshot-diffs">
                          {unchanged ? (
                            <span className="ms-diff-chip">Matches current</span>
                          ) : (
                            <>
                              {clipDelta !== 0 && (
                                <span className="ms-diff-chip" data-sign={clipDelta > 0 ? 'pos' : 'neg'}>
                                  {formatDelta(clipDelta, 'clip')}
                                </span>
                              )}
                              {trackDelta !== 0 && (
                                <span className="ms-diff-chip" data-sign={trackDelta > 0 ? 'pos' : 'neg'}>
                                  {formatDelta(trackDelta, 'track')}
                                </span>
                              )}
                              {durationDelta !== 0 && (
                                <span className="ms-diff-chip" data-sign={durationDelta > 0 ? 'pos' : 'neg'}>
                                  {durationDelta > 0 ? `+${durationDelta}f` : `${durationDelta}f`}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        {detail && (
                          <div className="ms-snapshot-detail" data-testid="snapshot-detail">
                            <span>+{detail.addedClips} clips added</span>
                            <span>-{detail.removedClips} clips removed</span>
                            <span>+{detail.addedTracks} tracks added</span>
                            <span>-{detail.removedTracks} tracks removed</span>
                            <span>
                              Duration: {detail.snapshotDurationFrames}f → {detail.currentDurationFrames}f
                            </span>
                            <span>
                              Revision delta:{' '}
                              {detail.revisionDelta >= 0 ? `+${detail.revisionDelta}` : detail.revisionDelta}
                            </span>
                          </div>
                        )}
                        <div className="ms-snapshot-actions">
                          <button type="button" onClick={() => void handleInspect(snapshot.id)}>
                            {detail ? 'Hide diff' : 'Inspect'}
                          </button>
                          <button
                            type="button"
                            className="ms-snapshot-delete"
                            disabled={deletingId === snapshot.id}
                            onClick={() => void handleDelete(snapshot.id)}
                          >
                            {deletingId === snapshot.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
