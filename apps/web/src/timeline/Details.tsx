import {
  type Channel,
  ChannelSchema,
  type Clip,
  clipEnd,
  MAX_FRAMES,
  type Project,
} from '@motion-studio/core';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { playhead, useEditor } from '../state/store';
import { send } from './actions';
import { transitionBatch } from './animation';
import { clamp, frames, visible } from './geometry';

export function Diamonds({ clip, zoom, channel }: { clip: Clip; zoom: number; channel: Channel }) {
  return ChannelSchema.options
    .slice()
    .sort((a, b) => Number(a === channel) - Number(b === channel))
    .flatMap(
      (name) =>
        clip.keys[name]?.map((k) => {
          const offset = k.at - clip.in;
          if (offset < 0 || offset >= clip.length) return null;
          const frame = clip.start + offset;
          return (
            <button
              key={name + k.at}
              className="tl-key"
              data-channel={name}
              data-at={k.at}
              data-owner={clip.id}
              type="button"
              title={`${name} · ${frame}f · ${k.value}`}
              style={{ left: frame * zoom }}
              onClick={() => {
                useEditor.getState().select([clip.id]);
                playhead.seek(frame);
              }}
            >
              ◆
            </button>
          );
        }) ?? [],
    );
}

export function Cuts({
  row,
  project,
  zoom,
  from,
  to,
  locked,
}: {
  row: Clip[];
  project: Project;
  zoom: number;
  from: number;
  to: number;
  locked: boolean;
}) {
  const edges = Object.values(project.transitions);
  return visible(row, from, to).map((right) => {
    const index = row.indexOf(right),
      left = row[index - 1];
    if (!left) return null;
    const edge = edges.find((t) => t.right === right.id);
    if (!edge && clipEnd(left) !== right.start) return null;
    const label = edge ? `Remove ${edge.kind} · ${edge.frames}f` : 'Add fade';
    const overLimit = row.length - index >= 100;
    return (
      <button
        key={right.id}
        className="tl-cut"
        type="button"
        title={overLimit ? 'Too many clips to move in one batch' : label}
        aria-label={label}
        disabled={locked || overLimit || (!edge && Math.min(left.length, right.length) < 3)}
        style={{ left: (right.start + (edge?.frames ?? 0) / 2) * zoom }}
        data-active={!!edge}
        onClick={() => send(transitionBatch(row, index, edge), label)}
      >
        {edge ? '◀▶' : '+'}
      </button>
    );
  });
}

export function Markers({ project, zoom }: { project: Project; zoom: number }) {
  const active = useRef<{ id: string; pointer: number; x: number; project: Project } | null>(null);
  const [draft, setDraft] = useState<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const reset = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        active.current = null;
        setDraft(null);
      }
    };
    window.addEventListener('keydown', reset);
    return () => window.removeEventListener('keydown', reset);
  }, []);
  function update(e: PointerEvent, finish: boolean) {
    const d = active.current;
    if (!d || d.pointer !== e.pointerId) return;
    const marker = project.markers[d.id];
    if (finish || project !== d.project) {
      active.current = null;
      setDraft(null);
    }
    if (!marker || project !== d.project) return;
    const at = clamp(marker.at + frames(e.clientX - d.x, zoom), 0, MAX_FRAMES);
    if (!finish) setDraft({ id: d.id, at });
    else if (at !== marker.at) send([{ op: 'marker.set', ...marker, at }], 'Move marker');
    else playhead.seek(at);
  }
  return (
    <div className="tl-row tl-markers">
      <div className="tl-header">Markers</div>
      <div className="tl-lane">
        {Object.values(project.markers).map((m) => (
          <button
            key={m.id}
            type="button"
            className="tl-marker"
            title={m.label}
            style={{ left: (draft?.id === m.id ? draft.at : m.at) * zoom }}
            onPointerDown={(e) => {
              if (e.button !== 0 || active.current) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              active.current = { id: m.id, pointer: e.pointerId, x: e.clientX, project };
            }}
            onPointerMove={(e) => update(e, false)}
            onPointerUp={(e) => update(e, true)}
            onLostPointerCapture={() => {
              active.current = null;
              setDraft(null);
            }}
            onClick={(e) => {
              if (!e.detail) playhead.seek(m.at);
            }}
          >
            ⚑ {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Help() {
  return (
    <>
      <button type="button" popoverTarget="tl-help" aria-label="Keyboard shortcuts">
        ?
      </button>
      <div id="tl-help" popover="auto">
        <strong>Timeline shortcuts</strong>
        {Object.entries({
          Space: 'Play / pause',
          '←  →': 'Step one frame',
          'Shift + ←  →': 'Step ten frames',
          S: 'Split selection',
          M: 'Add marker',
          'Alt + click clip': 'Key channel at playhead',
          Delete: 'Remove focused key or selected clips',
          '⌘ / Ctrl + Z': 'Undo',
          'Shift + ⌘ / Ctrl + Z': 'Redo',
          Esc: 'Cancel drag',
          '?': 'Show shortcuts',
        }).map(([key, label]) => (
          <div key={key}>
            <kbd>{key}</kbd>
            {label}
          </div>
        ))}
      </div>
    </>
  );
}
