import {
  BUILTIN_CATALOG,
  type BuiltinManifest,
  type Clip,
  type Command,
  checkOccupancy,
  clipEnd,
  MAX_FRAMES,
  type MediaClip,
  type MotionClip,
  newId,
} from '@motion-studio/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { importAsset } from './importAsset';
import './library.css';

const dragType = 'application/x-motion-template';
const icons = { title: 'Aa', lowerThird: '▰', counter: '42', quote: '“', endCard: '✳' };

async function add(clip: Omit<MotionClip, 'trackId'> | Omit<MediaClip, 'trackId'>, projectId: string) {
  const editor = useEditor.getState();
  if (editor.project?.id !== projectId) return;
  const project = editor.project;
  const kind = clip.kind === 'motion' ? 'overlay' : clip.kind === 'audio' ? 'audio' : 'video';
  if (clipEnd(clip) > MAX_FRAMES) throw new Error('Move the playhead earlier to fit this clip.');
  const commands: Command[] = [];
  let slot: Clip | undefined;
  // Scan half-open spans once per eligible track. Prefer track order for equal starts.
  for (const track of project.tracks) {
    if (track.kind !== kind || track.locked) continue;
    const occupied = Object.values(project.clips)
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start);
    let start = clip.start;
    for (const other of occupied) {
      if (start + clip.length <= other.start) break;
      start = Math.max(start, clipEnd(other));
    }
    if (start + clip.length > MAX_FRAMES || (slot && slot.start <= start)) continue;
    slot = { ...clip, trackId: track.id, start };
    if (start === clip.start) break;
  }
  if (!slot) {
    const id = newId('trk');
    commands.push({
      op: 'track.add',
      id,
      kind,
      name: kind === 'overlay' ? 'Overlay' : kind === 'audio' ? 'Audio' : 'Video',
    });
    slot = { ...clip, trackId: id };
  }
  const conflict = checkOccupancy({
    clips: { ...project.clips, [slot.id]: slot },
    transitions: project.transitions,
  });
  if (conflict) throw new Error(conflict.message);
  commands.push({ op: 'clip.add', clip: slot });
  const result = await editor.dispatch(commands, 'Add clip');
  if (result.ok && useEditor.getState().project?.id === projectId) editor.select([clip.id]);
}

async function insert(template: BuiltinManifest) {
  const project = useEditor.getState().project;
  if (!project) return;
  const length = template.defaultDurationInFrames;
  await add(
    {
      id: newId('clip'),
      kind: 'motion',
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
  const addTemplate = useCallback((template: BuiltinManifest) => {
    setError('');
    void insert(template).catch((err) => setError(err.message));
  }, []);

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
        addTemplate(dragging.current);
        dragging.current = null;
      }
    }
    document.addEventListener('dragover', handle);
    document.addEventListener('drop', handle);
    return () => {
      document.removeEventListener('dragover', handle);
      document.removeEventListener('drop', handle);
    };
  }, [addTemplate]);

  async function upload(file: File) {
    if (!project) return;
    const start = playhead.frame;
    setBusy(true);
    setError('');
    try {
      const asset = await importAsset(project.id, file);
      await add(
        {
          id: newId('clip'),
          kind: asset.kind,
          assetId: asset.id,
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
          disabled={!project}
          draggable={!!project}
          title={template.description}
          onClick={() => addTemplate(template)}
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
      <p>Click or drag to add at the first free slot from the playhead.</p>
    </div>
  );
}
