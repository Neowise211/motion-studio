import { playhead } from '../state/store';
import './polish.css';

export type CritiqueDimension =
  'scale' | 'layout' | 'typography' | 'colour' | 'motion' | 'timing' | 'contrast';

export type CritiqueIssue = {
  severity: 'critical' | 'major' | 'minor';
  dimension: CritiqueDimension;
  frame: number | null;
  message: string;
  suggestion: string;
};

export type CritiqueResult = {
  projectId: string;
  revision: number;
  proposalId?: string;
  preset: string;
  fps: number;
  durationFrames: number;
  sampledFrames: number[];
  hasReference: boolean;
  scores: Record<CritiqueDimension, number> & { overall: number };
  readyToShip: boolean;
  polishChecklist: Record<string, boolean>;
  issues: CritiqueIssue[];
  worstFrames: { frame: number; score: number; issues: number; reason: string }[];
  contactSheetPngBase64?: string;
};

const DIMENSIONS: readonly { key: CritiqueDimension; label: string }[] = [
  { key: 'scale', label: 'Scale' },
  { key: 'layout', label: 'Layout' },
  { key: 'typography', label: 'Typography' },
  { key: 'colour', label: 'Colour' },
  { key: 'motion', label: 'Motion' },
  { key: 'timing', label: 'Timing' },
  { key: 'contrast', label: 'Contrast' },
];

function scoreTone(score: number): 'good' | 'warn' | 'bad' {
  if (score >= 75) return 'good';
  if (score >= 50) return 'warn';
  return 'bad';
}

export function formatCritiquePrompt(critique: CritiqueResult): string {
  const { scores, issues, worstFrames, proposalId, hasReference } = critique;
  const target = proposalId ? `proposal ${proposalId}` : `committed revision ${critique.revision}`;
  const lines = [
    `Polish pass on ${target}${hasReference ? ' (compared against reference)' : ''}: overall score ${scores.overall}/100 (${critique.readyToShip ? 'ready to ship' : 'needs polish'}).`,
    `Scores: scale ${scores.scale}, layout ${scores.layout}, typography ${scores.typography}, colour ${scores.colour}, motion ${scores.motion}, timing ${scores.timing}, contrast ${scores.contrast}.`,
  ];
  if (issues.length > 0) {
    lines.push('Issues to fix (highest priority first):');
    for (const issue of issues.slice(0, 8)) {
      const where = issue.frame !== null ? `frame ${issue.frame}` : 'sequence';
      lines.push(
        `- [${issue.severity}/${issue.dimension}] (${where}) ${issue.message} Fix: ${issue.suggestion}`,
      );
    }
  }
  if (worstFrames.length > 0) {
    const worst = worstFrames.map((w) => `f${w.frame} (${w.score}/100: ${w.reason})`).join('; ');
    lines.push(`Worst frames: ${worst}.`);
  }
  lines.push(
    'Please propose targeted visual polish edits to address the issues above and re-check with frame_preview or visual_critique.',
  );
  return lines.join('\n');
}

export function hasBlockingIssues(critique: CritiqueResult): boolean {
  return (
    !critique.readyToShip &&
    critique.issues.some((issue) => issue.severity === 'critical' || issue.severity === 'major')
  );
}

export type PolishCardProps = {
  critique: CritiqueResult;
  onSendCritique: (prompt: string) => void;
  onSeekFrame?: (frame: number) => void;
  disabled?: boolean;
};

export function PolishCard({
  critique,
  onSendCritique,
  onSeekFrame = (frame) => playhead.seek(frame),
  disabled = false,
}: PolishCardProps) {
  const { scores, readyToShip, issues, contactSheetPngBase64 } = critique;
  const targetLabel = critique.proposalId ? 'Proposal' : `Rev ${critique.revision}`;

  return (
    <article className="ms-polish-card" aria-label="Visual polish critique">
      <header className="ms-polish-header">
        <div className="ms-polish-title">
          <strong>Polish pass</strong>
          <small className="ms-polish-meta">
            {targetLabel}
            {critique.hasReference ? ' · vs reference' : ''}
          </small>
        </div>
        <div className="ms-polish-badges">
          <span className={`ms-polish-badge ms-polish-badge--${readyToShip ? 'ready' : 'needs'}`}>
            {readyToShip ? 'Ready to ship' : 'Needs polish'}
          </span>
          <span className={`ms-polish-overall ms-polish-tone--${scoreTone(scores.overall)}`}>
            {scores.overall}/100
          </span>
        </div>
      </header>

      <section className="ms-polish-scores" aria-label="Dimension scores">
        {DIMENSIONS.map(({ key, label }) => {
          const value = scores[key];
          const tone = scoreTone(value);
          return (
            <div key={key} className="ms-polish-score-row">
              <span className="ms-polish-score-label">{label}</span>
              <div
                className="ms-polish-bar"
                role="progressbar"
                aria-label={`${label} score`}
                aria-valuenow={value}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`ms-polish-bar-fill ms-polish-bar-fill--${tone}`}
                  style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
                />
              </div>
              <span className="ms-polish-score-value">{value}</span>
            </div>
          );
        })}
      </section>

      {contactSheetPngBase64 && (
        <figure className="ms-polish-sheet-wrap">
          <img
            className="ms-polish-sheet"
            src={`data:image/png;base64,${contactSheetPngBase64}`}
            alt="Critique contact sheet"
          />
        </figure>
      )}

      <section className="ms-polish-issues" aria-label="Critique issues">
        {issues.length === 0 ? (
          <p className="ms-polish-empty">No visual issues detected in sampled frames.</p>
        ) : (
          issues.map((issue) => {
            const key = `${issue.severity}-${issue.dimension}-${issue.frame ?? 'seq'}-${issue.message}`;
            const content = (
              <>
                <span className="ms-polish-issue-head">
                  <span className={`ms-polish-sev ms-polish-sev--${issue.severity}`}>{issue.severity}</span>
                  <span className="ms-polish-dim">{issue.dimension}</span>
                  {issue.frame !== null && <span className="ms-polish-frame">f{issue.frame}</span>}
                </span>
                <span className="ms-polish-issue-msg">{issue.message}</span>
                <small className="ms-polish-issue-tip">{issue.suggestion}</small>
              </>
            );
            return issue.frame !== null ? (
              <button
                key={key}
                type="button"
                className="ms-polish-issue ms-polish-issue--clickable"
                onClick={() => onSeekFrame(issue.frame as number)}
              >
                {content}
              </button>
            ) : (
              <div key={key} className="ms-polish-issue">
                {content}
              </div>
            );
          })
        )}
      </section>

      <footer className="ms-polish-footer">
        <button
          type="button"
          className="ms-send"
          disabled={disabled}
          onClick={() => onSendCritique(formatCritiquePrompt(critique))}
        >
          Send critique to agent
        </button>
      </footer>
    </article>
  );
}
