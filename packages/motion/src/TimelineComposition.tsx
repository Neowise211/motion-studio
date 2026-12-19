import {
  type Channel,
  type Clip,
  channelValueAt,
  clipContains,
  type Project,
  projectDuration,
  sourceFrameAt,
  type Transition,
} from '@motion-studio/core';
import { type CSSProperties, useMemo } from 'react';
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, useCurrentFrame } from 'remotion';
import { BUILTINS } from './builtins';
import type { TimelineInputProps } from './index';

export function timelineMetadata(project: Project) {
  const { width, height, fps } = project;
  return { width, height, fps, durationInFrames: projectDuration(project) };
}

function layers(project: Project) {
  const incoming = new Map(Object.values(project.transitions).map((edge) => [edge.right, edge]));
  const all = Object.values(project.clips);
  return project.tracks.flatMap((track) => {
    if (track.hidden) return [];
    const clips = all.filter((clip) => clip.trackId === track.id);
    return clips
      .sort((a, b) => a.start - b.start)
      .map((clip) => ({
        clip,
        muted: track.muted,
        transition: incoming.get(clip.id),
      }));
  });
}

export function TimelineComposition({ project, assetUrls }: TimelineInputProps) {
  const ordered = useMemo(() => layers(project), [project]);
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: 'black', overflow: 'hidden' }}>
      {ordered.map(
        (layer) =>
          clipContains(layer.clip, frame) && (
            <Sequence key={layer.clip.id} from={layer.clip.start} durationInFrames={layer.clip.length}>
              <ClipFrame {...layer} project={project} assetUrls={assetUrls} />
            </Sequence>
          ),
      )}
    </AbsoluteFill>
  );
}

type LayerProps = TimelineInputProps & { clip: Clip; muted: boolean; transition?: Transition };

function reveal(edge: Transition | undefined, local: number): CSSProperties {
  if (!edge || local >= edge.frames) return {};
  const progress = local / (edge.frames - 1);
  switch (edge.kind) {
    case 'fade':
      return { opacity: progress };
    case 'wipe':
      return { clipPath: `inset(0 ${100 * (1 - progress)}% 0 0)` };
    case 'slide':
      return { transform: `translateX(${100 * (1 - progress)}%)` };
  }
}

function ClipFrame(layer: LayerProps) {
  const { clip, transition } = layer;
  const local = useCurrentFrame();
  const frame = sourceFrameAt(clip, clip.start + local);
  const value = (channel: Channel) => channelValueAt(clip, channel, frame);
  const transform = `translate(${value('x')}px, ${value('y')}px) scale(${value('scale')}) rotate(${value('rotate')}deg)`;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', ...reveal(transition, local) }}>
      <AbsoluteFill style={{ opacity: value('opacity'), transform }}>
        <Content {...layer} frame={frame} volume={Math.max(0, value('volume'))} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

const mediaStyle = { width: '100%', height: '100%', objectFit: 'contain' } as const;

function Content({
  clip,
  muted,
  project,
  assetUrls,
  frame,
  volume,
}: LayerProps & { frame: number; volume: number }) {
  if (clip.kind === 'caption') {
    return (
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-end', padding: '0 6% 7%' }}>
        <span
          style={{
            background: 'rgba(0,0,0,0.72)',
            color: 'white',
            font: '600 52px/1.25 sans-serif',
            padding: '8px 22px',
            borderRadius: 12,
            whiteSpace: 'pre-wrap',
            textAlign: 'center',
            overflowWrap: 'anywhere',
            maxWidth: '100%',
          }}
        >
          {clip.text}
        </span>
      </AbsoluteFill>
    );
  }
  if (clip.kind === 'motion') {
    const Component = clip.component.type === 'builtin' && BUILTINS[clip.component.id]?.component;
    if (!Component) return <Placeholder label={`${clip.component.type} · ${clip.component.id}`} />;
    return (
      <Component
        frame={frame}
        duration={clip.designDurationInFrames}
        props={clip.props}
        fps={project.fps}
        width={project.width}
        height={project.height}
      />
    );
  }
  const src = assetUrls[clip.assetId];
  if (!src) return <Placeholder label={`Missing asset · ${clip.assetId}`} />;
  if (clip.kind === 'image') return <Img src={src} style={mediaStyle} />;
  const playback = { src, muted, volume, trimBefore: clip.in };
  return clip.kind === 'audio' ? (
    <Audio {...playback} />
  ) : (
    <OffthreadVideo {...playback} style={mediaStyle} />
  );
}

function Placeholder({ label }: { label: string }) {
  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        background: '#301a22',
        color: '#ffabb4',
        font: '48px sans-serif',
      }}
    >
      {label}
    </AbsoluteFill>
  );
}
