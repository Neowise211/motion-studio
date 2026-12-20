// Soft layout hints for a successful `edit_propose`: computed from the proposed project for the clips the batch adds
// or changes. They never block a proposal; agents are told to consider them (tool description, docs/agent-guide.md).
import { fieldsFor, type Project } from '@motion-studio/core';

export const MAX_HINTS = 10;
const RAW_ASSET_ID = /(?<!@img:)\bast_[\w-]+/;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function layoutHints(project: Project, changedIds: readonly string[]): string[] {
  const hints: string[] = [];
  const { width, height } = project;
  const hd = width === 1920 && height === 1080;
  const size = `${width}x${height}`;
  for (const id of changedIds) {
    const clip = project.clips[id];
    if (clip?.kind !== 'motion' || clip.component.type !== 'template') continue;
    const template = clip.component.id;
    const props = clip.props as Record<string, unknown>;
    if (template === 'typeText') {
      const fontSize = num(props.fontSize);
      const words =
        typeof props.text === 'string' ? props.text.trim().split(/\s+/).filter(Boolean).length : 0;
      const min = hd ? 72 : height * 0.05;
      if (fontSize !== undefined && words > 0 && words <= 6 && fontSize < min)
        hints.push(
          `Headline at ${fontSize} px reads small on ${size}; promos use ${
            hd ? '90-110 px' : `at least ${Math.ceil(min)} px (5% of the frame height)`
          } (clip ${id}).`,
        );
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
