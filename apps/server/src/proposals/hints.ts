// Soft layout hints for a successful `edit_propose`: computed from the proposed project for the clips the batch adds
// or changes. They never block a proposal; agents are told to consider them (tool description, docs/agent-guide.md).
import {
  channelValueAt,
  clipEnd,
  fieldsFor,
  type MotionClip,
  type Project,
  sourceFrameAt,
} from '@motion-studio/core';

export const MAX_HINTS = 10;
const RAW_ASSET_ID = /(?<!@img:)\bast_[\w-]+/;
const TYPE_FINISH_MARGIN_SECONDS = 0.3;
const TYPE_START_DELAY_SECONDS = 1;
const DEFAULT_CHARS_PER_SECOND = 24;
const DEFAULT_FONT_SIZE = 96;
const DEFAULT_PADDING = 64;
const AVG_CHAR_WIDTH_RATIO = 0.55;
const LINE_HEIGHT_RATIO = 1.2;

type Box = { x0: number; y0: number; x1: number; y1: number };

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function isTypeText(clip: Project['clips'][string] | undefined): clip is MotionClip {
  return clip?.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'typeText';
}

function isTypingMode(props: Record<string, unknown>): boolean {
  const enter = props.enter;
  if (typeof enter === 'string' && enter !== 'inherit') return false;
  return (props.mode ?? 'type') === 'type';
}

function estimateTextBox(clip: MotionClip, project: Project, timelineFrame: number): Box | null {
  const props = clip.props as Record<string, unknown>;
  const text = typeof props.text === 'string' ? props.text : '';
  if (text.trim().length === 0) return null;

  const source = sourceFrameAt(clip, timelineFrame);
  const opacity = channelValueAt(clip, 'opacity', source);
  const scale = channelValueAt(clip, 'scale', source);
  if (opacity <= 0.01 || scale <= 0.01) return null;

  const { width, height } = project;
  const fontSize = num(props.fontSize) ?? DEFAULT_FONT_SIZE;
  const letterSpacing = num(props.letterSpacing) ?? 0;
  const padding = num(props.padding) ?? DEFAULT_PADDING;
  const align = typeof props.align === 'string' ? props.align : 'center';
  const vertical = typeof props.vertical === 'string' ? props.vertical : 'center';

  const maxWidth = Math.max(1, width - 2 * padding);
  const charW = Math.max(0.1, fontSize * AVG_CHAR_WIDTH_RATIO + letterSpacing);
  let totalLines = 0;
  let boxW = 0;
  for (const line of text.split('\n')) {
    const rawW = line.length * charW;
    totalLines += Math.max(1, Math.ceil(rawW / maxWidth));
    boxW = Math.max(boxW, Math.min(maxWidth, rawW));
  }
  boxW = Math.max(1, boxW);
  const boxH = Math.max(1, totalLines * fontSize * LINE_HEIGHT_RATIO);

  const rawX0 = align === 'left' ? padding : align === 'right' ? width - padding - boxW : (width - boxW) / 2;
  const rawY0 =
    vertical === 'top' ? padding : vertical === 'bottom' ? height - padding - boxH : (height - boxH) / 2;

  const tx = channelValueAt(clip, 'x', source);
  const ty = channelValueAt(clip, 'y', source);
  const cx = width / 2;
  const cy = height / 2;
  return {
    x0: cx + tx + (rawX0 - cx) * scale,
    y0: cy + ty + (rawY0 - cy) * scale,
    x1: cx + tx + (rawX0 + boxW - cx) * scale,
    y1: cy + ty + (rawY0 + boxH - cy) * scale,
  };
}

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

export function layoutHints(project: Project, changedIds: readonly string[]): string[] {
  const hints: string[] = [];
  const { width, height, fps } = project;
  const hd = width === 1920 && height === 1080;
  const size = `${width}x${height}`;
  const hiddenTracks = new Set(project.tracks.filter((t) => t.hidden).map((t) => t.id));
  const transitionPairs = new Set(
    Object.values(project.transitions).map((t) => [t.left, t.right].sort().join('|')),
  );
  const textClips = Object.values(project.clips).filter(
    (c): c is MotionClip => isTypeText(c) && !hiddenTracks.has(c.trackId),
  );
  const seenOverlapPairs = new Set<string>();

  for (const id of new Set(changedIds)) {
    const clip = project.clips[id];
    if (clip?.kind !== 'motion' || clip.component.type !== 'template') continue;
    const template = clip.component.id;
    const props = clip.props as Record<string, unknown>;
    if (template === 'typeText') {
      const fontSize = num(props.fontSize);
      const text = typeof props.text === 'string' ? props.text : '';
      const words = text.trim().split(/\s+/).filter(Boolean).length;
      const min = hd ? 72 : height * 0.05;
      if (fontSize !== undefined && words > 0 && words <= 6 && fontSize < min)
        hints.push(
          `Headline at ${fontSize} px reads small on ${size}; promos use ${
            hd ? '90-110 px' : `at least ${Math.ceil(min)} px (5% of the frame height)`
          } (clip ${id}).`,
        );

      if (text.length > 0 && isTypingMode(props)) {
        const startFrame = num(props.startFrame) ?? 0;
        const cps = num(props.charsPerSecond) ?? DEFAULT_CHARS_PER_SECOND;
        const delay = startFrame - clip.in;
        if (delay > TYPE_START_DELAY_SECONDS * fps) {
          hints.push(
            `Typed line starts ${(delay / fps).toFixed(1)} s (${delay} frames) after the clip starts; start within 1 s so the frame stays active (clip ${id}).`,
          );
        }
        if (cps > 0) {
          const margin = TYPE_FINISH_MARGIN_SECONDS * fps;
          const finishFrame = startFrame + (text.length / cps) * fps;
          const endFrame = clip.in + clip.length;
          if (finishFrame > endFrame - margin) {
            hints.push(
              `Clip ${id} is still typing when the clip ends (finishes around frame ${Math.ceil(finishFrame)}, clip ends at ${endFrame}; leave at least ${TYPE_FINISH_MARGIN_SECONDS} s / ${Math.round(margin)} frames to read).`,
            );
          }
        }
      }

      if (!hiddenTracks.has(clip.trackId)) {
        for (const other of textClips) {
          if (other.id === clip.id) continue;
          const pairKey = [clip.id, other.id].sort().join('|');
          if (seenOverlapPairs.has(pairKey) || transitionPairs.has(pairKey)) continue;
          const overlapStart = Math.max(clip.start, other.start);
          const overlapEnd = Math.min(clipEnd(clip), clipEnd(other));
          if (overlapStart >= overlapEnd) continue;
          const midFrame = Math.floor((overlapStart + overlapEnd - 1) / 2);
          const boxA = estimateTextBox(clip, project, midFrame);
          const boxB = estimateTextBox(other, project, midFrame);
          if (boxA && boxB && boxesOverlap(boxA, boxB)) {
            seenOverlapPairs.add(pairKey);
            hints.push(
              `Text clips ${clip.id} and ${other.id} overlap on screen (frames ${overlapStart}-${overlapEnd - 1}) with overlapping boxes; adjust y/vertical, align, or timing.`,
            );
          }
        }
      }
    }
    if (template === 'uiPanel') {
      const scale = num(props.scale) ?? 1;
      const fontSize = num(props.fontSize);
      const panelWidth = num(props.width);
      if (scale === 1 && fontSize !== undefined && fontSize < 28)
        hints.push(
          `Panel text at ${fontSize} px reads small; panel text is 30-40 px at scale 1 (clip ${id}).`,
        );
      if (scale === 1 && panelWidth !== undefined && panelWidth < 600)
        hints.push(
          `Panel ${panelWidth} px wide is narrow on ${size}; panels are 900-1400 px wide (clip ${id}).`,
        );
    }
    const fields = fieldsFor(project, clip.component);
    for (const [key, value] of Object.entries(props)) {
      if (fields?.[key]?.type !== 'text' || typeof value !== 'string' || !RAW_ASSET_ID.test(value)) continue;
      hints.push(
        `Field ${key} of clip ${id} contains a raw asset id (ast_...); asset ids belong in image fields (or @img:<id> in uiPanel content), not in visible text.`,
      );
    }
  }
  return [...new Set(hints)].slice(0, MAX_HINTS);
}
