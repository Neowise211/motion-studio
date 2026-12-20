// Trusted rendering shared by the web Player and the export bundle. Owners: lane E (composition, player, render)
// and lane F (built-in templates under src/builtins/). Generated scenes: lane G (src/generated/).
import type { BuiltinId, Fields, Project, TemplateManifest } from '@motion-studio/core';
import type { ComponentType } from 'react';

/** Props every built-in motion component receives. `frame` is the SOURCE frame (unified clock). */
export type MotionComponentProps = {
  frame: number;
  duration: number;
  fps: number;
  width: number;
  height: number;
  props: Record<string, string | number | boolean>;
  /** Asset id -> loadable URL, for `image` fields. Unknown or empty ids resolve to undefined. */
  assetUrls?: Record<string, string>;
};

export type BuiltinDefinition = {
  id: BuiltinId;
  name: string;
  description: string;
  fields: Fields;
  /** Default length in frames when added to the timeline. */
  defaultDurationInFrames: number;
  component: ComponentType<MotionComponentProps>;
};

/** A template of the extensible library: its manifest plus the trusted React component. */
export type TemplateDefinition = TemplateManifest & { component: ComponentType<MotionComponentProps> };

/** Input props of the `Timeline` composition, in the Player and in renderMedia. */
export type TimelineInputProps = {
  project: Project;
  /** Asset id -> URL the page can load (blob/loopback URL in the editor, signed loopback URL in export). */
  assetUrls: Record<string, string>;
};

export const TIMELINE_COMPOSITION_ID = 'Timeline';

export { BUILTINS } from './builtins';
export * from './designTokens';
export * from './spring';
export { TimelineComposition, timelineMetadata } from './TimelineComposition';
export { TEMPLATES } from './templates';
