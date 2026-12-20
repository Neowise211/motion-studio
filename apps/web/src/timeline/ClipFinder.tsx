import { buildFindReplaceTextCommands, type ClipKind, FPS, searchProjectClips } from '@motion-studio/core';
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import './clipFinder.css';

type FilterKind = 'all' | 'text' | 'media' | 'audio';

const FILTERS: readonly { id: FilterKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Text' },
  { id: 'media', label: 'Media' },
  { id: 'audio', label: 'Audio' },
];

const MAX_BATCH_COMMANDS = 100;

function matchesFilter(kind: ClipKind | undefined, filter: FilterKind): boolean {
  if (!kind || filter === 'all') return true;
  if (filter === 'text') return kind === 'caption' || kind === 'motion';
  if (filter === 'media') return kind === 'video' || kind === 'image';
  return kind === 'audio';
}

function formatFrame(frame: number): string {
  const totalSeconds = Math.floor(frame / FPS);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const rem = frame % FPS;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  const ff = String(rem).padStart(2, '0');
  return `${mm}:${ss}:${ff} · ${frame}f`;
}

function plural(count: number, singular: string, pluralWord: string): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

export function ClipFinder() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchorStyle, setAnchorStyle] = useState<CSSProperties>({ top: 52, right: 12 });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const margin = 8;
    const right = Math.max(margin, window.innerWidth - rect.right);
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    if (spaceBelow < 280 && rect.top > spaceBelow) {
      setAnchorStyle({ bottom: Math.max(margin, window.innerHeight - rect.top + 6), right });
    } else {
      setAnchorStyle({ top: Math.max(margin, rect.bottom + 6), right });
    }
  }, [open]);

  const matches = useMemo(() => {
    if (!project || !open) return [];
    return searchProjectClips(project, query).filter((m) =>
      matchesFilter(project.clips[m.clipId]?.kind, filter),
    );
  }, [project, open, query, filter]);

  const replacePlan = useMemo(() => {
    if (!project || !open || !replaceOpen || !find) {
      return { commands: [], matchCount: 0, clipCount: 0, skippedLocked: 0, truncatedCount: 0 };
    }
    return buildFindReplaceTextCommands(project, { find, replace, caseSensitive, wholeWord });
  }, [project, open, replaceOpen, find, replace, caseSensitive, wholeWord]);

  const overBatchLimit = replacePlan.commands.length > MAX_BATCH_COMMANDS;

  async function handleReplaceAll() {
    if (!project || replacePlan.commands.length === 0 || overBatchLimit || busy) return;
    setBusy(true);
    setStatus(null);
    const label = `Replace "${find}"`.slice(0, 100);
    try {
      const result = await useEditor.getState().dispatch(replacePlan.commands, label);
      if (result.ok) {
        setStatus(
          `Replaced ${plural(replacePlan.matchCount, 'match', 'matches')} in ${plural(replacePlan.clipCount, 'clip', 'clips')}`,
        );
      } else if (result.error) {
        setStatus(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cf-root">
      <button
        ref={triggerRef}
        type="button"
        className="cf-toggle"
        aria-expanded={open}
        aria-controls={open ? 'tl-clip-finder' : undefined}
        title="Find clips and replace text"
        onClick={() => setOpen((v) => !v)}
      >
        Find &amp; Replace
      </button>

      {open && (
        <div
          id="tl-clip-finder"
          className="cf-panel"
          role="dialog"
          aria-label="Find and Replace"
          style={anchorStyle}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <div className="cf-head">
            <strong>Find &amp; Replace</strong>
            <button
              type="button"
              className="cf-close"
              aria-label="Close Find and Replace"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          <input
            type="search"
            aria-label="Search clips"
            placeholder="Search clips, text, assets…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <fieldset className="cf-filters" aria-label="Filter clips">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="cf-pill"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </fieldset>

          <section className="cf-results" aria-label="Search results">
            {matches.length === 0 ? (
              <p className="cf-empty">No matching clips</p>
            ) : (
              matches.map((match) => {
                const kind = project?.clips[match.clipId]?.kind ?? 'video';
                const active = selection.includes(match.clipId);
                return (
                  <button
                    key={match.clipId}
                    type="button"
                    className="cf-match"
                    aria-current={active || undefined}
                    onClick={() => {
                      useEditor.getState().select([match.clipId]);
                      playhead.seek(match.start);
                    }}
                  >
                    <span className="cf-match-top">
                      <span className="cf-kind" data-kind={kind}>
                        {kind}
                      </span>
                      <span className="cf-label">{match.label}</span>
                      <span className="cf-time">{formatFrame(match.start)}</span>
                    </span>
                    {!match.label.includes(match.snippet) && (
                      <span className="cf-snippet">
                        <span className="cf-field">{match.matchedField}</span>
                        {match.snippet}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </section>

          <div className="cf-replace-section">
            <button
              type="button"
              className="cf-replace-toggle"
              aria-expanded={replaceOpen}
              onClick={() => {
                setReplaceOpen((v) => !v);
                setStatus(null);
              }}
            >
              <span aria-hidden="true">{replaceOpen ? '▾' : '▸'}</span>
              Replace Text
            </button>

            {replaceOpen && (
              <div className="cf-replace-body">
                <div className="cf-replace-row">
                  <input
                    type="text"
                    aria-label="Find text"
                    placeholder="Find"
                    value={find}
                    onChange={(e) => {
                      setFind(e.target.value);
                      setStatus(null);
                    }}
                  />
                  <button
                    type="button"
                    className="cf-flag"
                    aria-label="Match case"
                    aria-pressed={caseSensitive}
                    title="Match case"
                    onClick={() => {
                      setCaseSensitive((v) => !v);
                      setStatus(null);
                    }}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    className="cf-flag"
                    aria-label="Whole word"
                    aria-pressed={wholeWord}
                    title="Whole word"
                    onClick={() => {
                      setWholeWord((v) => !v);
                      setStatus(null);
                    }}
                  >
                    W
                  </button>
                </div>

                <input
                  type="text"
                  aria-label="Replace with"
                  placeholder="Replace with"
                  value={replace}
                  onChange={(e) => {
                    setReplace(e.target.value);
                    setStatus(null);
                  }}
                />

                <div className="cf-replace-footer">
                  <span className="cf-stats" aria-live="polite">
                    {find.length === 0 ? (
                      'Enter text to replace'
                    ) : (
                      <>
                        {`${plural(replacePlan.matchCount, 'match', 'matches')} in ${plural(replacePlan.clipCount, 'clip', 'clips')}`}
                        {replacePlan.skippedLocked > 0 && (
                          <span className="cf-stats-warn">
                            {` · ${replacePlan.skippedLocked} locked skipped`}
                          </span>
                        )}
                        {replacePlan.truncatedCount > 0 && (
                          <span className="cf-stats-warn">{` · ${replacePlan.truncatedCount} clamped`}</span>
                        )}
                        {overBatchLimit && (
                          <span className="cf-stats-warn">{` · limit ${MAX_BATCH_COMMANDS} clips`}</span>
                        )}
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    className="cf-apply"
                    disabled={replacePlan.commands.length === 0 || overBatchLimit || busy}
                    onClick={() => void handleReplaceAll()}
                  >
                    Replace All
                  </button>
                </div>

                {status && (
                  <p className="cf-status" aria-live="polite">
                    {status}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
