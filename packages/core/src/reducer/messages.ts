// Agent-readable error messages for props and component references. Codes stay the same; only text improves.
import type { Fields, Props } from '../fields';
import { schemaFor } from '../fields';

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j] ?? 0;
      row[j] = Math.min(old + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = old;
    }
  }
  return row[b.length] ?? 0;
}

/** Up to `limit` candidates closest to `name` (case-insensitive, substring or small edit distance). */
export function closeMatches(name: string, candidates: readonly string[], limit = 3): string[] {
  const n = name.toLowerCase();
  return candidates
    .map((c) => {
      const l = c.toLowerCase();
      const d = l.includes(n) || n.includes(l) ? 0 : distance(n, l);
      return { c, d };
    })
    .filter(({ d }) => d <= Math.max(2, Math.floor(n.length / 3)))
    .sort((a, b) => a.d - b.d || a.c.localeCompare(b.c))
    .slice(0, limit)
    .map(({ c }) => c);
}

function allowed(field: Fields[string]): string {
  switch (field.type) {
    case 'number':
      return `a number from ${field.min} to ${field.max}`;
    case 'enum':
      return `one of ${field.values.map((v) => `"${v}"`).join(', ')}`;
    case 'text':
      return `text of at most ${field.maxLength} characters`;
    case 'color':
      return 'a color like "#rrggbb" (6 hex digits)';
    case 'boolean':
      return 'true or false';
    case 'image':
      return 'an image asset id or ""';
  }
}
const show = (v: unknown) => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 59)}…` : s;
};

/** Describe why `props` do not satisfy `fields`: names the clip, field, given value and what is allowed. */
export function describePropsError(clipId: string, fields: Fields, props: Props): string {
  const parsed = schemaFor(fields).safeParse(props);
  if (parsed.success) return `Clip ${clipId}: props are not valid for the component fields.`;
  const names = Object.keys(fields);
  const parts: string[] = [];
  for (const issue of parsed.error.issues.slice(0, 4)) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        const near = closeMatches(key, names);
        parts.push(
          `unknown prop "${key}"${near.length ? ` (did you mean ${near.map((n) => `"${n}"`).join(' or ')}?)` : ''}`,
        );
      }
      continue;
    }
    const key = String(issue.path[0] ?? '');
    const field = fields[key];
    if (!field) {
      parts.push(`invalid props: ${issue.message}`);
      continue;
    }
    parts.push(
      `prop "${key}" got ${show(props[key])} but must be ${allowed(field)}${field.label ? ` (${field.label})` : ''}`,
    );
  }
  const more = parsed.error.issues.length - 4;
  const known = parts.some((p) => p.startsWith('unknown prop')) ? ` Known props: ${names.join(', ')}.` : '';
  return `Clip ${clipId}: ${parts.join('; ')}${more > 0 ? `; and ${more} more` : ''}.${known}`;
}

/** Message for a component reference that does not exist, listing close matches. */
export function describeUnknownComponent(
  clipId: string,
  ref: { type: string; id: string },
  known: readonly string[],
): string {
  const near = closeMatches(ref.id, known, 5);
  const tail = near.length
    ? ` Close matches: ${near.join(', ')}.`
    : ref.type === 'generated'
      ? ' Define it first with motion.define.'
      : ' Call catalog_search to list template ids.';
  return `Clip ${clipId}: no ${ref.type} component "${ref.id}".${tail}`;
}
