// `catalog_search`: discover templates, transitions, channels and easings from the manifests, never from a hand-kept
// list. Everything here is derived from core (TEMPLATE_CATALOG, BUILTIN_CATALOG, TransitionSchema, EasingSchema,
// ChannelSchema), so new templates and options appear automatically. Owner: lane FX10.
import {
  BUILTIN_CATALOG,
  CHANNEL_DEFAULTS,
  ChannelSchema,
  closeMatches,
  EasingSchema,
  type Field,
  type Fields,
  TEMPLATE_CATALOG,
  TransitionOptionsSchema,
  TransitionSchema,
} from '@motion-studio/core';
import { z } from 'zod';

export type CatalogSearchInput = {
  projectId: string;
  query?: string | undefined;
  category?: string | undefined;
  ids?: string[] | undefined;
  offset?: number | undefined;
};

type Entry = {
  id: string;
  ref: 'builtin' | 'template';
  name: string;
  category: string;
  tags: string[];
  description: string;
  defaultDurationInFrames: number;
  fields: Fields;
  examples: { title: string; props: Record<string, string | number | boolean>; durationInFrames?: number }[];
};

export const MAX_CATALOG_BYTES = 20 * 1024;

function entries(): Entry[] {
  return [
    ...Object.values(BUILTIN_CATALOG).map((b) => ({
      id: b.id,
      ref: 'builtin' as const,
      name: b.name,
      category: 'Built-in',
      tags: [] as string[],
      description: b.description,
      defaultDurationInFrames: b.defaultDurationInFrames,
      fields: b.fields,
      examples: [],
    })),
    ...Object.values(TEMPLATE_CATALOG).map((t) => ({
      id: t.id,
      ref: 'template' as const,
      name: t.name,
      category: t.category,
      tags: t.tags ?? [],
      description: t.description,
      defaultDurationInFrames: t.defaultDurationInFrames,
      fields: t.fields,
      examples: t.examples ?? [],
    })),
  ];
}

function fieldSpec(field: Field) {
  const spec: Record<string, unknown> = { type: field.type };
  if (field.label) spec.label = field.label;
  if (field.description) spec.description = field.description;
  spec.default = field.default;
  if (field.type === 'number') {
    spec.min = field.min;
    spec.max = field.max;
    if (field.step !== undefined) spec.step = field.step;
  }
  if (field.type === 'enum') spec.values = field.values;
  if (field.type === 'text') spec.maxLength = field.maxLength;
  return spec;
}

function score(entry: Entry, tokens: string[]): number {
  if (!tokens.length) return 1;
  const id = entry.id.toLowerCase();
  const name = entry.name.toLowerCase();
  const tags = entry.tags.map((t) => t.toLowerCase());
  const category = entry.category.toLowerCase();
  const description = entry.description.toLowerCase();
  const fieldText = Object.entries(entry.fields)
    .map(([k, f]) => `${k} ${f.label ?? ''} ${f.description ?? ''}`)
    .join(' ')
    .toLowerCase();
  const exampleText = entry.examples
    .map((e) => e.title)
    .join(' ')
    .toLowerCase();
  let total = 0;
  for (const t of tokens) {
    let s = 0;
    if (id === t) s += 20;
    else if (id.includes(t)) s += 8;
    if (name.includes(t)) s += 6;
    if (tags.some((x) => x === t)) s += 6;
    else if (tags.some((x) => x.includes(t))) s += 3;
    if (category.includes(t)) s += 3;
    if (description.includes(t)) s += 2;
    if (exampleText.includes(t)) s += 2;
    if (fieldText.includes(t)) s += 1;
    if (!s) return 0; // every word must match somewhere
    total += s;
  }
  return total;
}

function example(entry: Entry, ex: Entry['examples'][number]) {
  const length = ex.durationInFrames ?? entry.defaultDurationInFrames;
  return {
    title: ex.title,
    command: {
      op: 'clip.add',
      clip: {
        id: 'clip_<uuid>',
        trackId: '<overlay track id>',
        kind: 'motion',
        start: 0,
        length,
        designDurationInFrames: length,
        component: { type: entry.ref, id: entry.id },
        props: ex.props,
      },
    },
  };
}

function compact(e: Entry) {
  return {
    id: e.id,
    component: { type: e.ref, id: e.id },
    name: e.name,
    category: e.category,
    tags: e.tags,
    description: e.description,
    defaultDurationInFrames: e.defaultDurationInFrames,
  };
}
function full(e: Entry) {
  return {
    ...compact(e),
    fields: Object.fromEntries(Object.entries(e.fields).map(([k, f]) => [k, fieldSpec(f)])),
    examples: e.examples.map((x) => example(e, x)),
  };
}

/** Transition kinds and options, read from `TransitionSchema` so new kinds and options show up on their own. */
export function transitionReference() {
  const shape = TransitionSchema.shape as Record<string, { options?: unknown }>;
  const kinds = (shape.kind?.options as string[] | undefined) ?? [];
  const base = new Set(['id', 'left', 'right', 'frames', 'kind', 'options']);
  const extra = Object.keys(shape).filter((k) => !base.has(k));
  // `options` is an optional object; describe each of its keys (type, allowed values, range).
  const json = z.toJSONSchema(TransitionOptionsSchema, { io: 'input' }) as {
    properties?: Record<
      string,
      { type?: string; enum?: string[]; minimum?: number; maximum?: number; pattern?: string }
    >;
  };
  const options = Object.fromEntries(
    Object.entries(json.properties ?? {}).map(([key, p]) => {
      const spec: Record<string, unknown> = { type: p.type };
      if (p.enum) spec.values = p.enum;
      if (p.minimum !== undefined) spec.min = p.minimum;
      if (p.maximum !== undefined) spec.max = p.maximum;
      if (p.pattern) spec.format = 'hex colour like #rrggbb';
      return [key, spec];
    }),
  );
  for (const k of extra) options[k] = { type: 'see schema' };
  return {
    kinds,
    options: Object.keys(options).length ? options : 'none yet',
    usage:
      'transition.set {transition:{id:"trn_<uuid>",left:<clipId>,right:<clipId>,frames:N>=2,kind,options?:{...}}}. Every option is optional. The two clips must be adjacent on one track and overlap by exactly N frames.',
  };
}

export function easingReference() {
  const named: string[] = [];
  for (const option of EasingSchema.options) {
    const values = (option as { options?: unknown }).options;
    if (Array.isArray(values)) named.push(...(values as string[]));
  }
  return { names: named, bezier: '{bezier:[x1,y1,x2,y2]} cubic-bezier control points' };
}

export function referenceBlock() {
  return {
    transitions: transitionReference(),
    keyframeChannels: Object.fromEntries(
      ChannelSchema.options.map((c) => [c, `default ${CHANNEL_DEFAULTS[c]}`]),
    ),
    keyframes:
      'key.set sets keys on a clip channel: {at: SOURCE frame (clip.in + frames from clip start), value, ease}. x/y are px from centre, rotate degrees, scale and opacity multipliers. The ease on a key shapes the move to the next key.',
    easings: easingReference(),
    rules: [
      'All frames are integers at 30 fps (1 s = 30 frames).',
      'Clips on one track must not overlap unless a transition declares the overlap.',
      'Motion clips go on video or overlay tracks. Put motion on an unlocked overlay above the layer it moves; camera clips sit above the layers they move.',
      'A transition needs the two clips to overlap by exactly its frames.',
      'length must fit in designDurationInFrames (set both to the clip length for new clips).',
      'Props are partial: unspecified props use defaults, unknown or out-of-range props are rejected with the field name.',
      'Image props take an image asset id of this project.',
    ],
    generatedScenes:
      'Last resort. motion.define: new cmp_<uuid>, name, fields as data, TSX source under 32 KiB, default export Scene({frame,duration,props}); only imports from remotion; no timers, network, randomness or browser APIs; animate from frame alone.',
  };
}

export type CatalogSearchResult = {
  query: string | null;
  category: string | null;
  categories: Record<string, number>;
  total: number;
  matched: number;
  /** 'full' shows fields and examples; 'compact' only the summary. Ask again with `ids` for details. */
  detail: 'full' | 'compact';
  templates: ReturnType<typeof compact>[] | ReturnType<typeof full>[];
  nextOffset: number | null;
  missing?: { id: string; didYouMean: string[] }[];
  reference: ReturnType<typeof referenceBlock>;
};

const FULL_BELOW = 4;
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).byteLength;

export function catalogSearch(input: CatalogSearchInput): CatalogSearchResult {
  const all = entries();
  const categories: Record<string, number> = {};
  for (const e of all) categories[e.category] = (categories[e.category] ?? 0) + 1;
  const missing: NonNullable<CatalogSearchResult['missing']> = [];
  let matched: Entry[];
  if (input.ids?.length) {
    matched = [];
    for (const id of input.ids) {
      const hit = all.find((e) => e.id === id);
      if (hit) matched.push(hit);
      else
        missing.push({
          id,
          didYouMean: closeMatches(
            id,
            all.map((e) => e.id),
            5,
          ),
        });
    }
  } else {
    const tokens = (input.query ?? '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const category = input.category?.toLowerCase();
    matched = all
      .filter((e) => !category || e.category.toLowerCase() === category)
      .map((e) => ({ e, s: score(e, tokens) }))
      .filter(({ s }) => s > 0)
      .sort((a, b) => b.s - a.s || a.e.id.localeCompare(b.e.id))
      .map(({ e }) => e);
  }
  const detail = input.ids?.length || matched.length < FULL_BELOW ? 'full' : 'compact';
  const render = detail === 'full' ? full : compact;
  const reference = referenceBlock();
  const result: CatalogSearchResult = {
    query: input.query ?? null,
    category: input.category ?? null,
    categories,
    total: all.length,
    matched: matched.length,
    detail,
    templates: [],
    nextOffset: null,
    reference,
  };
  if (missing.length) result.missing = missing;
  let used = bytes(result) + 64;
  const offset = input.offset ?? 0;
  const out: unknown[] = [];
  for (let i = offset; i < matched.length; i++) {
    const item = render(matched[i] as Entry);
    const size = bytes(item) + 1;
    if (used + size > MAX_CATALOG_BYTES && out.length) {
      result.nextOffset = i;
      break;
    }
    used += size;
    out.push(item);
  }
  result.templates = out as CatalogSearchResult['templates'];
  return result;
}
