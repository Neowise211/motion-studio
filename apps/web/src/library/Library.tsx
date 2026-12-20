import {
  type Asset,
  BUILTIN_CATALOG,
  type BuiltinManifest,
  type Clip,
  type Command,
  type ComponentRef,
  checkOccupancy,
  clipEnd,
  MAX_FRAMES,
  type MediaClip,
  type MotionClip,
  newId,
  TEMPLATE_CATALOG,
  type TemplateManifest,
} from '@motion-studio/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { GenerateAudio } from './GenerateAudio';
import { importAsset } from './importAsset';
import './library.css';

const dragType = 'application/x-motion-template';
const assetIcons = { video: '▶', audio: '♪', image: '▣' };
const icons: Record<string, string> = {
  title: 'Aa',
  lowerThird: '▰',
  counter: '42',
  quote: '“',
  endCard: '✳',
};

/** A library entry: one of the five built-ins or a template of the extensible library. */
type Entry = { ref: ComponentRef; manifest: BuiltinManifest | TemplateManifest };
const builtinEntries: Entry[] = Object.values(BUILTIN_CATALOG).map((manifest) => ({
  ref: { type: 'builtin', id: manifest.id },
  manifest,
}));
const templateSections = (() => {
  const sections = new Map<string, Entry[]>();
  for (const manifest of Object.values(TEMPLATE_CATALOG)) {
    const entries = sections.get(manifest.category) ?? [];
    entries.push({ ref: { type: 'template', id: manifest.id }, manifest });
    sections.set(manifest.category, entries);
  }
  return [...sections].sort(([a], [b]) => a.localeCompare(b));
})();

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

async function insert({ ref, manifest }: Entry) {
  const project = useEditor.getState().project;
  if (!project) return;
  const length = manifest.defaultDurationInFrames;
  await add(
    {
      id: newId('clip'),
      kind: 'motion',
      start: playhead.frame,
      in: 0,
      length,
      values: {},
      keys: {},
      component: ref,
      designDurationInFrames: length,
      props: {},
    },
    project.id,
  );
}

async function insertAsset(asset: Asset) {
  const project = useEditor.getState().project;
  if (!project) return;
  await add(
    {
      id: newId('clip'),
      kind: asset.kind,
      assetId: asset.id,
      start: playhead.frame,
      length: asset.length ?? project.fps * 5,
      in: 0,
      values: {},
      keys: {},
    },
    project.id,
  );
}

export function Library() {
  const project = useEditor((s) => s.project);
  const input = useRef<HTMLInputElement>(null);
  const assets = project ? Object.values(project.assets) : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dragging = useRef<(() => void) | null>(null);
  const run = useCallback((action: () => Promise<void>) => {
    setError('');
    void action().catch((err) => setError(err instanceof Error ? err.message : 'Could not add the clip.'));
  }, []);
  const addTemplate = useCallback((entry: Entry) => run(() => insert(entry)), [run]);
  const addAsset = useCallback((asset: Asset) => run(() => insertAsset(asset)), [run]);

  function button(entry: Entry) {
    const { manifest } = entry;
    return (
      <button
        type="button"
        key={`${entry.ref.type}:${manifest.id}`}
        disabled={!project}
        draggable={!!project}
        title={manifest.description}
        onClick={() => addTemplate(entry)}
        onDragStart={(e) => {
          dragging.current = () => addTemplate(entry);
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData(dragType, manifest.id);
        }}
        onDragEnd={() => {
          dragging.current = null;
        }}
      >
        <b aria-hidden="true">{icons[manifest.id] ?? manifest.name.slice(0, 2)}</b>
        {manifest.name}
        <small>{manifest.defaultDurationInFrames / 30}s</small>
      </button>
    );
  }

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
        dragging.current();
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
      {assets.length > 0 && (
        <>
          <h3>Media</h3>
          {assets.map((asset) => (
            <button
              type="button"
              key={asset.id}
              draggable
              title={asset.name}
              onClick={() => addAsset(asset)}
              onDragStart={(e) => {
                dragging.current = () => addAsset(asset);
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData(dragType, asset.id);
              }}
              onDragEnd={() => {
                dragging.current = null;
              }}
            >
              <b aria-hidden="true">{assetIcons[asset.kind]}</b>
              <span className="motion-asset-name">{asset.name}</span>
              {asset.length !== null && (
                <small>{Math.round((asset.length / (project?.fps ?? 30)) * 10) / 10}s</small>
              )}
            </button>
          ))}
        </>
      )}
      <GenerateAudio />
      <h3>Motion templates</h3>
      {builtinEntries.map(button)}
      {templateSections.map(([category, entries]) => (
        <section key={category} aria-label={`${category} templates`}>
          <h4>{category}</h4>
          {entries.map(button)}
        </section>
      ))}
      <p>Click or drag to add at the first free slot from the playhead.</p>
    </div>
  );
}
