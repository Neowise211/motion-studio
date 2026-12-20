import { projectDuration } from '@motion-studio/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type ExportFormat,
  type ExportOptions,
  type ExportQuality,
  type ExportRecord,
  exportDownloadUrl,
  listExports,
} from '../api/client';
import { running } from '../state/export';
import { editor, playhead, useEditor } from '../state/store';
import './exportStudio.css';

const FORMAT_LABELS: { value: ExportFormat; label: string; short: string }[] = [
  { value: 'mp4', label: 'MP4 (H.264)', short: 'MP4' },
  { value: 'webm', label: 'WebM (VP9)', short: 'WEBM' },
  { value: 'gif', label: 'Animated GIF', short: 'GIF' },
];

const QUALITY_LABELS: { value: ExportQuality; label: string }[] = [
  { value: 'draft', label: 'Draft (Fast)' },
  { value: 'standard', label: 'Standard' },
  { value: 'high', label: 'High' },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function clampFrame(frame: number, duration: number): number {
  if (duration <= 0) return 0;
  return Math.max(0, Math.min(duration - 1, Math.round(frame)));
}

export function Export() {
  const project = useEditor((state) => state.project);
  const ready = useEditor((state) => !!state.project && !state.previewProposal);
  const preview = useEditor((state) => !!state.previewProposal);
  const job = editor.exports.useJob((state) => state.job);
  const busy = running(job);
  const percent = job ? Math.floor(job.progress * 100) : 0;

  const duration = project ? projectDuration(project) : 0;
  const maxFrame = Math.max(0, duration - 1);

  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [quality, setQuality] = useState<ExportQuality>('standard');
  const [rangeMode, setRangeMode] = useState<'full' | 'custom'>('full');
  const [fromFrame, setFromFrame] = useState(0);
  const [toFrame, setToFrame] = useState(0);
  const [history, setHistory] = useState<ExportRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const popoverRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const projectId = project?.id;
  const jobPhase = job?.phase;

  useEffect(() => {
    setToFrame((prev) => (prev === 0 && maxFrame > 0 ? maxFrame : clampFrame(prev, duration)));
    setFromFrame((prev) => clampFrame(prev, duration));
  }, [duration, maxFrame]);

  const refreshHistory = useCallback(async () => {
    if (!projectId) {
      setHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const data = await listExports(projectId);
      setHistory(data.exports ?? []);
    } catch {
      // Keep UI functional if listing history fails or is unavailable.
    } finally {
      setLoadingHistory(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    void refreshHistory();
  }, [open, refreshHistory]);

  useEffect(() => {
    if (open && jobPhase === 'done') void refreshHistory();
  }, [open, jobPhase, refreshHistory]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || toggleRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const rangeInvalid =
    rangeMode === 'custom' &&
    (duration <= 0 ||
      !Number.isInteger(fromFrame) ||
      !Number.isInteger(toFrame) ||
      fromFrame < 0 ||
      toFrame > maxFrame ||
      fromFrame > toFrame);

  function buildOptions(): ExportOptions {
    const base: ExportOptions = { format, quality };
    if (rangeMode === 'custom') {
      base.fromFrame = fromFrame;
      base.toFrame = toFrame;
    }
    return base;
  }

  function startExport() {
    if (!ready || busy || rangeInvalid) return;
    void editor.exportVideo(buildOptions());
    setOpen(false);
  }

  function setInToPlayhead() {
    const next = clampFrame(playhead.frame, duration);
    setFromFrame(next);
    if (next > toFrame) setToFrame(next);
  }

  function setOutToPlayhead() {
    const next = clampFrame(playhead.frame, duration);
    setToFrame(next);
    if (next < fromFrame) setFromFrame(next);
  }

  const activeFormat = job?.format ?? 'mp4';
  const activeFormatUpper = activeFormat.toUpperCase();
  const formatUpper = format.toUpperCase();

  return (
    <>
      <div className="ms-export-split">
        <button
          className="ms-primary ms-export-button"
          type="button"
          disabled={!ready || busy || rangeInvalid}
          title={
            preview
              ? 'End the proposal preview before exporting'
              : `Export the saved project as ${formatUpper}`
          }
          onClick={startExport}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 10V2m-3 3 3-3 3 3M2 9v4h12V9" />
          </svg>
          Export
        </button>
        <button
          ref={toggleRef}
          className="ms-primary ms-export-toggle"
          type="button"
          aria-label="Export settings"
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={!project}
          title="Export settings and history"
          onClick={() => setOpen((value) => !value)}
        >
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 4.5 6 8l3.5-3.5" />
          </svg>
        </button>
      </div>

      {open && (
        <div ref={popoverRef} className="ms-export-popover" role="dialog" aria-label="Export Studio">
          <div className="ms-export-popover-head">
            <h2>Export Studio</h2>
            <button
              type="button"
              className="ms-export-close"
              aria-label="Close export settings"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          <div className="ms-export-group">
            <span className="ms-export-group-label">Format</span>
            <fieldset className="ms-export-segmented" aria-label="Export format">
              {FORMAT_LABELS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="ms-export-option"
                  aria-pressed={format === item.value}
                  onClick={() => setFormat(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          </div>

          <div className="ms-export-group">
            <span className="ms-export-group-label">Quality</span>
            <fieldset className="ms-export-segmented" aria-label="Export quality">
              {QUALITY_LABELS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="ms-export-option"
                  aria-pressed={quality === item.value}
                  onClick={() => setQuality(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          </div>

          <div className="ms-export-group">
            <span className="ms-export-group-label">Range</span>
            <fieldset className="ms-export-segmented two" aria-label="Export range">
              <button
                type="button"
                className="ms-export-option"
                aria-pressed={rangeMode === 'full'}
                onClick={() => setRangeMode('full')}
              >
                Full Timeline
              </button>
              <button
                type="button"
                className="ms-export-option"
                aria-pressed={rangeMode === 'custom'}
                onClick={() => setRangeMode('custom')}
              >
                Custom Range
              </button>
            </fieldset>
            {rangeMode === 'custom' && (
              <div className="ms-export-range">
                <div className="ms-export-range-row">
                  <label>
                    From frame
                    <input
                      type="number"
                      min={0}
                      max={maxFrame}
                      value={fromFrame}
                      onChange={(event) => setFromFrame(Number(event.target.value))}
                    />
                  </label>
                  <button type="button" className="ms-export-pin" onClick={setInToPlayhead}>
                    Set In to Playhead
                  </button>
                </div>
                <div className="ms-export-range-row">
                  <label>
                    To frame
                    <input
                      type="number"
                      min={0}
                      max={maxFrame}
                      value={toFrame}
                      onChange={(event) => setToFrame(Number(event.target.value))}
                    />
                  </label>
                  <button type="button" className="ms-export-pin" onClick={setOutToPlayhead}>
                    Set Out to Playhead
                  </button>
                </div>
                {duration > 0 ? (
                  <p className="ms-export-hint">
                    Timeline: 0–{maxFrame} ({duration} frames)
                  </p>
                ) : (
                  <p className="ms-export-error">Add clips before exporting a custom frame range.</p>
                )}
                {duration > 0 && rangeInvalid && (
                  <p className="ms-export-error">Choose frames between 0 and {maxFrame} (From ≤ To).</p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="ms-primary ms-export-submit"
            disabled={!ready || busy || rangeInvalid}
            onClick={startExport}
          >
            Export {formatUpper}
          </button>

          <section className="ms-export-history" aria-label="Recent exports">
            <span className="ms-export-group-label">Recent Exports</span>
            {loadingHistory && history.length === 0 ? (
              <p className="ms-export-empty">Loading exports…</p>
            ) : history.length === 0 ? (
              <p className="ms-export-empty">No exports yet.</p>
            ) : (
              <ul>
                {history.map((item) => (
                  <li key={item.filename}>
                    <span className="ms-export-badge" data-format={item.format}>
                      {item.format}
                    </span>
                    <div className="ms-export-meta">
                      <span title={item.filename}>{item.filename}</span>
                      <small>
                        {formatBytes(item.sizeBytes)}
                        {item.revision !== null ? ` · Rev ${item.revision}` : ''}
                        {item.fromFrame !== undefined && item.toFrame !== undefined
                          ? ` · f${item.fromFrame}–${item.toFrame}`
                          : ''}
                      </small>
                    </div>
                    {projectId && (
                      <a
                        className="ms-export-download"
                        href={exportDownloadUrl(projectId, item.filename)}
                        download={item.filename}
                      >
                        Save
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {job && (
        <section className="ms-export" data-running={busy} aria-label={`${activeFormatUpper} export`}>
          <div className="ms-export-title">
            <b>{job.name}</b>
            <span>
              {activeFormatUpper} · Rev {job.revision}
            </span>
            {!busy && (
              <button type="button" aria-label="Dismiss export" onClick={editor.exports.clear}>
                ×
              </button>
            )}
          </div>
          {busy ? (
            <>
              <div className="ms-export-line">
                <span role="status">{job.reconnecting ? 'Reconnecting' : job.phase}</span>
                <span>{percent}%</span>
              </div>
              <progress aria-label="Export progress" max={1} value={job.progress} />
            </>
          ) : job.phase === 'done' ? (
            <div role="status">
              Export complete<code>{job.outputPath}</code>
            </div>
          ) : (
            <div role="alert">
              {job.error ?? (job.phase === 'cancelled' ? 'Export cancelled.' : 'Export failed.')}
            </div>
          )}
        </section>
      )}
    </>
  );
}
