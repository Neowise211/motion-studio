import {
  clipContains,
  componentName,
  type Fields,
  fieldsFor,
  type MotionClip,
  type Props,
  propsAt,
  sourceFrameAt,
} from '@motion-studio/core';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { playhead, useEditor } from '../state/store';
import { AudioFields } from './AudioFields';
import { FieldsForm, type NumberKeying } from './FieldsForm';
import { KeyButtons } from './KeyButtons';
import { MultiClipInspector } from './MultiClipInspector';
import { TransformFields } from './TransformFields';
import './inspector.css';

function MotionFields({ clip, fields, projectId }: { clip: MotionClip; fields: Fields; projectId: string }) {
  const [draft, setDraft] = useState<Props>({});
  const pending = useRef<Props>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { id } = clip;
  const componentId = clip.component.id;
  const assets = useEditor((s) => s.project?.assets);
  const images = Object.values(assets ?? {})
    .filter((asset) => asset.kind === 'image')
    .map(({ id, name }) => ({ id, name }));
  // Keep typing local until the writer confirms it. Flush on deselection, but never into a different project.
  const send = useCallback(
    async (patch: Props) => {
      const editor = useEditor.getState();
      const currentClip = editor.project?.clips[id];
      if (
        editor.project?.id !== projectId ||
        currentClip?.kind !== 'motion' ||
        currentClip.component.id !== componentId
      )
        return;
      await editor.dispatch([{ op: 'clip.props', id, patch }], 'Edit props');
      setDraft((current) => {
        const next = { ...current };
        for (const name of Object.keys(patch))
          if (next[name] === patch[name] && !Object.hasOwn(pending.current, name)) delete next[name];
        return next;
      });
    },
    [id, projectId, componentId],
  );
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length) void send(patch);
  }, [send]);
  useEffect(() => flush, [flush]);
  const frame = useSyncExternalStore(
    (notify) => playhead.subscribe(notify),
    () => playhead.frame,
  );
  const at = sourceFrameAt(clip, frame);
  const inside = clipContains(clip, frame);
  const sampled = propsAt(clip, fields, at);
  function keying(name: string): NumberKeying | undefined {
    const field = fields[name];
    if (field?.type !== 'number') return undefined;
    const channel = `prop:${name}`;
    const keys = clip.keys[channel] ?? [];
    const keyed = keys.length > 0;
    // Split clips retain keys beyond their visible source interval for interpolation.
    const visible = (k: { at: number }) => k.at >= clip.in && k.at < clip.in + clip.length;
    const previous = keys.findLast((k) => k.at < at && visible(k));
    const next = keys.find((k) => k.at > at && visible(k));
    const current = inside ? keys.find((k) => k.at === at) : undefined;
    const value = Number(sampled[name] ?? field.default);
    const label = field.label ?? name;
    const setKey = (v: number) => {
      if (!inside) return;
      void useEditor
        .getState()
        .dispatch(
          [{ op: 'key.set', id, channel, key: { at, value: v, ease: current?.ease ?? 'linear' } }],
          current ? 'Edit keyframe' : 'Add keyframe',
        );
    };
    return {
      value: Number(value.toFixed(4)),
      frame: keyed ? at : undefined,
      disabled: keyed && !inside,
      onChange: (v) => (keyed ? setKey(v) : void send({ [name]: v })),
      controls: (
        <KeyButtons
          label={label}
          previous={previous}
          next={next}
          current={!!current}
          inside={inside}
          onSeek={(k) => playhead.seek(clip.start + (k.at - clip.in))}
          onToggle={() =>
            current
              ? void useEditor.getState().dispatch([{ op: 'key.remove', id, channel, at }], 'Remove keyframe')
              : setKey(value)
          }
        />
      ),
    };
  }
  return (
    <FieldsForm
      keying={keying}
      images={images}
      fields={fields}
      values={{ ...clip.props, ...draft }}
      onChange={(patch) => {
        const [name] = Object.keys(patch);
        if (name && fields[name]?.type === 'text') {
          setDraft((previous) => ({ ...previous, ...patch }));
          Object.assign(pending.current, patch);
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, 300);
        } else void send(patch);
      }}
    />
  );
}

export function Inspector() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  if (project && selection.length > 1) return <MultiClipInspector project={project} selection={selection} />;
  const clip = selection.length === 1 && selection[0] ? project?.clips[selection[0]] : undefined;
  if (!project || !clip)
    return <div className="motion-inspector">Select one clip to edit its properties.</div>;
  const track = project.tracks.find((t) => t.id === clip.trackId);
  const fields = clip.kind === 'motion' ? fieldsFor(project, clip.component) : undefined;
  const name =
    clip.kind === 'motion'
      ? componentName(project, clip.component)
      : clip.kind === 'caption'
        ? 'Caption'
        : project.assets[clip.assetId]?.name;
  return (
    <div className="motion-inspector">
      <strong>{name ?? clip.kind}</strong>
      <dl>
        {Object.entries({ Start: clip.start, Length: clip.length, 'Source in': clip.in }).map(
          ([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value} f</dd>
            </div>
          ),
        )}
      </dl>
      {track?.locked && <p>Track locked</p>}
      <fieldset disabled={track?.locked} key={project.id + clip.id}>
        {clip.kind === 'motion' && fields && (
          <MotionFields key={clip.component.id} projectId={project.id} clip={clip} fields={fields} />
        )}
        {clip.kind === 'audio' ? (
          <AudioFields clip={clip} fps={project.fps} />
        ) : (
          <TransformFields clip={clip} />
        )}
      </fieldset>
    </div>
  );
}
