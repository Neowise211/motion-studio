import type { Fields } from '../fields';

/**
 * Manifest of a trusted template in the extensible library. Same shape as a built-in manifest, but the id is any
 * `TemplateIdSchema` string and the set may grow without touching the five locked built-ins.
 */
export type TemplateManifest = {
  id: string;
  name: string;
  description: string;
  /** Library section, e.g. 'Text', 'Shapes', 'Interface', 'Image'. */
  category: string;
  fields: Fields;
  defaultDurationInFrames: number;
};
