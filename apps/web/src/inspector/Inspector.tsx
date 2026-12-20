import { componentName, type Fields, fieldsFor, type MotionClip, type Props } from '@motion-studio/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor } from '../state/store';
import { AudioFields } from './AudioFields';
import { FieldsForm } from './FieldsForm';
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
  return (
    <FieldsForm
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
