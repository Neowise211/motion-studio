// Soft layout hints for a successful `edit_propose`: computed from the proposed project for the clips the batch adds
// or changes. They never block a proposal; agents are told to consider them (tool description, docs/agent-guide.md).
import { fieldsFor, type Project } from '@motion-studio/core';

export const MAX_HINTS = 10;
export const HEADLINE_MAX_WORDS = 6;
export const HEADLINE_MIN_HD = 72;
export const HEADLINE_MIN_RATIO = 0.05;
export const HEADLINE_RANGE_HD = '90-110 px';
export const HEADLINE_RECOMMENDED_PCT = '8-10 %';
export const PANEL_MIN_FONT_SIZE = 28;
export const PANEL_FONT_RANGE = '30-40 px';
export const PANEL_MIN_WIDTH = 600;
export const PANEL_WIDTH_RANGE = '900-1400 px';

const RAW_ASSET_ID = /(?<!@img:)\bast_[\w-]+/;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function isHdFrame(width: number, height: number) {
  return width === 1920 && height === 1080;
}

export function headlineMinPx(width: number, height: number) {
  return isHdFrame(width, height) ? HEADLINE_MIN_HD : height * HEADLINE_MIN_RATIO;
}

export function wordCount(text: unknown) {
  return typeof text === 'string' ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

export function heightSharePct(px: number, frameHeight: number) {
  return frameHeight > 0 ? (px / frameHeight) * 100 : 0;
}

export function layoutHints(project: Project, changedIds: readonly string[]): string[] {
  const hints: string[] = [];
  const { width, height } = project;
  const hd = isHdFrame(width, height);
  const size = `${width}x${height}`;
  for (const id of changedIds) {
    const clip = project.clips[id];
    if (clip?.kind !== 'motion' || clip.component.type !== 'template') continue;
    const template = clip.component.id;
    const props = clip.props as Record<string, unknown>;
    if (template === 'typeText') {
      const fontSize = num(props.fontSize);
      const words = wordCount(props.text);
      const min = headlineMinPx(width, height);
      if (fontSize !== undefined && words > 0 && words <= HEADLINE_MAX_WORDS && fontSize < min)
        hints.push(
          `Headline at ${fontSize} px reads small on ${size}; promos use ${
            hd ? HEADLINE_RANGE_HD : `at least ${Math.ceil(min)} px (5% of the frame height)`
          } (clip ${id}).`,
        );
    }
    if (template === 'uiPanel') {
      const scale = num(props.scale) ?? 1;
      const fontSize = num(props.fontSize);
      const panelWidth = num(props.width);
      if (scale === 1 && fontSize !== undefined && fontSize < PANEL_MIN_FONT_SIZE)
        hints.push(
          `Panel text at ${fontSize} px reads small; panel text is ${PANEL_FONT_RANGE} at scale 1 (clip ${id}).`,
        );
      if (scale === 1 && panelWidth !== undefined && panelWidth < PANEL_MIN_WIDTH)
        hints.push(
          `Panel ${panelWidth} px wide is narrow on ${size}; panels are ${PANEL_WIDTH_RANGE} wide (clip ${id}).`,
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
