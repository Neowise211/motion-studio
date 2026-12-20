import { analyzeProjectStats, type Project } from '@motion-studio/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import './projectStats.css';

const POPOVER_WIDTH = 328;
const VIEWPORT_MARGIN = 12;

type PopoverPos = { top: number; left: number };

function pct(ratio: number): number {
  return Math.round(Math.max(0, Math.min(1, ratio)) * 100);
}

export function ProjectStatsPopover({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ top: 58, left: 16 });
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const stats = useMemo(() => analyzeProjectStats(project), [project]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN);
      const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);
      const top = Math.min(rect.bottom + 8, Math.max(VIEWPORT_MARGIN, window.innerHeight - 120));
      setPos({ top, left });
    };
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && event.target instanceof Node && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    updatePosition();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  const bins = [
    { key: 'fast', label: '<1.5s', count: stats.buckets.fastUnder1_5s },
    { key: 'energetic', label: '1.5–3.5s', count: stats.buckets.energetic1_5to3_5s },
    { key: 'steady', label: '3.5–6s', count: stats.buckets.steady3_5to6s },
    { key: 'slow', label: '>6s', count: stats.buckets.slowOver6s },
  ] as const;
  const maxBin = Math.max(1, ...bins.map((bin) => bin.count));
  const audioPct = pct(stats.audioCoverageRatio);
  const motionPct = pct(stats.motionCoverageRatio);
  const topTemplates = stats.templates.slice(0, 5);
  const shotLabel = stats.shotCount === 1 ? 'shot' : 'shots';

  return (
    <div className="ms-stats-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ms-stats-trigger"
        data-testid="project-stats-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="View project pacing and composition analytics"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ms-stats-dot" data-pacing={stats.pacingLabel} aria-hidden="true" />
        <span>
          {stats.durationSec.toFixed(1)}s · {stats.shotCount} {shotLabel}
        </span>
      </button>
      {open && (
        <div
          className="ms-stats-popover"
          role="dialog"
          aria-label="Project analytics"
          data-testid="project-stats-popover"
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="ms-stats-head">
            <h3>Project Analytics</h3>
            <span className="ms-stats-badge" data-testid="project-stats-pacing">
              <span className="ms-stats-dot" data-pacing={stats.pacingLabel} aria-hidden="true" />
              {stats.pacingLabel}
            </span>
          </div>

          <div className="ms-stats-kpis">
            <div className="ms-stats-kpi">
              <span>Avg Shot</span>
              <strong>{stats.shotCount > 0 ? `${stats.avgShotSec.toFixed(1)}s` : '—'}</strong>
            </div>
            <div className="ms-stats-kpi">
              <span>Range</span>
              <strong>
                {stats.shotCount > 0 ? `${stats.minShotSec.toFixed(1)}–${stats.maxShotSec.toFixed(1)}s` : '—'}
              </strong>
            </div>
            <div className="ms-stats-kpi">
              <span>Transitions</span>
              <strong>{stats.transitionCount}</strong>
            </div>
          </div>

          <div className="ms-stats-section">
            <div className="ms-stats-label-row">
              <span className="ms-stats-label">Shot Pacing</span>
              <span className="ms-stats-sub">
                {stats.shotCount} {shotLabel}
              </span>
            </div>
            <section className="ms-stats-histogram" aria-label="Shot pacing histogram">
              {bins.map((bin) => {
                const heightPct = bin.count === 0 ? 0 : Math.max(12, Math.round((bin.count / maxBin) * 100));
                return (
                  <div className="ms-stats-bin" key={bin.key}>
                    <span className="ms-stats-bin-count">{bin.count}</span>
                    <div className="ms-stats-bin-track">
                      <div
                        className="ms-stats-bin-fill"
                        data-bucket={bin.key}
                        data-empty={bin.count === 0}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="ms-stats-bin-label">{bin.label}</span>
                  </div>
                );
              })}
            </section>
          </div>

          <div className="ms-stats-section">
            <div className="ms-stats-label-row">
              <span className="ms-stats-label">Audio Coverage</span>
              <span className="ms-stats-value" data-testid="project-stats-audio">
                {audioPct}%
              </span>
            </div>
            <div
              className="ms-stats-meter"
              role="progressbar"
              aria-label="Audio coverage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={audioPct}
            >
              <div className="ms-stats-meter-fill" data-kind="audio" style={{ width: `${audioPct}%` }} />
            </div>
          </div>

          <div className="ms-stats-section">
            <div className="ms-stats-label-row">
              <span className="ms-stats-label">Motion Density</span>
              <span className="ms-stats-value" data-testid="project-stats-motion">
                {motionPct}%
              </span>
            </div>
            <div
              className="ms-stats-meter"
              role="progressbar"
              aria-label="Motion density"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={motionPct}
            >
              <div className="ms-stats-meter-fill" style={{ width: `${motionPct}%` }} />
            </div>
            <span className="ms-stats-sub">
              {stats.keyedClipCount} keyed · {stats.totalKeyframeCount} keyframes
            </span>
          </div>

          <div className="ms-stats-section">
            <div className="ms-stats-label-row">
              <span className="ms-stats-label">Top Templates</span>
              <span className="ms-stats-sub">{stats.templates.length} used</span>
            </div>
            {topTemplates.length === 0 ? (
              <span className="ms-stats-sub">No motion templates yet</span>
            ) : (
              <ul className="ms-stats-templates" data-testid="project-stats-templates">
                {topTemplates.map((item) => (
                  <li key={item.componentId}>
                    <code>{item.componentId}</code>
                    <span className="ms-stats-count">×{item.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="ms-stats-footer">
            <span>
              {stats.trackCount} tracks · {stats.clipCount} clips · {stats.markerCount} markers
            </span>
            <span>
              {stats.assetCount} assets · {stats.generatedComponentCount} gen
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
