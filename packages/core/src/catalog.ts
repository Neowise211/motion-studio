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

const text = (def: string, label: string, description: string, maxLength = 120) =>
  ({ type: 'text', default: def, label, description, maxLength, multiline: false }) as const;
const color = (def: string, label: string, description: string) =>
  ({ type: 'color', default: def, label, description }) as const;

export const BUILTIN_CATALOG: Record<BuiltinId, BuiltinManifest> = {
  title: {
    id: 'title',
    name: 'Title',
    description: 'Large animated headline with an optional subtitle; letters rise in with a stagger.',
    defaultDurationInFrames: 90,
    fields: {
      text: text('Your headline', 'Text', 'The headline shown in large letters.'),
      subtitle: text('', 'Subtitle', 'Smaller line under the headline; leave empty for none.'),
      color: color('#ffffff', 'Text colour', 'Colour of the headline and subtitle.'),
      background: color('#101014', 'Background', 'Fill colour behind the text.'),
      align: {
        type: 'enum',
        values: ['center', 'left'],
        default: 'center',
        label: 'Align',
        description: 'Place the text in the centre or on the left edge.',
      },
    },
  },
  lowerThird: {
    id: 'lowerThird',
    name: 'Lower third',
    description: 'Name and role bar that slides in at the bottom; transparent background.',
    defaultDurationInFrames: 120,
    fields: {
      name: text('Ada Lovelace', 'Name', 'Person or title shown in the bar, in bold.', 60),
      role: text('Founder', 'Role', 'Smaller line under the name, such as a job title.', 80),
      accent: color('#6d8dff', 'Accent', 'Colour of the bar that slides in.'),
      color: color('#ffffff', 'Text colour', 'Colour of the name and role.'),
    },
  },
  counter: {
    id: 'counter',
    name: 'Counter',
    description: 'A number that counts from one value to another, with a label.',
    defaultDurationInFrames: 75,
    fields: {
      from: {
        type: 'number',
        min: -1_000_000_000,
        max: 1_000_000_000,
        default: 0,
        label: 'From',
        description: 'Number shown on the first frame.',
      },
      to: {
        type: 'number',
        min: -1_000_000_000,
        max: 1_000_000_000,
        default: 1000,
        label: 'To',
        description: 'Number reached on the last frame.',
      },
      prefix: text('', 'Prefix', 'Characters before the number, such as a currency sign.', 8),
      suffix: text('+', 'Suffix', 'Characters after the number, such as + or %.', 8),
      label: text('users', 'Label', 'Short caption under the number.', 60),
      color: color('#ffffff', 'Colour', 'Colour of the number and label.'),
      background: color('#101014', 'Background', 'Fill colour behind the counter.'),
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
        description: 'The quotation text; it fades in line by line.',
        maxLength: 280,
        multiline: true,
      },
      author: text('Someone wise', 'Author', 'Who said it, shown under the quote.', 60),
      color: color('#ffffff', 'Text colour', 'Colour of the quote and author.'),
      background: color('#1a1530', 'Background', 'Fill colour behind the quote.'),
    },
  },
  endCard: {
    id: 'endCard',
    name: 'End card',
    description: 'Closing card with a call to action and a URL or handle.',
    defaultDurationInFrames: 90,
    fields: {
      headline: text('Thanks for watching', 'Headline', 'Closing line shown in large letters.'),
      cta: text(
        'Try it free',
        'Call to action',
        'Short button-style prompt telling viewers what to do next.',
        40,
      ),
      url: text(
        'example.com',
        'URL or handle',
        'Web address or social handle shown under the call to action.',
        60,
      ),
      accent: color('#6d8dff', 'Accent', 'Colour of the call-to-action button.'),
      background: color('#101014', 'Background', 'Fill colour behind the card.'),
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
