import { BUILTIN_CATALOG, type Channel, type Clip, type Project } from '@motion-studio/core';
import { memo } from 'react';
import { useEditor } from '../state/store';
import { Diamonds } from './Details';

function description(c: Clip, p: Project) {
  if (c.kind === 'caption') return c.text;
  if (c.kind !== 'motion') return p.assets[c.assetId]?.name ?? c.assetId;
  const name =
    c.component.type === 'builtin'
      ? BUILTIN_CATALOG[c.component.id].name
      : p.components[c.component.id]?.name;
  return [name ?? c.component.id, ...Object.entries(c.props).map(([k, v]) => `${k} ${String(v)}`)].join(
    ' · ',
  );
}
export const ClipView = memo(function ClipView({
  id,
  ghost,
  channel,
  zoom,
}: {
  id: string;
  ghost?: Clip;
  channel?: Channel;
  zoom: number;
}) {
  const confirmed = useEditor((s) => s.project?.clips[id]);
  const c = ghost ?? confirmed;
  const label = useEditor((s) => (c && s.project ? description(c, s.project) : ''));
  const selected = useEditor((s) => s.selection.includes(id));
  if (!c) return null;
  const width = c.length * zoom;
  return (
    <>
      <button
        type="button"
        className="tl-clip"
        data-kind={c.kind}
        data-clip={ghost ? undefined : id}
        data-ghost={!!ghost}
        disabled={!!ghost}
        aria-pressed={!ghost && selected}
        title={label}
        style={{ transform: `translateX(${c.start * zoom}px)`, width }}
        onClick={(event) => {
          if (event.detail === 0) useEditor.getState().select([id]);
        }}
      >
        <span data-edge="left" />
        <b>{label}</b>
        <small>{c.length}f</small>
        <span data-edge="right" />
      </button>
      {!ghost && channel && <Diamonds clip={c} zoom={zoom} channel={channel} />}
    </>
  );
});
