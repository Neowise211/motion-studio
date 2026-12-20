import {
  type Channel,
  type Clip,
  channelValueAt,
  clipContains,
  fieldsFor,
  fillTemplateProps,
  type Project,
  projectDuration,
  propsAt,
  sourceFrameAt,
  type Transition,
} from '@motion-studio/core';
import { type CSSProperties, type ReactNode, useId, useMemo } from 'react';
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, useCurrentFrame } from 'remotion';
import { BUILTINS } from './builtins';
import { GeneratedClip } from './generated/GeneratedClip';
import type { TimelineInputProps } from './index';
import { EdgeOverlay, type FrameSize, needsOverlay, revealWithOptions } from './TransitionEdge';
import { TEMPLATES } from './templates';
import { isV2Transition, revealV2, WhipPanFilter, whipPanBlur } from './transitionsV2';

export function timelineMetadata(project: Project) {
  const { width, height, fps } = project;
  return { width, height, fps, durationInFrames: projectDuration(project) };
}

function layers(project: Project) {
  const incoming = new Map(Object.values(project.transitions).map((edge) => [edge.right, edge]));
  const outgoing = new Map(Object.values(project.transitions).map((edge) => [edge.left, edge]));
  const all = Object.values(project.clips);
  return project.tracks.map((track) => {
    if (track.hidden) return [];
    const clips = all.filter((clip) => clip.trackId === track.id);
    return clips
      .sort((a, b) => a.start - b.start)
      .map((clip) => ({
        clip,
        muted: track.muted,
        outgoing: outgoing.get(clip.id),
        transition: incoming.get(clip.id),
      }));
  });
}

export function TimelineComposition({ project, assetUrls }: TimelineInputProps) {
  const ordered = useMemo(() => layers(project), [project]);
  const frame = useCurrentFrame();
  // Fold bottom to top. Each camera track composites the lower tracks once, before
  // adding its own ordinary clips. Keep the wrapper mounted even between cameras.
  let content: ReactNode[] = [];
  for (const track of ordered) {
    const cameras = track.filter(({ clip }) => isCamera(clip));
    if (cameras.length) {
      content = [
        <AbsoluteFill key={`camera-${cameras[0]?.clip.trackId}`} style={cameraStyle(project, cameras, frame)}>
          {content}
        </AbsoluteFill>,
      ];
    }
    for (const layer of track) {
      const { clip } = layer;
      if (isCamera(clip)) continue;
      // Warm media decoders for one second. Hidden scenes must not consume QuickJS frame budgets.
      const ahead = 'assetId' in clip ? project.fps : 0;
      if (!clipContains(clip, frame) && !(frame < clip.start && frame >= clip.start - ahead)) continue;
      content.push(
        <Sequence key={clip.id} from={clip.start} durationInFrames={clip.length} premountFor={ahead}>
          <ClipFrame {...layer} project={project} assetUrls={assetUrls} />
        </Sequence>,
      );
    }
  }
  return (
    <AbsoluteFill
      style={{
        backgroundColor: 'black',
        overflow: 'hidden',
        font: '13px system-ui, -apple-system, sans-serif',
        color: '#e6e7ea',
      }}
    >
      {content}
    </AbsoluteFill>
  );
}

function isCamera(clip: Clip) {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

type CameraLayer = Pick<LayerProps, 'clip' | 'transition'>;

function cameraPose(project: Project, clip: Clip, frame: number) {
  const source = sourceFrameAt(clip, frame);
  // Pivot and blur are number/boolean props: read the keyed values at this frame, like any other component.
  const props = clip.kind === 'motion' ? propsAt(clip, fieldsFor(project, clip.component), source) : {};
  const value = (channel: Channel) => channelValueAt(clip, channel, source);
  const scale = value('scale');
  const rotate = value('rotate');
  const radians = (rotate * Math.PI) / 180;
  const ox = Number(props.originX ?? 0);
  const oy = Number(props.originY ?? 0);
  // CSS transforms around the center. Add pivot - scale * rotation * pivot
  // to pan so the requested offset from the center remains fixed.
  const x = value('x') + ox - scale * (ox * Math.cos(radians) - oy * Math.sin(radians));
  const y = value('y') + oy - scale * (ox * Math.sin(radians) + oy * Math.cos(radians));
  return {
    x,
    y,
    scale,
    rotate,
    rotateX: value('rotateX'),
    rotateY: value('rotateY'),
    opacity: value('opacity'),
    blur: props.motionBlur ? 1 : 0,
  };
}

function blendedPose(project: Project, cameras: CameraLayer[], frame: number) {
  // Sorted by start, so the incoming camera owns the overlap.
  const active = cameras.findLast(({ clip }) => clipContains(clip, frame));
  if (!active) return;
  const { clip, transition } = active;
  const right = cameraPose(project, clip, frame);
  if (!transition || frame >= clip.start + transition.frames) return right;
  const outgoing = cameras.find(({ clip }) => clip.id === transition.left);
  if (!outgoing) return right;
  const left = cameraPose(project, outgoing.clip, frame);
  const progress = (frame - clip.start) / (transition.frames - 1);
  const mix = (key: keyof typeof right) => left[key] * (1 - progress) + right[key] * progress;
  return {
    x: mix('x'),
    y: mix('y'),
    scale: mix('scale'),
    rotate: mix('rotate'),
    rotateX: mix('rotateX'),
    rotateY: mix('rotateY'),
    opacity: mix('opacity'),
    blur: mix('blur'),
  };
}

function tilt(rotateX: number, rotateY: number) {
  return rotateX || rotateY ? ` perspective(3200px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)` : '';
}

function cameraStyle(project: Project, cameras: CameraLayer[], frame: number): CSSProperties {
  const pose = blendedPose(project, cameras, frame);
  if (!pose) return {};
  const { x, y, scale, rotate, opacity, blur } = pose;
  const previous = blur ? (blendedPose(project, cameras, frame - 1) ?? pose) : pose;
  const speed = Math.hypot(x - previous.x, y - previous.y);
  return {
    opacity,
    transform: `translate(${x}px, ${y}px) scale(${scale}) rotate(${rotate}deg)${tilt(pose.rotateX, pose.rotateY)}`,
    backfaceVisibility: pose.rotateX || pose.rotateY ? 'hidden' : undefined,
    filter: blur ? `blur(${blur * Math.min(6, speed / 2)}px)` : undefined,
  };
}

type LayerProps = TimelineInputProps & {
  clip: Clip;
  muted: boolean;
  outgoing?: Transition;
  transition?: Transition;
};

export function waveClipPath(progress: number) {
  const points = ['0% 100%', '100% 100%'];
  const edge = 100 * (1 - progress);
  const amplitude = 24 * progress * (1 - progress);
  for (let i = 47; i >= 0; i -= 1) {
    const x = (i / 47) * 100;
    const y = edge + amplitude * Math.sin((x / 100) * Math.PI * 3 + progress * Math.PI * 2);
    points.push(`${x}% ${Math.max(0, Math.min(100, y))}%`);
  }
  points.push('0% 0%');
  return `polygon(${points.join(',')})`;
}

// Filter the existing layer so video, audio and generated scenes only mount once.
function GlitchFilter({ id, seed, frame }: { id: string; seed: string; frame: number }) {
  let hash = frame;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const split = 5 + (hash & 7);
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <filter id={id} colorInterpolationFilters="sRGB">
        {[25, 44, 55, 70].map((top, index) => {
          const bits = (hash >>> (index * 8)) & 255;
          return (
            <feOffset
              key={top}
              in="SourceGraphic"
              result={`band${index}`}
              dx={(index % 2 ? -1 : 1) * (18 + (bits >> 3))}
              y={`${top + (bits & 7)}%`}
              height="4%"
            />
          );
        })}
        <feMerge result="slices">
          <feMergeNode in="SourceGraphic" />
          <feMergeNode in="band0" />
          <feMergeNode in="band1" />
          <feMergeNode in="band2" />
          <feMergeNode in="band3" />
        </feMerge>
        <feOffset in="slices" dx={split} />
        <feColorMatrix result="red" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" />
        <feOffset in="slices" dx={-split} />
        <feColorMatrix result="blue" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" />
        <feColorMatrix in="slices" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" />
        <feBlend in2="blue" mode="screen" />
        <feBlend in2="red" mode="screen" />
      </filter>
    </svg>
  );
}

export function reveal(
  edge: Transition | undefined,
  local: number,
  incoming: boolean,
  filterId: string,
  size?: FrameSize,
): CSSProperties {
  if (!edge || local < 0 || local >= edge.frames) return {};
  const progress = edge.frames > 1 ? local / (edge.frames - 1) : 1;
  if (isV2Transition(edge.kind)) {
    return revealV2(edge, progress, incoming, filterId, size);
  }
  if (edge.options && size && ['push', 'slide', 'wipe', 'wave', 'iris'].includes(edge.kind)) {
    return revealWithOptions(edge, progress, incoming, filterId, size);
  }
  switch (edge.kind) {
    case 'flip': {
      const angle = 90 * (progress - Number(incoming));
      const scale = 1 - 0.08 * Math.sin(Math.PI * progress);
      return {
        transform: `scale(${scale})${tilt(0, angle)}`,
        opacity: incoming ? progress : 1 - progress,
        backfaceVisibility: 'hidden',
      };
    }
    case 'push':
      return { transform: `translateX(${100 * (Number(incoming) - progress)}%)` };
    case 'zoom':
      return {
        transform: `scale(${((incoming ? 9 : 10) + progress) / 10})`,
        opacity: incoming ? progress : 1 - progress,
      };
    case 'blur':
      // The opaque lower layer keeps a dissolve from dipping to black.
      return { opacity: incoming ? progress : 1, filter: `blur(${96 * progress * (1 - progress)}px)` };
    case 'glitch':
      return {
        opacity: incoming ? progress : 1,
        filter: progress >= 1 / 3 && progress <= 2 / 3 ? `url(#${filterId})` : undefined,
      };
  }
  if (!incoming) return {};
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
  const { clip, transition, outgoing } = layer;
  const local = useCurrentFrame();
  const filterId = useId();
  const incoming = !!transition && local < transition.frames;
  const edge = incoming ? transition : outgoing;
  const elapsed = incoming ? local : local - clip.length + (outgoing?.frames ?? 0);
  const size = { width: layer.project.width, height: layer.project.height };
  const progress = edge && edge.frames > 1 ? elapsed / (edge.frames - 1) : 1;
  const style = reveal(edge, elapsed, incoming, filterId, size);
  const whip = edge?.kind === 'whipPan' && style.filter ? whipPanBlur(edge, progress, size) : null;
  // Overlay (clip path, mask, edge band) of an incoming transition above both layers.
  const overlay =
    incoming && edge && needsOverlay(edge) ? (
      <EdgeOverlay edge={edge} progress={progress} id={filterId} size={size} />
    ) : null;
  const frame = sourceFrameAt(clip, clip.start + local);
  const value = (channel: Channel) => channelValueAt(clip, channel, frame);
  const rotation = tilt(value('rotateX'), value('rotateY'));
  const transform = `translate(${value('x')}px, ${value('y')}px) scale(${value('scale')}) rotate(${value('rotate')}deg)${rotation}`;
  return (
    <>
      <AbsoluteFill style={{ overflow: 'hidden', ...style }}>
        {edge?.kind === 'glitch' && style.filter && (
          <GlitchFilter id={filterId} seed={edge.id} frame={elapsed} />
        )}
        {whip && <WhipPanFilter id={filterId} stdX={whip.x} stdY={whip.y} />}
        <AbsoluteFill
          style={{
            opacity: value('opacity'),
            transform,
            backfaceVisibility: rotation ? 'hidden' : undefined,
          }}
        >
          <Content {...layer} frame={frame} volume={Math.max(0, value('volume')) * audioGain(layer, local)} />
        </AbsoluteFill>
      </AbsoluteFill>
      {overlay}
    </>
  );
}

/** The URLs of the project's image assets only. */
export function imageUrls(project: LayerProps['project'], assetUrls: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [id, url] of Object.entries(assetUrls)) {
    if (Object.hasOwn(project.assets, id) && project.assets[id]?.kind === 'image') out[id] = url;
  }
  return out;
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
      props: propsAt(clip, fieldsFor(project, clip.component), frame),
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
      const definition =
        type === 'builtin' ? BUILTINS[id] : Object.hasOwn(TEMPLATES, id) ? TEMPLATES[id] : undefined;
      const Component = definition?.component;
      // Templates only draw image assets (through Img); an audio or video id must not reach Img, which would
      // retry and cancel the render, so they get an image-only map and show their placeholder instead.
      // Clips saved before a field existed get its compatible default (see `fillTemplateProps`), never undefined.
      if (Component && definition)
        return (
          <Component
            {...input}
            props={
              definition.fields
                ? fillTemplateProps(type === 'template' ? id : '', definition.fields, input.props)
                : input.props
            }
            assetUrls={type === 'template' ? imageUrls(project, assetUrls) : assetUrls}
          />
        );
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
