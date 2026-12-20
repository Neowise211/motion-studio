import {
  buildAutoSceneMarkersCommands,
  buildClearMarkersCommands,
  buildImportChaptersCommands,
  type Command,
  formatChapterTime,
  formatYouTubeChapters,
  type Marker,
  newId,
  type Project,
  sortMarkers,
} from '@motion-studio/core';
import { useState } from 'react';
import { playhead } from '../state/store';
import { send } from './actions';
import { nextMarkerLabel } from './animation';
import './markerStudio.css';

const BATCH_LIMIT = 100;

function sendChunked(commands: Command[], label: string) {
  for (let i = 0; i < commands.length; i += BATCH_LIMIT) {
    send(commands.slice(i, i + BATCH_LIMIT), label);
  }
}

export function MarkerStudio({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const markers = sortMarkers(project.markers);
  const chapters = formatYouTubeChapters(project);

  function addAtPlayhead() {
    const label = nextMarkerLabel(markers.map((m) => m.label));
    send([{ op: 'marker.set', id: newId('mrk'), at: playhead.frame, label }], 'Add marker');
    setStatus(`Added ${label}`);
  }

  function autoMarkScenes() {
    const commands = buildAutoSceneMarkersCommands(project);
    if (!commands.length) {
      setStatus('No new scene boundaries to mark');
      return;
    }
    sendChunked(commands, 'Auto-mark scenes');
    setStatus(`Added ${commands.length} scene marker${commands.length === 1 ? '' : 's'}`);
  }

  function clearAll() {
    const commands = buildClearMarkersCommands(project);
    if (!commands.length) return;
    sendChunked(commands, 'Clear markers');
    setStatus(`Cleared ${commands.length} marker${commands.length === 1 ? '' : 's'}`);
  }

  async function copyChapters() {
    if (!chapters) return;
    setShowPreview(true);
    try {
      await navigator.clipboard?.writeText(chapters);
      setStatus('Copied chapters');
    } catch {
      setStatus('Chapters ready to copy');
    }
  }

  function importChapters() {
    const commands = buildImportChaptersCommands(project, importText);
    if (!commands.length) {
      setStatus('No valid timestamps found');
      return;
    }
    sendChunked(commands, 'Import chapters');
    setImportText('');
    setShowImport(false);
    setStatus(`Imported ${commands.length} chapter${commands.length === 1 ? '' : 's'}`);
  }

  function commitRename(marker: Marker, raw: string) {
    const label = raw.trim().slice(0, 100);
    if (label && label !== marker.label) {
      send([{ op: 'marker.set', id: marker.id, at: marker.at, label }], 'Rename marker');
    }
  }

  return (
    <section className="ms-studio" aria-label="Markers and Chapters">
      <button
        type="button"
        className="ms-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ms-toggle-caret" aria-hidden="true">
          {open ? '▼' : '▶'}
        </span>
        <span>Markers &amp; Chapters</span>
        <span className="ms-count">{markers.length}</span>
      </button>
      {open && (
        <div className="ms-body">
          <div className="ms-actions">
            <button type="button" onClick={addAtPlayhead}>
              Add at Playhead
            </button>
            <button type="button" onClick={autoMarkScenes}>
              Auto-Mark Scenes
            </button>
            <button type="button" disabled={!chapters} onClick={() => void copyChapters()}>
              Copy YouTube Chapters
            </button>
            <button type="button" aria-expanded={showImport} onClick={() => setShowImport((prev) => !prev)}>
              Import Chapters
            </button>
            {markers.length > 0 && (
              <button type="button" className="ms-danger" onClick={clearAll}>
                Clear All
              </button>
            )}
            {status && (
              <span className="ms-status" role="status">
                {status}
              </span>
            )}
          </div>

          {markers.length === 0 ? (
            <p className="ms-empty">No markers yet. Add one at the playhead or auto-mark scenes.</p>
          ) : (
            <ul className="ms-list">
              {markers.map((m) => (
                <li key={m.id} className="ms-item" data-marker-row={m.id}>
                  <button
                    type="button"
                    className="ms-seek"
                    title={`Seek to frame ${m.at}`}
                    aria-label={`Seek to ${formatChapterTime(m.at, project.fps)}`}
                    onClick={() => playhead.seek(m.at)}
                  >
                    {formatChapterTime(m.at, project.fps)}
                  </button>
                  <span className="ms-frame">{m.at}f</span>
                  <input
                    key={`${m.id}:${m.label}`}
                    type="text"
                    className="ms-rename"
                    aria-label={`Rename marker at ${formatChapterTime(m.at, project.fps)}`}
                    maxLength={100}
                    defaultValue={m.label}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') {
                        e.currentTarget.value = m.label;
                        e.currentTarget.blur();
                      }
                    }}
                    onBlur={(e) => {
                      const next = e.currentTarget.value.trim();
                      if (!next) e.currentTarget.value = m.label;
                      else commitRename(m, next);
                    }}
                  />
                  <button
                    type="button"
                    className="ms-remove"
                    aria-label={`Delete marker ${m.label}`}
                    title="Delete marker"
                    onClick={() => send([{ op: 'marker.remove', id: m.id }], 'Remove marker')}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {(showPreview || showImport) && (
            <div className="ms-panels">
              {showPreview && (
                <div className="ms-panel">
                  <div className="ms-panel-head">
                    <span>YouTube Chapters Preview</span>
                    <button type="button" onClick={() => setShowPreview(false)}>
                      Hide
                    </button>
                  </div>
                  <pre className="ms-preview" data-testid="chapter-preview">
                    {chapters || 'No markers to export'}
                  </pre>
                </div>
              )}
              {showImport && (
                <div className="ms-panel">
                  <div className="ms-panel-head">
                    <span>Paste MM:SS Chapter List</span>
                    <button type="button" disabled={!importText.trim()} onClick={importChapters}>
                      Apply Import
                    </button>
                  </div>
                  <textarea
                    className="ms-textarea"
                    aria-label="Chapter list input"
                    placeholder={'00:00 Intro\n00:15 Feature Demo\n01:00 Summary'}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
