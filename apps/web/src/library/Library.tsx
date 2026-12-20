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

async function add(
  clip: Omit<MotionClip, 'trackId'> | Omit<MediaClip, 'trackId'>,
  projectId: string,
): Promise<boolean> {
  const editor = useEditor.getState();
  if (editor.project?.id !== projectId) return false;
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
  return result.ok;
}

async function insert({ ref, manifest }: Entry): Promise<boolean> {
  const project = useEditor.getState().project;
  if (!project) return false;
  const length = manifest.defaultDurationInFrames;
  return add(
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
const entryKey = (entry: Entry) => `${entry.ref.type}:${entry.manifest.id}`;
const entriesByKey = new Map(sections.flatMap(([, entries]) => entries.map((e) => [entryKey(e), e])));
const totalTemplateCount = entriesByKey.size;
const storageKey = 'motion.library.collapsed';
const recentStorageKey = 'motion.library.recent';
const maxRecent = 6;

function readStringList(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(saved)) return saved.filter((value) => typeof value === 'string');
  } catch {
    // Storage may be disabled or contain invalid JSON.
  }
  return [];
}

function writeStringList(key: string, values: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {
    // Keep the in-memory preference when storage is unavailable.
  }
}

type Target = { entry: Entry; anchor: HTMLButtonElement };

function TemplateBrowser({
  enabled,
  onAdd,
  dragging,
  recentKeys,
}: {
  enabled: boolean;
  onAdd: (entry: Entry) => void;
  dragging: React.RefObject<(() => void) | null>;
  recentKeys: string[];
}) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [collapsed, setCollapsed] = useState(() => readStringList(storageKey));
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
  const filtered = Boolean(query) || activeCategory !== 'All';
  const hidden = filtered ? hiddenMatches : collapsed;
  const recentEntries = recentKeys.flatMap((key) => entriesByKey.get(key) ?? []);

  function toggle(category: string) {
    setHover(undefined);
    setFocus(undefined);
    const next = hidden.includes(category)
      ? hidden.filter((name) => name !== category)
      : [...hidden, category];
    if (filtered) return setHiddenMatches(next);
    setCollapsed(next);
    writeStringList(storageKey, next);
  }

  function entryProps(entry: Entry, className: string) {
    const { manifest } = entry;
    return {
      type: 'button' as const,
      disabled: !enabled,
      draggable: enabled,
      className,
      'aria-description': manifest.description,
      onMouseEnter: (event: React.MouseEvent<HTMLButtonElement>) =>
        setHover({ entry, anchor: event.currentTarget }),
      onMouseLeave: () => setHover(undefined),
      onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
        setHover(undefined);
        setFocus({ entry, anchor: event.currentTarget });
      },
      onBlur: () => setFocus(undefined),
      title: manifest.description,
      onClick: () => onAdd(entry),
      onDragStart: (e: React.DragEvent<HTMLButtonElement>) => {
        setHover(undefined);
        setFocus(undefined);
        dragging.current = () => onAdd(entry);
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData(dragType, manifest.id);
      },
      onDragEnd: () => {
        dragging.current = null;
      },
    };
  }

  function button(entry: Entry) {
    const { manifest } = entry;
    return (
      <button key={entryKey(entry)} {...entryProps(entry, 'template-entry')}>
        <b aria-hidden="true">{icons[manifest.id] ?? manifest.name.slice(0, 2)}</b>
        {manifest.name}
        <small>{manifest.defaultDurationInFrames / 30}s</small>
      </button>
    );
  }

  const results = sections.map(([category, entries]) => {
    if (activeCategory !== 'All' && activeCategory !== category) return null;
    const matches = entries.filter(({ manifest }) =>
      [manifest.name, manifest.description, ...('tags' in manifest ? (manifest.tags ?? []) : [])].some(
        (value) => value.toLowerCase().includes(query),
      ),
    );
    if (!matches.length) return null;
    const open = activeCategory !== 'All' || !hidden.includes(category);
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
      <div className="template-chips" role="tablist" aria-label="Filter templates by category">
        <button
          type="button"
          role="tab"
          className="template-chip"
          aria-selected={activeCategory === 'All'}
          onClick={() => {
            setActiveCategory('All');
            setHiddenMatches([]);
            setHover(undefined);
            setFocus(undefined);
          }}
        >
          <span>All</span>
          <span className="template-chip-count">{totalTemplateCount}</span>
        </button>
        {sections.map(([category, entries]) => (
          <button
            type="button"
            role="tab"
            key={category}
            className="template-chip"
            aria-selected={activeCategory === category}
            onClick={() => {
              setActiveCategory(category);
              setHiddenMatches([]);
              setHover(undefined);
              setFocus(undefined);
            }}
          >
            <span>{category}</span>
            <span className="template-chip-count">{entries.length}</span>
          </button>
        ))}
      </div>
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
      {!filtered && recentEntries.length > 0 && (
        <section className="template-recent" aria-label="Recently used templates">
          <span className="template-recent-label">Recently used</span>
          <div className="template-recent-strip">
            {recentEntries.map((entry) => (
              <button key={`recent:${entryKey(entry)}`} {...entryProps(entry, 'template-recent-entry')}>
                <b aria-hidden="true">{icons[entry.manifest.id] ?? entry.manifest.name.slice(0, 2)}</b>
                <span>{entry.manifest.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {results}
      {!results.some(Boolean) && (
        <div className="template-empty">
          <p role="status">No matching templates.</p>
          {filtered && (
            <button
              type="button"
              className="template-clear-btn"
              onClick={() => {
                setSearch('');
                setActiveCategory('All');
                setHiddenMatches([]);
              }}
            >
              Clear search
            </button>
          )}
        </div>
      )}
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
  const [recentKeys, setRecentKeys] = useState<string[]>(() =>
    readStringList(recentStorageKey).slice(0, maxRecent),
  );
  const dragging = useRef<(() => void) | null>(null);
  const run = useCallback((action: () => Promise<unknown>) => {
    setError('');
    void action().catch((err) => setError(err instanceof Error ? err.message : 'Could not add the clip.'));
  }, []);
  const addTemplate = useCallback(
    (entry: Entry) =>
      run(async () => {
        const added = await insert(entry);
        if (!added) return;
        const key = entryKey(entry);
        setRecentKeys((prev) => {
          const next = [key, ...prev.filter((k) => k !== key)].slice(0, maxRecent);
          writeStringList(recentStorageKey, next);
          return next;
        });
      }),
    [run],
  );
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
      <GenerateImage />
      <GenerateAudio />
      <TemplateBrowser enabled={!!project} onAdd={addTemplate} dragging={dragging} recentKeys={recentKeys} />
      <p>Click or drag to add at the first free slot from the playhead.</p>
    </div>
  );
}
