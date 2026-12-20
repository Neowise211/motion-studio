// Field manifests of the five built-in motion templates. The reducer validates `clip.props` against these, the
// inspector renders them, and agents read them through `components_list`. The React components live in
// packages/motion/src/builtins/ and must use exactly these ids and fields. Owner: lane F (templates).
import type { Fields } from './fields';
import type { BuiltinId, ComponentRef, Project } from './model';
import { TEMPLATE_CATALOG } from './templates';

export type BuiltinManifest = {
  id: BuiltinId;
  name: string;
  description: string;
  fields: Fields;
  defaultDurationInFrames: number;
};

const text = (def: string, label: string, maxLength = 120) =>
  ({ type: 'text', default: def, label, maxLength, multiline: false }) as const;
const color = (def: string, label: string) => ({ type: 'color', default: def, label }) as const;

export const BUILTIN_CATALOG: Record<BuiltinId, BuiltinManifest> = {
  title: {
    id: 'title',
    name: 'Title',
    description: 'Large animated headline with an optional subtitle; letters rise in with a stagger.',
    defaultDurationInFrames: 90,
    fields: {
      text: text('Your headline', 'Text'),
      subtitle: text('', 'Subtitle'),
      color: color('#ffffff', 'Text colour'),
      background: color('#101014', 'Background'),
      align: { type: 'enum', values: ['center', 'left'], default: 'center', label: 'Align' },
    },
  },
  lowerThird: {
    id: 'lowerThird',
    name: 'Lower third',
    description: 'Name and role bar that slides in at the bottom; transparent background.',
    defaultDurationInFrames: 120,
    fields: {
      name: text('Ada Lovelace', 'Name', 60),
      role: text('Founder', 'Role', 80),
      accent: color('#6d8dff', 'Accent'),
      color: color('#ffffff', 'Text colour'),
    },
  },
  counter: {
    id: 'counter',
    name: 'Counter',
    description: 'A number that counts from one value to another, with a label.',
    defaultDurationInFrames: 75,
    fields: {
      from: { type: 'number', min: -1_000_000_000, max: 1_000_000_000, default: 0, label: 'From' },
      to: { type: 'number', min: -1_000_000_000, max: 1_000_000_000, default: 1000, label: 'To' },
      prefix: text('', 'Prefix', 8),
      suffix: text('+', 'Suffix', 8),
      label: text('users', 'Label', 60),
      color: color('#ffffff', 'Colour'),
      background: color('#101014', 'Background'),
    },
  },
  quote: {
    id: 'quote',
    name: 'Quote',
    description: 'A quotation with attribution that fades in line by line.',
    defaultDurationInFrames: 120,
    fields: {
      quote: {
        type: 'text',
        default: 'Make it simple, but significant.',
        label: 'Quote',
        maxLength: 280,
        multiline: true,
      },
      author: text('Someone wise', 'Author', 60),
      color: color('#ffffff', 'Text colour'),
      background: color('#1a1530', 'Background'),
    },
  },
  endCard: {
    id: 'endCard',
    name: 'End card',
    description: 'Closing card with a call to action and a URL or handle.',
    defaultDurationInFrames: 90,
    fields: {
      headline: text('Thanks for watching', 'Headline'),
      cta: text('Try it free', 'Call to action', 40),
      url: text('example.com', 'URL or handle', 60),
      accent: color('#6d8dff', 'Accent'),
      background: color('#101014', 'Background'),
    },
  },
};

/** Fields of the component a motion clip refers to, or undefined if it does not exist. */
export function fieldsFor(project: Pick<Project, 'components'>, ref: ComponentRef): Fields | undefined {
  if (ref.type === 'builtin') return BUILTIN_CATALOG[ref.id]?.fields;
  if (ref.type === 'template')
    return Object.hasOwn(TEMPLATE_CATALOG, ref.id) ? TEMPLATE_CATALOG[ref.id]?.fields : undefined;
  return project.components[ref.id]?.fields;
}

/** Display name of the component a motion clip refers to, or undefined if it does not exist. */
export function componentName(project: Pick<Project, 'components'>, ref: ComponentRef): string | undefined {
  if (ref.type === 'builtin') return BUILTIN_CATALOG[ref.id]?.name;
  if (ref.type === 'template')
    return Object.hasOwn(TEMPLATE_CATALOG, ref.id) ? TEMPLATE_CATALOG[ref.id]?.name : undefined;
  return project.components[ref.id]?.name;
}
