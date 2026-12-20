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
import { type CSSProperties, Fragment, type ReactNode, useMemo } from 'react';
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, useCurrentFrame } from 'remotion';
import { BUILTINS } from './builtins';
import { GeneratedClip } from './generated/GeneratedClip';
import type { TimelineInputProps } from './index';
import { TEMPLATES } from './templates';

export function timelineMetadata(project: Project) {
  const { width, height, fps } = project;
  return { width, height, fps, durationInFrames: projectDuration(project) };
}

function layers(project: Project) {
  const incoming = new Map(Object.values(project.transitions).map((edge) => [edge.right, edge]));
  const outgoing = new Map(Object.values(project.transitions).map((edge) => [edge.left, edge]));
  const all = Object.values(project.clips);
  return project.tracks.flatMap((track, trackIndex) => {
    if (track.hidden) return [];
    const clips = all.filter((clip) => clip.trackId === track.id);
    return clips
      .sort((a, b) => a.start - b.start)
      .map((clip) => ({
        clip,
        trackIndex,
        muted: track.muted,
        outgoing: outgoing.get(clip.id),
        transition: incoming.get(clip.id),
      }));
  });
}

export function TimelineComposition({ project, assetUrls }: TimelineInputProps) {
  const ordered = useMemo(() => layers(project), [project]);
  const frame = useCurrentFrame();
  const cameras = ordered.filter((layer) => isCamera(layer.clip));
  return (
    <AbsoluteFill
      style={{
        backgroundColor: 'black',
        overflow: 'hidden',
        font: '13px system-ui, -apple-system, sans-serif',
        color: '#e6e7ea',
      }}
    >
      {ordered.map((layer) => {
        const { clip } = layer;
        // Warm media decoders for one second. Hidden scenes must not consume QuickJS frame budgets.
        const ahead = 'assetId' in clip ? project.fps : 0;
        if (!clipContains(clip, frame) && !(frame < clip.start && frame >= clip.start - ahead)) return null;
        if (isCamera(clip)) return null;
        // Every camera above the layer always wraps it (inactive ones pass through), so the element tree of a clip
        // does not change shape when a camera starts or ends and the clip subtree is not remounted.
        const above = cameras
          .filter((camera) => camera.trackIndex > layer.trackIndex)
          .sort((a, b) => a.trackIndex - b.trackIndex || a.clip.start - b.clip.start);
        const active = (camera: CameraLayer) => {
          if (!clipContains(camera.clip, frame)) return false;
          if (!camera.outgoing) return true;
          const right = cameras.find((candidate) => candidate.clip.id === camera.outgoing?.right);
          return !right || !clipContains(right.clip, frame);
        };
        const content = (
          <Sequence from={clip.start} durationInFrames={clip.length} premountFor={ahead}>
            <ClipFrame {...layer} project={project} assetUrls={assetUrls} />
          </Sequence>
        );
        return (
          <Fragment key={clip.id}>
            {above.reduce(
              (child, camera) => (
                <CameraGroup key={camera.clip.id} camera={camera} cameras={cameras} active={active(camera)}>
                  {child}
                </CameraGroup>
              ),
              content,
            )}
          </Fragment>
        );
      })}
    </AbsoluteFill>
  );
}

function isCamera(clip: Clip) {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

type CameraLayer = Pick<LayerProps, 'clip' | 'trackIndex' | 'outgoing' | 'transition'>;

function CameraGroup({
  camera,
  cameras,
  active,
  children,
}: {
  camera: CameraLayer;
  cameras: CameraLayer[];
  active: boolean;
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  if (!active) return <AbsoluteFill>{children}</AbsoluteFill>;
  const valueAt = (clip: Clip, channel: Channel) => channelValueAt(clip, channel, sourceFrameAt(clip, frame));
  const value = (channel: Channel) => {
    const edge = camera.transition;
    const left = edge && cameras.find((candidate) => candidate.clip.id === edge.left)?.clip;
    if (!left) return valueAt(camera.clip, channel);
    const progress = Math.max(0, Math.min(1, (frame - camera.clip.start) / (edge.frames - 1)));
    return valueAt(left, channel) * (1 - progress) + valueAt(camera.clip, channel) * progress;
  };
  const scale = value('scale');
  const props = camera.clip.kind === 'motion' ? camera.clip.props : {};
  const originX = Number(props.originX ?? 0);
  const originY = Number(props.originY ?? 0);
  const transform = cameraTransformAt(
    { x: value('x'), y: value('y'), scale, rotate: value('rotate') },
    originX,
    originY,
  );
  const previous = sourceFrameAt(camera.clip, Math.max(camera.clip.start, frame - 1));
  const speed = Math.hypot(
    value('x') - channelValueAt(camera.clip, 'x', previous),
    value('y') - channelValueAt(camera.clip, 'y', previous),
  );
  return (
    <AbsoluteFill
      style={{
        opacity: value('opacity'),
        transform,
        filter: props.motionBlur ? `blur(${Math.min(6, speed / 2)}px)` : undefined,
      }}
    >
      {children}
    </AbsoluteFill>
  );
}

type LayerProps = TimelineInputProps & {
  clip: Clip;
  muted: boolean;
  trackIndex: number;
  outgoing?: Transition;
  transition?: Transition;
};

export function waveClipPath(progress: number) {
  const points = ['0% 100%', '100% 100%'];
  const edge = 100 * (1 - progress);
  for (let i = 47; i >= 0; i -= 1) {
    const x = (i / 47) * 100;
    const y = edge + 6 * Math.sin((x / 100) * Math.PI * 3 + progress * Math.PI * 2);
    points.push(`${x}% ${Math.max(0, Math.min(100, y))}%`);
  }
  points.push('0% 0%');
  return `polygon(${points.join(',')})`;
}

export function cameraTransformAt(
  values: { x: number; y: number; scale: number; rotate: number },
  originX = 0,
  originY = 0,
) {
  return `translate(${values.x + originX * (1 - values.scale)}px, ${values.y + originY * (1 - values.scale)}px) scale(${values.scale}) rotate(${values.rotate}deg)`;
}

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
    case 'iris':
      return { clipPath: `circle(${Math.min(100, progress * 142)}% at 50% 50%)` };
    case 'wave': {
      return { clipPath: waveClipPath(progress) };
    }
  }
}

function audioGain({ clip, transition, outgoing }: LayerProps, local: number) {
  if (transition && local < transition.frames) {
    return Math.sin((Math.PI / 2) * (local / (transition.frames - 1)));
  }
  if (outgoing) {
    const elapsed = local - (clip.length - outgoing.frames);
    // End on exact silence despite floating-point rounding in cos(pi/2).
    if (elapsed === outgoing.frames - 1) return 0;
    if (elapsed >= 0) return Math.cos((Math.PI / 2) * (elapsed / (outgoing.frames - 1)));
  }
  return 1;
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
        <Content {...layer} frame={frame} volume={Math.max(0, value('volume')) * audioGain(layer, local)} />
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
    const input = {
      frame,
      duration: clip.designDurationInFrames,
      props: clip.props,
      fps: project.fps,
      width: project.width,
      height: project.height,
    };
    if (clip.component.type === 'generated') {
      const definition = project.components[clip.component.id];
      if (definition)
        return (
          <GeneratedClip {...input} compiled={definition.compiled} assetUrls={assetUrls} clipId={clip.id} />
        );
    } else {
      const { type, id } = clip.component;
      const Component =
        type === 'builtin'
          ? BUILTINS[id]?.component
          : Object.hasOwn(TEMPLATES, id)
            ? TEMPLATES[id]?.component
            : undefined;
      if (Component) return <Component {...input} assetUrls={assetUrls} />;
    }
    return <Placeholder label={`Missing component · ${clip.component.id}`} />;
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
