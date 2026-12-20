import type { Asset } from '@motion-studio/core';
import { type DragEvent, useCallback, useMemo, useRef, useState } from 'react';
import { assetUrlsFor } from '../player/assetUrls';
import { playhead, useEditor } from '../state/store';
import {
  type AssetKindFilter,
  type AssetSummary,
  buildInsertAssetCommand,
  countAssetsByKind,
  filterAssetSummaries,
  isSupportedMediaFile,
  summarizeProjectAssets,
} from './assetBinModel';
import { importAsset } from './importAsset';
import './assetBin.css';

const FILTER_OPTIONS: { value: AssetKindFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
];

const KIND_LABELS: Record<Asset['kind'], { badge: string; glyph: string }> = {
  image: { badge: 'Image', glyph: '▣' },
  video: { badge: 'Video', glyph: '▶' },
  audio: { badge: 'Audio', glyph: '♪' },
};

function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return types ? Array.from(types).includes('Files') : false;
}

function AssetCard({
  summary,
  url,
  disabled,
  onInsert,
}: {
  summary: AssetSummary;
  url: string | undefined;
  disabled: boolean;
  onInsert: (asset: Asset) => void;
}) {
  const { asset, kind, usageCount, formattedDuration, resolutionLabel } = summary;
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = kind === 'image' && !!url && !imageFailed;
  const meta = KIND_LABELS[kind];

  return (
    <article className="asset-bin-card" data-asset-id={asset.id}>
      <div className="asset-bin-thumb">
        {showImage ? (
          <img src={url} alt={asset.name} loading="lazy" onError={() => setImageFailed(true)} />
        ) : (
          <div className="asset-bin-media-badge" aria-hidden="true">
            <span className="asset-bin-media-glyph">{meta.glyph}</span>
            <span>{meta.badge}</span>
          </div>
        )}
        <span className="asset-bin-kind-chip">{meta.badge}</span>
      </div>

      <div className="asset-bin-meta">
        <span className="asset-bin-name" title={asset.name}>
          {asset.name}
        </span>
        <div className="asset-bin-badges">
          {resolutionLabel && <span className="asset-bin-badge">{resolutionLabel}</span>}
          {formattedDuration && <span className="asset-bin-badge">{formattedDuration}</span>}
          <span
            className={`asset-bin-badge ${usageCount > 0 ? 'asset-bin-badge--used' : 'asset-bin-badge--unused'}`}
          >
            {usageCount > 0 ? `Used ${usageCount}×` : 'Unused'}
          </span>
        </div>
      </div>

      <button type="button" className="asset-bin-add-btn" disabled={disabled} onClick={() => onInsert(asset)}>
        Add at Playhead
      </button>
    </article>
  );
}

export function AssetBin() {
  const project = useEditor((s) => s.project);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [kindFilter, setKindFilter] = useState<AssetKindFilter>('all');
  const [query, setQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const summaries = useMemo(() => (project ? summarizeProjectAssets(project) : []), [project]);
  const counts = useMemo(() => countAssetsByKind(summaries), [summaries]);
  const visible = useMemo(
    () => filterAssetSummaries(summaries, { kind: kindFilter, query }),
    [summaries, kindFilter, query],
  );
  const urls = useMemo(() => (project ? assetUrlsFor(project, project, null) : {}), [project]);

  const handleFiles = useCallback(async (files: File[]) => {
    const activeProject = useEditor.getState().project;
    if (!activeProject || files.length === 0) return;
    setError('');
    setImporting(true);
    const failures: string[] = [];
    try {
      for (const file of files) {
        if (!isSupportedMediaFile(file)) {
          failures.push(`Unsupported file type: ${file.name}`);
          continue;
        }
        try {
          await importAsset(activeProject.id, file);
        } catch (err) {
          failures.push(err instanceof Error ? err.message : `Failed to import ${file.name}.`);
        }
      }
      if (failures.length > 0) setError(failures.join(' '));
    } finally {
      setImporting(false);
    }
  }, []);

  const handleInsert = useCallback((asset: Asset) => {
    const editor = useEditor.getState();
    const activeProject = editor.project;
    if (!activeProject) return;
    setError('');
    try {
      const commands = buildInsertAssetCommand(activeProject, asset, playhead.frame);
      const addedClip = commands.find((cmd) => cmd.op === 'clip.add');
      void editor
        .dispatch(commands, 'Add clip')
        .then((result) => {
          if (!result.ok) {
            setError(result.error ?? 'Could not add the clip.');
            return;
          }
          if (addedClip && useEditor.getState().project?.id === activeProject.id) {
            editor.select([addedClip.clip.id]);
          }
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Could not add the clip.');
        });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the clip.');
    }
  }, []);

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current++;
    setDragActive(true);
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files);
    void handleFiles(files);
  }

  const hasFilters = kindFilter !== 'all' || query.trim().length > 0;

  return (
    <section
      className="asset-bin"
      aria-label="Media asset bin"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dragActive && (
        <div className="asset-bin-overlay" role="status" aria-live="polite">
          Drop PNG, JPG, WebP, MP4, MP3, WAV, M4A
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp,video/mp4,video/*,audio/mpeg,audio/wav,audio/mp4,audio/*"
        onChange={(event) => {
          const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          void handleFiles(files);
        }}
      />

      <div className={`asset-bin-dropzone${dragActive ? ' asset-bin-dropzone--active' : ''}`}>
        <button
          type="button"
          className="asset-bin-upload-btn"
          disabled={!project || importing}
          onClick={() => fileInputRef.current?.click()}
        >
          {importing ? 'Importing…' : 'Import media'}
        </button>
        <p className="asset-bin-dropzone-text">Drop PNG, JPG, WebP, MP4, MP3, WAV, M4A</p>
      </div>

      <input
        type="search"
        className="asset-bin-search"
        aria-label="Search assets"
        placeholder="Search assets"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <fieldset className="asset-bin-filters" aria-label="Filter assets by kind">
        {FILTER_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className="asset-bin-pill"
            aria-pressed={kindFilter === option.value}
            onClick={() => setKindFilter(option.value)}
          >
            <span>{option.label}</span>
            <span className="asset-bin-pill-count">{counts[option.value]}</span>
          </button>
        ))}
      </fieldset>

      {error && (
        <p className="asset-bin-error" role="alert">
          {error}
        </p>
      )}

      {visible.length > 0 ? (
        <div className="asset-bin-list">
          {visible.map((summary) => (
            <AssetCard
              key={summary.asset.id}
              summary={summary}
              url={urls[summary.asset.id]}
              disabled={!project || importing}
              onInsert={handleInsert}
            />
          ))}
        </div>
      ) : summaries.length === 0 ? (
        <div className="asset-bin-empty" role="status">
          <p>No media assets yet. Drop files here or click Import media.</p>
        </div>
      ) : (
        <div className="asset-bin-empty" role="status">
          <p>No matching assets.</p>
          {hasFilters && (
            <button
              type="button"
              className="asset-bin-clear-btn"
              onClick={() => {
                setKindFilter('all');
                setQuery('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </section>
  );
}
