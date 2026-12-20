// React components of the extensible template library. Manifests (ids, fields) live in
// packages/core/src/templates/; each entry here must use exactly the manifest's id and fields. Owner: lane F.
import { TEMPLATE_CATALOG } from '@motion-studio/core';
import type { ComponentType } from 'react';
import type { MotionComponentProps, TemplateDefinition } from '../index';
import { Background } from './Background';

function define(id: string, component: ComponentType<MotionComponentProps>): TemplateDefinition {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`No template manifest for ${id}`);
  return { ...manifest, component };
}

export const TEMPLATES: Record<string, TemplateDefinition> = Object.freeze({
  background: define('background', Background),
});
