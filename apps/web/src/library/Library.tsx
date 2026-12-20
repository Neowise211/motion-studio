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
import { AssetBin } from './AssetBin';
import { GenerateAudio } from './GenerateAudio';
import { GenerateImage } from './GenerateImage';
import { importAsset } from './importAsset';
import { TemplatePreview } from './TemplatePreview';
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

const sections: [string, Entry[]][] = [['Built-ins', builtinEntries], ...templateSections];
const storageKey = 'motion.library.collapsed';

function readCollapsed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(saved)) return saved.filter((value) => typeof value === 'string');
  } catch {
    // Storage may be disabled or contain invalid JSON.
  }
  return [];
}

type Target = { entry: Entry; anchor: HTMLButtonElement };

function TemplateBrowser({
  enabled,
  onAdd,
  dragging,
}: {
  enabled: boolean;
  onAdd: (entry: Entry) => void;
  dragging: React.RefObject<(() => void) | null>;
}) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [hiddenMatches, setHiddenMatches] = useState<string[]>([]);
  const [hover, setHover] = useState<Target>();
  const [focus, setFocus] = useState<Target>();
  const preview = hover ?? focus;
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setHover(undefined);
        setFocus(undefined);
      }
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, []);

  const query = search.trim().toLowerCase();
  const hidden = query ? hiddenMatches : collapsed;
  function toggle(category: string) {
    setHover(undefined);
    setFocus(undefined);
    const next = hidden.includes(category)
      ? hidden.filter((name) => name !== category)
      : [...hidden, category];
    if (query) return setHiddenMatches(next);
    setCollapsed(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the in-memory preference when storage is unavailable.
    }
  }

  function button(entry: Entry) {
    const { manifest } = entry;
    return (
      <button
        type="button"
        key={`${entry.ref.type}:${manifest.id}`}
        disabled={!enabled}
        draggable={enabled}
        className="template-entry"
        aria-description={manifest.description}
        onMouseEnter={(event) => setHover({ entry, anchor: event.currentTarget })}
        onMouseLeave={() => setHover(undefined)}
        onFocus={(event) => {
          setHover(undefined);
          setFocus({ entry, anchor: event.currentTarget });
        }}
        onBlur={() => setFocus(undefined)}
        title={manifest.description}
        onClick={() => onAdd(entry)}
        onDragStart={(e) => {
          setHover(undefined);
          setFocus(undefined);
          dragging.current = () => onAdd(entry);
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

  const results = sections.map(([category, entries]) => {
    const matches = entries.filter(({ manifest }) =>
      [manifest.name, manifest.description, ...('tags' in manifest ? (manifest.tags ?? []) : [])].some(
        (value) => value.toLowerCase().includes(query),
      ),
    );
    if (!matches.length) return null;
    const open = !hidden.includes(category);
    return (
      <section key={category} aria-label={`${category} templates`}>
        <h4>
          <button type="button" aria-expanded={open} onClick={() => toggle(category)}>
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
            {category}
            <small aria-hidden="true">{matches.length}</small>
          </button>
        </h4>
        {open && matches.map(button)}
      </section>
    );
  });

  return (
    <>
      <h3>Motion templates</h3>
      <input
        type="search"
        className="template-search"
        aria-label="Search templates"
        placeholder="Search templates"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setHiddenMatches([]);
          setHover(undefined);
          setFocus(undefined);
        }}
      />
      {results}
      {!results.some(Boolean) && <p role="status">No matching templates.</p>}
      {enabled && preview && (
        <TemplatePreview
          source={preview.entry.ref}
          anchor={preview.anchor}
          manifest={preview.entry.manifest}
        />
      )}
    </>
  );
}

export function Library() {
  const project = useEditor((s) => s.project);
  const input = useRef<HTMLInputElement>(null);
  const assets = project ? Object.values(project.assets) : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'templates' | 'assets'>('templates');
  const dragging = useRef<(() => void) | null>(null);
  const run = useCallback((action: () => Promise<void>) => {
    setError('');
    void action().catch((err) => setError(err instanceof Error ? err.message : 'Could not add the clip.'));
  }, []);
  const addTemplate = useCallback((entry: Entry) => run(() => insert(entry)), [run]);
  const addAsset = useCallback((asset: Asset) => run(() => insertAsset(asset)), [run]);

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

  const tabs = (
    <div className="library-tabs" role="tablist" aria-label="Library view">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'templates'}
        onClick={() => setTab('templates')}
      >
        Templates
      </button>
      <button type="button" role="tab" aria-selected={tab === 'assets'} onClick={() => setTab('assets')}>
        Assets
      </button>
    </div>
  );
  if (tab === 'assets') {
    return (
      <div className="motion-library">
        {tabs}
        <AssetBin />
      </div>
    );
  }

  return (
    <div className="motion-library">
      {tabs}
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
      <GenerateImage />
      <GenerateAudio />
      <TemplateBrowser enabled={!!project} onAdd={addTemplate} dragging={dragging} />
      <p>Click or drag to add at the first free slot from the playhead.</p>
    </div>
  );
}
