import { running } from '../state/export';
import { editor, useEditor } from '../state/store';

export function Export() {
  const ready = useEditor((state) => !!state.project && !state.previewProposal);
  const preview = useEditor((state) => !!state.previewProposal);
  const job = editor.exports.useJob((state) => state.job);
  const busy = running(job);
  const percent = job ? Math.floor(job.progress * 100) : 0;
  return (
    <>
      <button
        className="ms-primary ms-export-button"
        type="button"
        disabled={!ready || busy}
        title={preview ? 'End the proposal preview before exporting' : 'Export the saved project as MP4'}
        onClick={() => void editor.exportVideo()}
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
      {job && (
        <section className="ms-export" data-running={busy} aria-label="MP4 export">
          <div className="ms-export-title">
            <b>{job.name}</b>
            <span>MP4 · Rev {job.revision}</span>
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
