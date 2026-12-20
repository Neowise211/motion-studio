// Measuring-guide calculations for `frame_preview` with `guides: true`.
// Evaluates active text clips at a frame (reusing the layout hints thresholds from ./hints) and produces
// frame-space bounding boxes, overlay labels and a short text summary. Owner: lane H.
import {
  BUILTIN_CATALOG,
  type Channel,
  type Clip,
  channelValueAt,
  clipContains,
  fieldsFor,
  fillTemplateProps,
  type Project,
  propsAt,
  sourceFrameAt,
} from '@motion-studio/core';
import {
  HEADLINE_MAX_WORDS,
  HEADLINE_RECOMMENDED_PCT,
  headlineMinPx,
  heightSharePct,
  isHdFrame,
  PANEL_FONT_RANGE,
  PANEL_MIN_FONT_SIZE,
  PANEL_MIN_WIDTH,
  PANEL_WIDTH_RANGE,
  wordCount,
} from './hints';

export type GuideBox = { x: number; y: number; w: number; h: number };

export type TextClipGuide = {
  clipId: string;
  kind: string;
  fontSize: number;
  heightPct: number;
  box: GuideBox;
  label: string;
  summary: string;
  warn: boolean;
};

type Transform = { x: number; y: number; scale: number; opacity: number };

const IDENTITY: Transform = { x: 0, y: 0, scale: 1, opacity: 1 };
const BUILTIN_TEXT_IDS = new Set(['title', 'lowerThird', 'counter', 'quote', 'endCard']);
const TEMPLATE_TEXT_IDS = new Set(['typeText', 'uiPanel', 'checkbox']);

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const fmtPx = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(1));
const fmtPct = (v: number) => v.toFixed(1);

function isCamera(clip: Clip) {
  return clip.kind === 'motion' && clip.component.type === 'template' && clip.component.id === 'camera';
}

function clipTransform(clip: Clip, source: number): Transform {
  const val = (channel: Channel) => channelValueAt(clip, channel, source);
  return {
    x: val('x'),
    y: val('y'),
    scale: val('scale'),
    opacity: val('opacity'),
  };
}

/** Combine an inner transform and an outer (parent camera) transform around the frame center. */
function applyBoxTransform(box: GuideBox, t: Transform, frameW: number, frameH: number): GuideBox {
  const cx = frameW / 2;
  const cy = frameH / 2;
  const bx = cx + (box.x - cx) * t.scale + t.x;
  const by = cy + (box.y - cy) * t.scale + t.y;
  return { x: bx, y: by, w: box.w * t.scale, h: box.h * t.scale };
}

function wrapLines(text: string, limit: number): string[] {
  const out: string[] = [];
  const cap = Math.max(1, limit);
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (line && line.length + 1 + word.length > cap) {
        out.push(line);
        line = '';
      }
      line += (line ? ' ' : '') + word;
    }
    out.push(line);
  }
  return out;
}

function wrapByWidth(text: string, maxCharsPerLine: number): string[] {
  const cap = Math.max(1, Math.floor(maxCharsPerLine));
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!para) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) {
        if (word.length <= cap) {
          line = word;
        } else {
          for (let i = 0; i < word.length; i += cap) out.push(word.slice(i, i + cap));
        }
      } else if (line.length + 1 + word.length <= cap) {
        line += ` ${word}`;
      } else {
        out.push(line);
        if (word.length <= cap) {
          line = word;
        } else {
          line = '';
          for (let i = 0; i < word.length; i += cap) out.push(word.slice(i, i + cap));
        }
      }
    }
    if (line) out.push(line);
  }
  return out.length > 0 ? out : [''];
}

function filledProps(project: Project, clip: Extract<Clip, { kind: 'motion' }>, source: number) {
  const fields = fieldsFor(project, clip.component);
  let base: Record<string, string | number | boolean> = { ...clip.props };
  if (clip.component.type === 'template' && fields) {
    base = fillTemplateProps(clip.component.id, fields, clip.props);
  } else if (clip.component.type === 'builtin') {
    const manifest = BUILTIN_CATALOG[clip.component.id];
    if (manifest) {
      const defaults: Record<string, string | number | boolean> = {};
      for (const [k, f] of Object.entries(manifest.fields)) defaults[k] = f.default;
      base = { ...defaults, ...clip.props };
    }
  }
  return propsAt({ ...clip, props: base }, fields, source) as Record<string, unknown>;
}

function measureTypeText(
  props: Record<string, unknown>,
  frameW: number,
  frameH: number,
): { fontSize: number; box: GuideBox } {
  const text = String(props.text ?? '');
  const fontSize = Math.max(1, num(props.fontSize, 96));
  const padding = num(props.padding, 64);
  const letterSpacing = num(props.letterSpacing, 0);
  const align = String(props.align ?? 'center');
  const vertical = String(props.vertical ?? 'center');
  const avgCharW = Math.max(1, fontSize * 0.56 + letterSpacing);
  const maxW = Math.max(fontSize, frameW - padding * 2);
  const lines = wrapByWidth(text, maxW / avgCharW);
  const maxLineLen = Math.max(1, ...lines.map((l) => l.length));
  const w = Math.min(maxW, Math.max(fontSize, maxLineLen * avgCharW));
  const h = Math.max(fontSize * 1.2, lines.length * fontSize * 1.2);
  const x = align === 'left' ? padding : align === 'right' ? frameW - padding - w : (frameW - w) / 2;
  const y = vertical === 'top' ? padding : vertical === 'bottom' ? frameH - padding - h : (frameH - h) / 2;
  return { fontSize, box: { x, y, w, h } };
}

function measureUiPanel(
  props: Record<string, unknown>,
  frameW: number,
  frameH: number,
): { fontSize: number; box: GuideBox; panelWidth: number } {
  const panelScale = Math.min(4, Math.max(0.25, num(props.scale, 1) || 1));
  const baseFont = Math.max(1, num(props.fontSize, 30));
  const baseWidth = Math.max(1, num(props.width, 1100));
  const baseHeight = num(props.height, 0);
  const basePad = num(props.padding, 32);
  const chrome = String(props.chrome ?? 'none');
  const content = String(props.content ?? '');
  const rows = content.split('\n');
  const titleBarH = chrome === 'none' ? 0 : baseFont * 2.1;
  const rowsH =
    rows.reduce((sum, line) => sum + (line.trim().startsWith('---') ? baseFont * 0.9 : baseFont * 1.6), 0) +
    Math.max(0, rows.length - 1) * baseFont * 0.55;
  const unscaledH = baseHeight > 0 ? baseHeight : titleBarH + basePad * 2 + rowsH;
  const w = baseWidth * panelScale;
  const h = unscaledH * panelScale;
  const cx = frameW / 2 + num(props.x, 0);
  const cy = frameH / 2 + num(props.y, 0);
  return {
    fontSize: baseFont * panelScale,
    panelWidth: w,
    box: { x: cx - w / 2, y: cy - h / 2, w, h },
  };
}

function measureCheckbox(props: Record<string, unknown>, frameW: number, frameH: number) {
  const fontSize = Math.max(1, num(props.fontSize, 56));
  const label = String(props.label ?? '');
  const boxSize = fontSize * 1.1;
  const gap = fontSize * 0.4;
  const labelW = Math.max(fontSize, label.length * fontSize * 0.56);
  const w = Math.min(frameW, boxSize + gap + labelW);
  const h = fontSize * 1.2;
  return {
    fontSize,
    box: { x: (frameW - w) / 2, y: (frameH - h) / 2, w, h },
  };
}

function measureBuiltin(id: string, props: Record<string, unknown>, frameW: number, frameH: number) {
  const unit = Math.min(frameW, frameH);
  if (id === 'title') {
    const text = String(props.text ?? '');
    const rows = wrapLines(text, frameW > frameH ? 18 : 11);
    const maxLen = Math.max(1, ...rows.map((r) => r.length * 0.54));
    const fontSize = Math.min(unit * 0.19, (frameW * 0.84) / maxLen, (frameH * 0.58) / rows.length);
    const w = Math.min(frameW * 0.85, maxLen * fontSize);
    const h = Math.max(fontSize * 1.1, rows.length * fontSize * 1.04);
    const left = props.align === 'left';
    const x = left ? frameW * 0.075 : (frameW - w) / 2;
    const y = (frameH - h) / 2;
    return { fontSize, box: { x, y, w, h } };
  }
  if (id === 'lowerThird') {
    const name = String(props.name ?? '');
    const fontSize = unit * 0.067;
    const w = Math.min(frameW * 0.86, Math.max(fontSize * 4, name.length * fontSize * 0.56 + unit * 0.12));
    const h = fontSize * (props.role ? 2.4 : 1.5);
    return { fontSize, box: { x: frameW * 0.07, y: frameH * 0.88 - h, w, h } };
  }
  if (id === 'counter') {
    const from = Number(props.from ?? 0);
    const to = Number(props.to ?? 1000);
    const fmt = (n: number) =>
      String(props.prefix ?? '') +
      n.toLocaleString('en-US', {
        maximumFractionDigits: Number.isInteger(from) && Number.isInteger(to) ? 0 : 2,
      }) +
      String(props.suffix ?? '');
    const longest = Math.max(1, fmt(from).length, fmt(to).length);
    const fontSize = unit * Math.min(0.24, 1.02 / longest);
    const w = Math.min(frameW * 0.9, longest * fontSize * 0.6);
    const h = fontSize * 1.3;
    return { fontSize, box: { x: (frameW - w) / 2, y: (frameH - h) / 2, w, h } };
  }
  if (id === 'quote') {
    const quote = String(props.quote ?? '');
    const rows = wrapLines(quote, frameW > frameH ? 25 : 16);
    const maxLen = Math.max(1, ...rows.map((r) => r.length * 0.48));
    const fontSize = Math.min(unit * 0.112, (frameH * 0.57) / rows.length, (frameW * 0.78) / maxLen);
    const w = Math.min(frameW * 0.8, maxLen * fontSize);
    const h = Math.max(fontSize * 1.2, rows.length * fontSize * 1.1);
    return { fontSize, box: { x: frameW * 0.1, y: (frameH - h) / 2, w, h } };
  }
  // endCard
  const headline = String(props.headline ?? '');
  const fontSize = unit * Math.min(0.13, 1.9 / Math.sqrt(Math.max(1, headline.length * 10)));
  const w = Math.min(frameW * 0.82, Math.max(fontSize * 4, headline.length * fontSize * 0.55));
  const h = fontSize * 1.4;
  return { fontSize, box: { x: (frameW - w) / 2, y: (frameH - h) / 2, w, h } };
}

/** Measure every visible text clip at `frame` in project-frame pixels. */
export function measureTextClips(project: Project, frame: number): TextClipGuide[] {
  const { width, height } = project;
  const hd = isHdFrame(width, height);
  const minHeadline = headlineMinPx(width, height);
  const clipsByTrack = new Map<string, Clip[]>();
  for (const clip of Object.values(project.clips)) {
    const list = clipsByTrack.get(clip.trackId);
    if (list) list.push(clip);
    else clipsByTrack.set(clip.trackId, [clip]);
  }

  // Camera tracks affect all ordinary clips on lower tracks. Precompute active camera transform per track index.
  const activeCameraAtTrack: (Transform | undefined)[] = project.tracks.map((track) => {
    if (track.hidden) return undefined;
    const cameras = (clipsByTrack.get(track.id) ?? [])
      .filter((c) => isCamera(c) && clipContains(c, frame))
      .sort((a, b) => a.start - b.start);
    const cam = cameras.at(-1);
    return cam ? clipTransform(cam, sourceFrameAt(cam, frame)) : undefined;
  });

  const guides: TextClipGuide[] = [];
  for (let i = 0; i < project.tracks.length; i++) {
    const track = project.tracks[i];
    if (!track || track.hidden) continue;
    const clips = (clipsByTrack.get(track.id) ?? [])
      .filter((c) => clipContains(c, frame) && !isCamera(c))
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    for (const clip of clips) {
      if (clip.kind !== 'motion') continue;
      const isTemplate = clip.component.type === 'template' && TEMPLATE_TEXT_IDS.has(clip.component.id);
      const isBuiltin = clip.component.type === 'builtin' && BUILTIN_TEXT_IDS.has(clip.component.id);
      if (!isTemplate && !isBuiltin) continue;

      const source = sourceFrameAt(clip, frame);
      const own = clipTransform(clip, source);
      const cameras = activeCameraAtTrack.slice(i + 1).filter((t): t is Transform => t !== undefined);
      const totalOpacity = cameras.reduce((o, c) => o * c.opacity, own.opacity);
      if (totalOpacity <= 0) continue;

      const props = filledProps(project, clip, source);
      const id = clip.component.id;
      let rawFontSize = 0;
      let box: GuideBox;
      let panelWidth: number | undefined;
      if (id === 'typeText') {
        const m = measureTypeText(props, width, height);
        rawFontSize = m.fontSize;
        box = m.box;
      } else if (id === 'uiPanel') {
        const m = measureUiPanel(props, width, height);
        rawFontSize = m.fontSize;
        panelWidth = m.panelWidth;
        box = m.box;
      } else if (id === 'checkbox') {
        const m = measureCheckbox(props, width, height);
        rawFontSize = m.fontSize;
        box = m.box;
      } else {
        const m = measureBuiltin(id, props, width, height);
        rawFontSize = m.fontSize;
        box = m.box;
      }

      // Apply clip transform then every enclosing camera transform (ascending track index).
      let scale = own.scale;
      box = applyBoxTransform(box, own, width, height);
      for (const cam of cameras) {
        box = applyBoxTransform(box, cam, width, height);
        scale *= cam.scale;
      }
      const fontSize = rawFontSize * scale;
      const effPanelWidth = panelWidth !== undefined ? panelWidth * scale : undefined;
      const heightPct = heightSharePct(fontSize, height);

      let warn = false;
      const advice: string[] = [];
      if (id === 'typeText') {
        const words = wordCount(props.text);
        if (words > 0 && words <= HEADLINE_MAX_WORDS && fontSize < minHeadline) {
          warn = true;
          advice.push(
            hd
              ? `promos use ${HEADLINE_RECOMMENDED_PCT} for headlines`
              : `promos use at least ${Math.ceil(minHeadline)} px (5 %) for headlines`,
          );
        }
      } else if (id === 'uiPanel') {
        if (fontSize < PANEL_MIN_FONT_SIZE) {
          warn = true;
          advice.push(`panel text is ${PANEL_FONT_RANGE} at scale 1`);
        }
        if (effPanelWidth !== undefined && effPanelWidth < PANEL_MIN_WIDTH) {
          warn = true;
          advice.push(`panels are ${PANEL_WIDTH_RANGE} wide`);
        }
      }

      const widthNote = effPanelWidth !== undefined ? ` (${fmtPx(effPanelWidth)} px wide)` : '';
      const suffix = advice.length > 0 ? `; ${advice.join('; ')}` : '';
      const summary = `${id} ${clip.id}: ${fmtPx(fontSize)} px = ${fmtPct(heightPct)} % of height${widthNote}${suffix}`;
      const label = `${id} ${clip.id}: ${fmtPx(fontSize)}px (${fmtPct(heightPct)}%)`;
      guides.push({ clipId: clip.id, kind: id, fontSize, heightPct, box, label, summary, warn });
    }
  }
  return guides;
}

/** Short multi-line summary returned in `frame_preview` when `guides: true`. */
export function formatGuidesSummary(
  guides: readonly TextClipGuide[],
  project: Pick<Project, 'width' | 'height'>,
  frame: number,
): string {
  if (guides.length === 0) {
    return `No visible text clips at frame ${frame} (${project.width}x${project.height}).`;
  }
  return guides.map((g) => g.summary).join('\n');
}

export { IDENTITY };
