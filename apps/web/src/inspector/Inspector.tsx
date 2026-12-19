import {
  BUILTIN_CATALOG,
  CHANNEL_DEFAULTS,
  ChannelSchema,
  type Fields,
  fieldsFor,
  type MotionClip,
  type Props,
} from '@motion-studio/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useEditor } from '../state/store';
import { FieldsForm, NumericInput } from './FieldsForm';
import './inspector.css';

function MotionFields({ clip, fields, projectId }: { clip: MotionClip; fields: Fields; projectId: string }) {
  const [draft, setDraft] = useState<Props>({});
  const pending = useRef<Props>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { id } = clip;
  const componentId = clip.component.id;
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
  return (
    <FieldsForm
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
  const prefix = useId();
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const clip = selection.length === 1 && selection[0] ? project?.clips[selection[0]] : undefined;
  if (!project || !clip)
    return <div className="motion-inspector">Select one clip to edit its properties.</div>;
  const track = project.tracks.find((t) => t.id === clip.trackId);
  const fields = clip.kind === 'motion' ? fieldsFor(project, clip.component) : undefined;
  const name =
    clip.kind === 'motion'
      ? clip.component.type === 'builtin'
        ? BUILTIN_CATALOG[clip.component.id].name
        : project.components[clip.component.id]?.name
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
        <h3>Transform</h3>
        <div className="motion-channels">
          {ChannelSchema.options.map((channel) => (
            <label htmlFor={prefix + channel} key={channel}>
              <span>{channel}</span>
              <NumericInput
                id={prefix + channel}
                step={channel === 'opacity' || channel === 'volume' || channel === 'scale' ? 0.01 : 1}
                value={clip.values[channel] ?? CHANNEL_DEFAULTS[channel]}
                onChange={(value) =>
                  void useEditor
                    .getState()
                    .dispatch([{ op: 'clip.value', id: clip.id, channel, value }], 'Edit transform')
                }
              />
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
