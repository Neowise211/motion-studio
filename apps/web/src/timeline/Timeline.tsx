import {
  type Channel,
  ChannelSchema,
  type Clip,
  type Command,
  clipEnd,
  KeyChannelSchema,
  MAX_FRAMES,
  newId,
  type Project,
  projectDuration,
  TRACK_ACCEPTS,
  type Track,
  type Transition,
  TransitionSchema,
} from '@motion-studio/core';
import { type PointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { concat, preview, remove, send, split } from './actions';
import { addKey, nextMarkerLabel, transitionBatch } from './animation';
import { addBeatMarkers } from './beats';
import { ClipView } from './ClipView';
import { type Clipboard, copyBatch, snapshot } from './clipboard';
import { Cuts, Help, KeyLanes, Markers } from './Details';
import { clamp, dropCommand, indexTracks, type Mode, trim, validDrop, visible } from './geometry';
import { Ruler, useClock } from './Ruler';
import { computeSnapTargets, type SnapKind, type SnapResult, type SnapTarget, snapFrame } from './snap';
import { TransitionPanel } from './TransitionOptions';
import './timeline.css';

const zoomRange = (n: number) => clamp(n, 0.25, 24);
const snapStorageKey = 'motion.timeline.snap';

function readSnapEnabled(): boolean {
  try {
    return localStorage.getItem(snapStorageKey) !== 'false';
  } catch {
    return true;
  }
}
const switches = [
  ['locked', 'Lock', 'M6 10V7a4 4 0 0 1 8 0v3 M4 10h12v8H4z'],
  ['muted', 'Mute', 'M2 8h4l5-4v12l-5-4H2z M14 7l5 6m0-6-5 6'],
  ['hidden', 'Hide', 'M1 10Q10-3 19 10Q10 23 1 10Z M13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
] as const;
/** Rows include their keyframe lanes, front-most first. Clamp outside the list and ignore gaps. */
export function trackIndexAt(rows: { id: string; top: number; bottom: number }[], ids: string[], y: number) {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return -1;
  if (y < first.top) return ids.indexOf(first.id);
  if (y >= last.bottom) return ids.indexOf(last.id);
  const hit = rows.find((r) => y >= r.top && y < r.bottom);
  return hit ? ids.indexOf(hit.id) : -1;
}
function Header({ track, index, count }: { track: Track; index: number; count: number }) {
  const drag = useRef<number | null>(null);
  const move = (to: number) => {
    if (to >= 0 && to < count && to !== index)
      send([{ op: 'track.move', id: track.id, index: to }], 'Move track');
  };
  const drop = (y: number) => {
    const ids = useEditor.getState().project?.tracks.map((t) => t.id) ?? [];
    const rows = [...document.querySelectorAll<HTMLElement>('[data-track-group]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.trackGroup ?? '', top: r.top, bottom: r.bottom };
    });
    move(trackIndexAt(rows, ids, y));
  };
  return (
    <div
      className="tl-header"
      role="toolbar"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the header is the keyboard target for Alt+Up/Down reordering
      tabIndex={0}
      data-dragging={drag.current !== null || undefined}
      aria-label={`Track ${track.name}. Alt+Up or Alt+Down to reorder.`}
      onKeyDown={(e) => {
        if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        move(index + (e.key === 'ArrowUp' ? 1 : -1));
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        drag.current = e.pointerId;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (drag.current !== e.pointerId) return;
        drag.current = null;
        drop(e.clientY);
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <strong title={track.name}>{track.name}</strong>
      {switches.map(([field, label, path]) => (
        <button
          type="button"
          key={field}
          title={`${label} ${track.name}`}
          aria-label={`${label} ${track.name}`}
          aria-pressed={track[field]}
          onClick={() =>
            send([{ op: 'track.update', id: track.id, [field]: !track[field] }], `${label} track`)
          }
        >
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <path d={path} />
          </svg>
        </button>
      ))}
    </div>
  );
}

function addMarker() {
  send(
    [
      {
        op: 'marker.set',
        id: newId('mrk'),
        at: playhead.frame,
        label: nextMarkerLabel(
          Object.values(useEditor.getState().project?.markers ?? {}).map((m) => m.label),
        ),
      },
    ],
    'Add marker',
  );
}

type Drag = {
  pointer: number;
  clip: Clip;
  mode: Mode;
  x: number;
  y: number;
  targets: SnapTarget[];
  base: Project;
  zoom: number;
  shift: boolean;
  copy: boolean;
};

export function Timeline() {
  const project = useEditor((s) => s.project);
  return project ? (
    <Board key={project.id} project={project} />
  ) : (
    <div className="tl-empty">Open a project to edit its timeline</div>
  );
}
function Board({ project }: { project: Project }) {
  const [beatTarget, setBeatTarget] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [kind, setKind] = useState<Transition['kind']>('fade');
  const [editing, setEditing] = useState<string>();
  const [channel, setChannel] = useState<Channel>('opacity');
  const [snapEnabled, setSnapEnabled] = useState(readSnapEnabled);
  const editingEdge = editing ? project.transitions[editing] : undefined;
  const zoom = useEditor((s) => s.zoom);
  const selection = useEditor((s) => s.selection);
  const proposal = useEditor((s) => s.previewProposal);
  const candidate = useEditor((s) => s.previewProject);
  const ghosts = useMemo(() => preview(project, proposal, candidate), [project, proposal, candidate]);
  const ghostTracks = candidate && ghosts.length ? candidate.tracks : project.tracks;
  const rows = useMemo(() => indexTracks(project), [project]);
  const tracks = useMemo(() => ghostTracks.slice().reverse(), [ghostTracks]);
  const { line, clock } = useClock(zoom);
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const corner = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [floating, setFloating] = useState<{
    clip: Clip;
    valid: boolean;
    snapFrame: number | null;
    snapKind?: SnapKind;
  } | null>(null);
  const [view, setView] = useState({ left: 0, width: 800 });
  const selected = selection.flatMap((id) => project.clips[id] ?? []).sort((a, b) => a.start - b.start);
  const from = (view.left - 160) / zoom,
    to = (view.left + view.width + 160) / zoom;
  const duration = useMemo(
    () =>
      Math.max(
        projectDuration(project),
        ...ghosts.map(clipEnd),
        ...Object.values(project.markers).map((m) => m.at),
      ),
    [project, ghosts],
  );
  useLayoutEffect(() => {
    const el = scroll.current,
      header = corner.current;
    if (!el || !header) return;
    const measure = () =>
      setView({ left: el.scrollLeft, width: Math.max(1, el.clientWidth - header.offsetWidth) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure);
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (!drag.current)
        useEditor.getState().setZoom(zoomRange(useEditor.getState().zoom * Math.exp(-e.deltaY * 0.005)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  const cancel = useCallback(() => {
    drag.current = null;
    setFloating(null);
  }, []);
  const applyCopy = useCallback(
    async (commands: Command[], label: string) => {
      if (!commands.length) return;
      const { ok } = await useEditor.getState().dispatch(commands, label);
      const editor = useEditor.getState();
      if (ok && editor.project?.id === project.id)
        editor.select(commands.flatMap((c) => (c.op === 'clip.add' ? [c.clip.id] : [])));
    },
    [project.id],
  );
  const shortcut = useCallback(
    (key: string) => {
      if (key === 'v' && clipboard) {
        void applyCopy(copyBatch(project, clipboard, playhead.frame), 'Paste clips');
      } else if ((key === 'c' || key === 'd') && selection.length) {
        const source = snapshot(
          project,
          selection.flatMap((id) => project.clips[id] ?? []),
        );
        if (key === 'c') setClipboard(source);
        else void applyCopy(copyBatch(project, source), 'Duplicate clips');
      } else return false;
      menu.current?.hidePopover();
      return true;
    },
    [applyCopy, clipboard, project, selection],
  );
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        cancel();
        return;
      }
      if (
        e.defaultPrevented ||
        e.altKey ||
        drag.current ||
        e.isComposing ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))
      )
        return;
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      if (e.ctrlKey || e.metaKey) {
        if (!e.shiftKey && shortcut(e.key.toLowerCase())) e.preventDefault();
        return;
      }
      if (e.key === ' ') {
        if (e.target instanceof HTMLElement && e.target.closest('button')) return;
        playhead.toggle();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowLeft' ? -1 : 1);
        playhead.seek(clamp(playhead.frame + step, 0, MAX_FRAMES));
      } else if (e.key === '?') document.getElementById('tl-help')?.togglePopover();
      else if (e.key.toLowerCase() === 'm') addMarker();
      else if (e.key.toLowerCase() === 'k') {
        const { project, selection } = useEditor.getState();
        const clip = project && selection.length === 1 && project.clips[selection[0] ?? ''];
        if (clip && !project.tracks.find((t) => t.id === clip.trackId)?.locked)
          send(addKey(clip, channel, playhead.frame), 'Set key');
      } else if (e.key.toLowerCase() === 't') {
        const clip = selection.length === 1 ? project.clips[selection[0] ?? ''] : undefined;
        if (clip && !project.tracks.find((t) => t.id === clip.trackId)?.locked) {
          const row = rows.get(clip.trackId) ?? [];
          const edge = Object.values(project.transitions).find((t) => t.left === clip.id);
          send(
            transitionBatch(row, row.indexOf(clip) + 1, edge, kind),
            edge ? 'Remove transition' : 'Add transition',
          );
        }
      } else if (e.key.toLowerCase() === 's') split();
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        const target = e.target;
        if (target instanceof HTMLElement && target.dataset.marker) {
          send([{ op: 'marker.remove', id: target.dataset.marker }], 'Remove marker');
        } else if (target instanceof HTMLElement && target.dataset.owner) {
          const { owner, channel, at } = target.dataset;
          if (project.tracks.find((t) => t.id === project.clips[owner]?.trackId)?.locked) return;
          send(
            [{ op: 'key.remove', id: owner, channel: KeyChannelSchema.parse(channel), at: Number(at) }],
            'Remove key',
          );
        } else remove();
      } else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', cancel);
    };
  }, [cancel, channel, kind, project, rows, selection, shortcut]);
  const toggleSnap = useCallback(() => {
    setSnapEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(snapStorageKey, String(next));
      } catch {
        // Keep in-memory preference when storage is unavailable.
      }
      return next;
    });
  }, []);
  const fitTimeline = useCallback(() => {
    const span = Math.max(duration, 1);
    const nextZoom = zoomRange((view.width - 24) / span);
    useEditor.getState().setZoom(nextZoom);
    if (scroll.current) scroll.current.scrollLeft = 0;
  }, [duration, view.width]);
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current || !(e.target instanceof HTMLElement)) return;
    const id = e.target.closest<HTMLElement>('[data-clip]')?.dataset.clip;
    const clip = id && project.clips[id];
    if (!clip) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      clip,
      pointer: e.pointerId,
      copy: e.altKey,
      mode: e.altKey ? 'move' : (e.target.dataset.edge as Mode) || 'move',
      x: e.clientX + e.currentTarget.scrollLeft,
      y: e.clientY,
      targets: computeSnapTargets({
        project,
        excludeClipId: e.altKey ? undefined : id,
        playheadFrame: playhead.frame,
      }),
      base: project,
      zoom,
      shift: e.shiftKey,
    };
  }
  function update(e: PointerEvent<HTMLDivElement>, finish: boolean) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (finish) cancel();
    if (d.base !== useEditor.getState().project || zoom !== d.zoom) {
      cancel();
      return;
    }
    const dx = e.clientX + e.currentTarget.scrollLeft - d.x;
    const c = d.clip;
    if (Math.hypot(dx, e.clientY - d.y) < 3) {
      setFloating(null);
      if (finish && d.copy) {
        if (!project.tracks.find((t) => t.id === c.trackId)?.locked)
          send(addKey(c, channel, playhead.frame), 'Set key');
        return;
      }
      if (finish)
        useEditor
          .getState()
          .select(
            d.shift
              ? selection.includes(c.id)
                ? selection.filter((id) => id !== c.id)
                : [...selection, c.id]
              : [c.id],
          );
      return;
    }
    const row = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-track]')).find((el) => {
      const box = el.getBoundingClientRect();
      return e.clientY >= box.top && e.clientY < box.bottom;
    });
    const trackId = row?.dataset.track;
    const raw = dx / zoom;
    const bypass = !snapEnabled || (!d.copy && e.altKey);
    const thresholdFrames = 6 / zoom;
    const candidatePoints =
      d.mode === 'move' ? [c.start, clipEnd(c)] : [d.mode === 'left' ? c.start : clipEnd(c)];
    let bestSnap: SnapResult = { frame: 0, snappedTo: null };
    let bestDelta = 0;
    let bestDistance = Infinity;
    for (const point of candidatePoints) {
      const result = snapFrame(point + raw, d.targets, thresholdFrames, { bypass });
      if (result.snappedTo !== null) {
        const dist = Math.abs(result.snappedTo - (point + raw));
        if (dist < bestDistance) {
          bestDistance = dist;
          bestDelta = result.snappedTo - point;
          bestSnap = result;
        }
      }
    }
    const delta = Math.round(bestSnap.snappedTo !== null ? bestDelta : raw);
    const next =
      d.mode === 'move'
        ? { ...c, trackId: trackId ?? c.trackId, start: clamp(c.start + delta, 0, MAX_FRAMES - c.length) }
        : trim(
            c,
            d.mode,
            delta,
            (c.kind === 'motion'
              ? c.designDurationInFrames
              : c.kind === 'video' || c.kind === 'audio'
                ? project.assets[c.assetId]?.length
                : null) ?? MAX_FRAMES,
          );
    const activeSnap =
      bestSnap.snappedTo !== null &&
      (next.start === bestSnap.snappedTo || clipEnd(next) === bestSnap.snappedTo)
        ? bestSnap
        : null;
    const destination = project.tracks.find((t) => t.id === trackId);
    const valid = d.copy
      ? !!destination && !destination.locked && TRACK_ACCEPTS[destination.kind].includes(c.kind)
      : !!trackId && !tracks.find((t) => t.id === c.trackId)?.locked && validDrop(project, next, d.mode);
    if (!finish) {
      setFloating({
        clip: next,
        valid,
        snapFrame: activeSnap?.snappedTo ?? null,
        snapKind: activeSnap?.kind,
      });
      return;
    }
    if (!valid || (next.start === c.start && next.length === c.length && next.trackId === c.trackId)) return;
    if (d.copy) {
      const source = snapshot(project, [{ ...c, trackId: next.trackId }]);
      void applyCopy(copyBatch(project, source, next.start), 'Duplicate clip');
      return;
    }
    send([dropCommand(next, d.mode)], d.mode === 'move' ? 'Move clip' : 'Trim clip');
  }
  return (
    <div className="tl">
      <div ref={menu} popover="auto" className="tl-menu">
        {Object.entries({ d: 'Duplicate', c: 'Copy', v: 'Paste at playhead' }).map(([key, label]) => (
          <button
            type="button"
            key={key}
            disabled={key === 'v' ? !clipboard : !selected.length}
            onClick={() => shortcut(key)}
          >
            {label}
            <kbd>⌘/Ctrl {key.toUpperCase()}</kbd>
          </button>
        ))}
        {beatTarget && (
          <button
            type="button"
            disabled={analyzing}
            onClick={() => {
              menu.current?.hidePopover();
              setAnalyzing(true);
              void addBeatMarkers(beatTarget).finally(() => setAnalyzing(false));
            }}
          >
            Add beat markers
          </button>
        )}
      </div>
      <div className="tl-tools">
        <output ref={clock} aria-live="off" />
        {analyzing && <output>Analyzing beats…</output>}
        <button type="button" disabled={!selected.length} onClick={split} title="Split at playhead (S)">
          Split
        </button>
        <button
          type="button"
          disabled={selected.length < 2 || selected.some((c) => c.trackId !== selected[0]?.trackId)}
          onClick={() => concat(selected)}
        >
          Concat selected
        </button>
        <button type="button" disabled={!selected.length} onClick={remove}>
          Delete
        </button>
        <div className="tl-animation-tools">
          <select
            aria-label="Keyframe channel"
            title="Alt-click a clip to add a key at the playhead"
            value={channel}
            onChange={(e) => setChannel(ChannelSchema.parse(e.target.value))}
          >
            {ChannelSchema.options.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <button type="button" title="Add marker (M)" onClick={addMarker}>
            ⚑ Marker
          </button>
          <select
            aria-label="Transition type"
            value={kind}
            onChange={(e) => setKind(TransitionSchema.shape.kind.parse(e.target.value))}
          >
            {TransitionSchema.shape.kind.options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="tl-snap-toggle"
          aria-pressed={snapEnabled}
          aria-label="Magnetic snapping"
          title="Magnetic snapping (hold Alt while dragging to bypass)"
          onClick={toggleSnap}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13">
            <path
              d="M4 2v5a4 4 0 0 0 8 0V2M4 5h2.5M9.5 5H12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          Snap
        </button>
        <Help />
        <div className="tl-zoom-group">
          <button type="button" className="tl-fit-btn" onClick={fitTimeline} title="Zoom to fit timeline">
            Fit
          </button>
          <label>
            −
            <input
              type="range"
              aria-label="Timeline zoom"
              min=".25"
              max="24"
              step=".25"
              value={zoom}
              onChange={(e) => useEditor.getState().setZoom(Number(e.target.value))}
            />
            +
          </label>
        </div>
      </div>
      {editingEdge && (
        <TransitionPanel
          key={editingEdge.id}
          edge={editingEdge}
          locked={[editingEdge.left, editingEdge.right].some(
            (id) => project.tracks.find((tr) => tr.id === project.clips[id]?.trackId)?.locked,
          )}
          onClose={() => setEditing(undefined)}
        />
      )}
      <div
        role="application"
        aria-label="Timeline tracks"
        className="tl-scroll"
        ref={scroll}
        onContextMenu={(e) => {
          if (!(e.target instanceof HTMLElement) || !e.target.closest('.tl-lane')) return;
          e.preventDefault();
          const id = e.target.closest<HTMLElement>('[data-clip]')?.dataset.clip;
          if (id && !selection.includes(id)) useEditor.getState().select([id]);
          setBeatTarget(id && project.clips[id]?.kind === 'audio' ? id : '');
          const el = menu.current;
          if (!el) return;
          el.showPopover();
          el.style.left = `${Math.max(0, Math.min(e.clientX, window.innerWidth - el.offsetWidth - 6))}px`;
          el.style.top = `${Math.max(0, Math.min(e.clientY, window.innerHeight - el.offsetHeight - 6))}px`;
        }}
        onPointerDown={begin}
        onPointerMove={(e) => update(e, false)}
        onPointerUp={(e) => update(e, true)}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <div
          className="tl-sheet"
          style={{
            width:
              'calc(var(--head) + ' +
              Math.ceil(Math.min(MAX_FRAMES * zoom, Math.max(duration * zoom + view.width, view.width * 2))) +
              'px)',
          }}
        >
          <div className="tl-top">
            <div ref={corner} className="tl-header">
              30 FPS
            </div>
            <Ruler {...view} zoom={zoom} />
          </div>
          <Markers project={project} zoom={zoom} />
          {tracks.map((track, displayIndex) => {
            const row = rows.get(track.id) ?? [];
            const f = floating?.clip;
            return (
              <div key={track.id} data-track-group={track.id}>
                <div className="tl-row" data-track={track.id} data-dim={track.hidden || track.muted}>
                  <Header track={track} index={tracks.length - 1 - displayIndex} count={tracks.length} />
                  <div className="tl-lane" style={{ backgroundSize: `${30 * zoom}px 100%` }}>
                    {visible(row, from, to).map((c) => (
                      <ClipView key={c.id} id={c.id} zoom={zoom} />
                    ))}
                    <Cuts
                      kind={kind}
                      row={row}
                      project={project}
                      zoom={zoom}
                      from={from}
                      to={to}
                      locked={track.locked}
                      selected={editing}
                      onSelect={(id) => setEditing((now) => (now === id ? undefined : id))}
                    />
                    {ghosts
                      .filter((c) => c.trackId === track.id && clipEnd(c) > from && c.start < to)
                      .map((c) => (
                        <ClipView key={`ghost${c.id}`} id={c.id} ghost={c} zoom={zoom} />
                      ))}
                    {f?.trackId === track.id && (
                      <div
                        className="tl-draft"
                        data-valid={floating?.valid}
                        style={{ transform: `translateX(${f.start * zoom}px)`, width: f.length * zoom }}
                      >
                        {f.start} · {f.length}f
                      </div>
                    )}
                  </div>
                </div>
                {selected.length === 1 && selected[0]?.trackId === track.id && (
                  <KeyLanes
                    key={selected[0].id}
                    clip={selected[0]}
                    zoom={zoom}
                    channel={channel}
                    locked={track.locked}
                  />
                )}
              </div>
            );
          })}
          <div className="tl-line" ref={line} />
          {floating?.snapFrame !== null && floating?.snapFrame !== undefined && (
            <div
              className="tl-snap-line"
              data-kind={floating.snapKind}
              aria-hidden="true"
              style={{ transform: `translateX(${floating.snapFrame * zoom}px)` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
