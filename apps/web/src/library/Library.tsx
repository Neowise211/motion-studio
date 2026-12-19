import { BUILTIN_CATALOG, type BuiltinManifest, type Clip, newId } from '@motion-studio/core';
import { useEffect, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { importAsset } from './importAsset';
import './library.css';

const dragType = 'application/x-motion-template';
const icons = { title: 'Aa', lowerThird: '▰', counter: '42', quote: '“', endCard: '✳' };

async function add(clip: Clip, projectId: string) {
  const editor = useEditor.getState();
  if (editor.project?.id !== projectId) return;
  const result = await editor.dispatch([{ op: 'clip.add', clip }], 'Add clip');
  if (result.ok && useEditor.getState().project?.id === projectId) editor.select([clip.id]);
}

function insert(template: BuiltinManifest) {
  const project = useEditor.getState().project;
  const track = project?.tracks.find((t) => t.kind === 'overlay');
  if (!project || !track) return;
  const length = template.defaultDurationInFrames;
  void add(
    {
      id: newId('clip'),
      kind: 'motion',
      trackId: track.id,
      start: playhead.frame,
      in: 0,
      length,
      values: {},
      keys: {},
      component: { type: 'builtin', id: template.id },
      designDurationInFrames: length,
      props: {},
    },
    project.id,
  );
}

export function Library() {
  const project = useEditor((s) => s.project);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dragging = useRef<BuiltinManifest | null>(null);
  const overlay = project?.tracks.find((t) => t.kind === 'overlay');

  useEffect(() => {
    function handle(event: DragEvent) {
      if (
        !dragging.current ||
        !event.dataTransfer?.types.includes(dragType) ||
        !(event.target instanceof Element) ||
        !event.target.closest('.app-timeline,.app-preview')
      )
        return;
      event.preventDefault();
      if (event.type === 'drop') {
        insert(dragging.current);
        dragging.current = null;
      }
    }
    document.addEventListener('dragover', handle);
    document.addEventListener('drop', handle);
    return () => {
      document.removeEventListener('dragover', handle);
      document.removeEventListener('drop', handle);
    };
  }, []);

  async function upload(file: File) {
    if (!project) return;
    const start = playhead.frame;
    setBusy(true);
    setError('');
    try {
      const asset = await importAsset(project.id, file);
      const track = useEditor
        .getState()
        .project?.tracks.find((t) => t.kind === (asset.kind === 'audio' ? 'audio' : 'video'));
      if (!track) throw new Error('Add a compatible track to place this asset.');
      await add(
        {
          id: newId('clip'),
          kind: asset.kind,
          assetId: asset.id,
          trackId: track.id,
          start,
          length: asset.length ?? project.fps * 5,
          in: 0,
          values: {},
          keys: {},
        },
        project.id,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="motion-library">
      <input
        type="file"
        hidden
        ref={input}
        accept="video/*,audio/*,image/*"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void upload(file);
        }}
      />
      <button type="button" disabled={!project || busy} onClick={() => input.current?.click()}>
        {busy ? 'Importing…' : 'Import media'}
      </button>
      {error && <p role="alert">{error}</p>}
      <h3>Motion templates</h3>
      {Object.values(BUILTIN_CATALOG).map((template) => (
        <button
          type="button"
          key={template.id}
          disabled={!overlay || overlay.locked}
          draggable={!!overlay && !overlay.locked}
          title={template.description}
          onClick={() => insert(template)}
          onDragStart={(e) => {
            dragging.current = template;
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData(dragType, template.id);
          }}
          onDragEnd={() => {
            dragging.current = null;
          }}
        >
          <b aria-hidden="true">{icons[template.id]}</b>
          {template.name}
          <small>{template.defaultDurationInFrames / 30}s</small>
        </button>
      ))}
      <p>
        {!overlay
          ? 'Add an overlay track to use templates.'
          : overlay.locked
            ? 'Unlock the overlay track to add a template.'
            : 'Click or drag to the timeline to add at the playhead.'}
      </p>
    </div>
  );
}
