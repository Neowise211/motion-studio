import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import {
  analyzeProjectQuality,
  type QualityCategory,
  type QualityIssue,
  type QualitySeverity,
} from './qualityCheck';
import './qualityHud.css';

const SEVERITY_META: Record<QualitySeverity, { label: string }> = {
  error: { label: 'Errors' },
  warning: { label: 'Warnings' },
  info: { label: 'Suggestions' },
};

const CATEGORY_LABELS: Record<QualityCategory, string> = {
  typography: 'Type',
  camera: 'Camera',
  safeArea: 'Safe Area',
  contrast: 'Contrast',
  gap: 'Gap',
  pacing: 'Pacing',
};

const SEVERITIES: QualitySeverity[] = ['error', 'warning', 'info'];

function toneFor(score: number): 'emerald' | 'amber' | 'red' {
  if (score >= 80) return 'emerald';
  if (score >= 60) return 'amber';
  return 'red';
}

function formatFrame(frame: number, fps: number): string {
  const totalSeconds = Math.floor(frame / fps);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const rem = frame % fps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function QualityHud() {
  const project = useEditor((s) => s.project);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 58, right: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const popoverId = useId();

  const report = useMemo(() => (project ? analyzeProjectQuality(project) : null), [project]);

  const grouped = useMemo(() => {
    const map = new Map<QualitySeverity, QualityIssue[]>([
      ['error', []],
      ['warning', []],
      ['info', []],
    ]);
    if (report) {
      for (const issue of report.issues) map.get(issue.severity)?.push(issue);
    }
    return map;
  }, [report]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const right = Math.max(12, Math.min(window.innerWidth - 360, window.innerWidth - rect.right));
      setPos({ top: Math.round(rect.bottom + 8), right: Math.round(right) });
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && (triggerRef.current?.contains(target) || popoverRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!project || !report) return null;

  const tone = toneFor(report.score);
  const count = report.issues.length;
  const issueSuffix = count > 0 ? ` (${count} ${count === 1 ? 'issue' : 'issues'})` : '';

  const handleSelectIssue = (issue: QualityIssue) => {
    if (issue.frame !== undefined) playhead.seek(issue.frame);
    if (issue.clipId) useEditor.getState().select([issue.clipId]);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ms-quality-pill"
        data-tone={tone}
        data-testid="quality-badge"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        title="Inspect live project quality diagnostics"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ms-quality-dot" aria-hidden="true" />
        Quality {report.grade} · {report.score}
        {issueSuffix}
      </button>
      {open && (
        <section
          ref={popoverRef}
          id={popoverId}
          className="ms-quality-popover"
          data-testid="quality-popover"
          aria-label="Project quality diagnostics"
          style={{ top: pos.top, right: pos.right }}
        >
          <div className="ms-quality-head">
            <span className="ms-quality-grade" data-tone={tone}>
              {report.grade}
            </span>
            <div className="ms-quality-head-copy">
              <strong>Project Quality</strong>
              <span>
                {report.score} / 100 ·{' '}
                {count === 0 ? 'All checks passing' : `${count} ${count === 1 ? 'issue' : 'issues'}`}
              </span>
            </div>
            <button
              type="button"
              className="ms-quality-close"
              aria-label="Close quality diagnostics"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          {count === 0 ? (
            <div className="ms-quality-empty" data-testid="quality-empty">
              All clear — no typography, contrast, safe-area, camera, gap, or pacing issues detected.
            </div>
          ) : (
            <div className="ms-quality-body">
              {SEVERITIES.map((severity) => {
                const items = grouped.get(severity) ?? [];
                if (items.length === 0) return null;
                return (
                  <section key={severity} className="ms-quality-group" data-severity={severity}>
                    <h3>
                      <span>{SEVERITY_META[severity].label}</span>
                      <span className="ms-quality-count">{items.length}</span>
                    </h3>
                    <ul>
                      {items.map((issue) => (
                        <li key={issue.id}>
                          <button
                            type="button"
                            className="ms-quality-issue"
                            data-severity={issue.severity}
                            data-testid={`quality-issue-${issue.id}`}
                            onClick={() => handleSelectIssue(issue)}
                          >
                            <span className="ms-quality-issue-meta">
                              <span className="ms-quality-cat">{CATEGORY_LABELS[issue.category]}</span>
                              {issue.frame !== undefined && (
                                <span className="ms-quality-time">
                                  {formatFrame(issue.frame, project.fps)} · f{issue.frame}
                                </span>
                              )}
                            </span>
                            <span className="ms-quality-msg">{issue.message}</span>
                            <span className="ms-quality-hint">{issue.fixHint}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </section>
      )}
    </>
  );
}
