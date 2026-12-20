import type { Fields, Props } from '../fields';

/**
 * A worked example shown to agents in the catalog (`components_list`) and the agent guide. `props` is a partial
 * patch over the defaults; the catalog test checks that it validates against the template's fields.
 */
export type TemplateExample = {
  /** What the example shows, e.g. 'Typed headline with a highlighted word'. */
  title: string;
  props: Props;
  /** Suggested clip length in frames at 30 fps; defaults to the manifest's `defaultDurationInFrames`. */
  durationInFrames?: number;
};

/**
 * Manifest of a trusted template in the extensible library. Same shape as a built-in manifest, but the id is any
 * `TemplateIdSchema` string and the set may grow without touching the five locked built-ins.
 */
export type TemplateManifest = {
  id: string;
  name: string;
  /** One or two sentences for people and agents: what it draws and how it animates. */
  description: string;
  /** Library section, e.g. 'Text', 'Shapes', 'Interface', 'Image'. */
  category: string;
  fields: Fields;
  defaultDurationInFrames: number;
  /** Search words for the library and agents, e.g. ['glitch', 'shimmer']. */
  tags?: string[];
  /** 1-3 small examples; every new template ships at least one. */
  examples?: TemplateExample[];
};
