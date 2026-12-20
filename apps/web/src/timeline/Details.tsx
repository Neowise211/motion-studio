import {
  type Channel,
  ChannelSchema,
  type Clip,
  clipEnd,
  type KeyChannel,
  MAX_FRAMES,
  type Project,
  type Transition,
} from '@motion-studio/core';
import { Fragment, type PointerEvent, useEffect, useRef, useState } from 'react';
import { playhead } from '../state/store';
import { send } from './actions';
import { addKey, transitionBatch, transitionDelta } from './animation';
import { clamp, frames, visible } from './geometry';
import { TimelineMinimap } from './TimelineMinimap';

export function KeyLanes({
  clip,
  zoom,
  channel,
  locked,
}: {
  clip: Clip;
  zoom: number;
  channel: Channel;
  locked: boolean;
}) {
  const [focus, setFocus] = useState<{ name: KeyChannel; at: number } | null>(null);
  // Transform channels first, then every `prop:<field>` channel that has keys.
  const names: KeyChannel[] = [
    ...ChannelSchema.options,
    ...Object.keys(clip.keys).filter((k) => k.startsWith('prop:')),
  ];
  return names.map((name) => {
    const keys = clip.keys[name]?.filter((k) => k.at >= clip.in && k.at < clip.in + clip.length) ?? [];
    if (name !== channel && !keys.length) return null;
    const current = focus?.name === name ? keys.find((k) => k.at === focus.at) : undefined;
    return (
      <div key={name} className="tl-row tl-keys">
        <div className="tl-header">
          <button
            type="button"
            disabled={locked}
            title={`Add ${name} key at playhead`}
            aria-label={`Add ${name} key at playhead`}
            onClick={() => send(addKey(clip, name, playhead.frame), 'Set key')}
          >
            + ◆
          </button>
          <span>{name}</span>
          {current && (
            <input
              key={`${current.at}:${current.value}`}
              type="number"
              step="any"
              aria-label={`${name} key value`}
              disabled={locked}
              defaultValue={current.value}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = String(current.value);
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const value = e.currentTarget.valueAsNumber;
                if (!Number.isFinite(value)) e.currentTarget.value = String(current.value);
                else if (value !== current.value)
                  send(
                    [{ op: 'key.set', id: clip.id, channel: name, key: { ...current, value } }],
                    'Edit key',
                  );
              }}
            />
          )}
        </div>
        <div className="tl-lane">
          <div className="tl-curve" style={{ left: clip.start * zoom, width: clip.length * zoom }} />
          {keys.map((k) => {
            const frame = clip.start + k.at - clip.in;
            const title = `${name} · source ${k.at}f · ${k.value}`;
            return (
              <button
                key={k.at}
                className="tl-key"
                data-channel={name}
                data-at={k.at}
                data-owner={clip.id}
                type="button"
                aria-label={title}
                title={title}
                aria-pressed={current === k}
                style={{ left: frame * zoom }}
                onClick={() => {
                  setFocus({ name, at: k.at });
                  playhead.seek(frame);
                }}
              >
                ◆
              </button>
            );
          })}
        </div>
      </div>
    );
  });
}

export function Cuts({
  kind,
  row,
  project,
  zoom,
  from,
  to,
  locked,
  selected,
  onSelect,
}: {
  selected?: string;
  onSelect: (id: string) => void;
  kind: Transition['kind'];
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
    const label = edge ? `Remove ${edge.kind} · ${edge.frames}f` : `Add ${kind}`;
    const overLimit = row.length - index >= 100;
    return (
      <Fragment key={right.id}>
        {edge && (
          <button
            className="tl-cut-edit"
            type="button"
            title={`Edit ${edge.kind} options`}
            aria-label={`Edit ${edge.kind} options`}
            aria-pressed={selected === edge.id}
            style={{ left: (right.start + edge.frames / 2) * zoom + 22 }}
            onClick={() => onSelect(edge.id)}
          >
            ⚙
          </button>
        )}
        <button
          className="tl-cut"
          type="button"
          title={overLimit ? 'Too many clips to move in one batch' : label}
          aria-label={label}
          disabled={locked || !transitionDelta(row, index, edge)}
          style={{ left: (right.start + (edge?.frames ?? 0) / 2) * zoom }}
          data-active={!!edge}
          onClick={() => send(transitionBatch(row, index, edge, kind), label)}
        >
          {edge ? '◀▶' : '+'}
        </button>
      </Fragment>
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
    <>
      <TimelineMinimap project={project} />
      <div className="tl-row tl-markers">
        <div className="tl-header">Markers</div>
        <div className="tl-lane">
          {Object.values(project.markers).map((m) => (
            <button
              key={m.id}
              type="button"
              className="tl-marker"
              data-marker={m.id}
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
    </>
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
          K: 'Key selected clip',
          T: 'Toggle transition after selection',
          'Click ◆': 'Seek and edit key value',
          '⌘ / Ctrl + D': 'Duplicate selection',
          '⌘ / Ctrl + C / V': 'Copy / paste at playhead',
          'Alt + drag': 'Duplicate clip',
          'Alt + click clip': 'Key channel at playhead',
          Delete: 'Remove focused key, marker or selected clips',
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
