// biome-ignore-all lint/suspicious/noAssignInExpressions: regex-match chains read best as `if ((m = re.exec(x)))`.
// Parser of the small line-based markup used by the uiPanel template. Pure: no React, no DOM, never throws.
// Unknown syntax becomes a plain text row. Full syntax: docs/ui-markup.md.
import { isIconName } from './icons';

export const MAX_ROWS = 60;

export type SpanStyle = { bold: boolean; muted: boolean };
export type Span =
  | ({ t: 'text'; text: string } & SpanStyle)
  | ({ t: 'icon'; name: string } & SpanStyle)
  | ({ t: 'mention'; text: string } & SpanStyle)
  | ({ t: 'avatar'; avatar: Avatar } & SpanStyle);

export type Avatar = { kind: 'color'; index: number } | { kind: 'img'; assetId: string };
export type ButtonKind = 'default' | 'primary' | 'danger';
export type BarItem =
  | { kind: 'button'; label: string; style: ButtonKind }
  | { kind: 'toolbar'; items: Array<string | '|'> }
  | { kind: 'pill'; label: string; chevron: boolean };

export type Row =
  | { kind: 'spacer' }
  | { kind: 'heading'; level: 1 | 2; spans: Span[] }
  | { kind: 'text'; spans: Span[]; actions?: BarItem[] }
  | { kind: 'message'; avatar: Avatar; header: Span[]; body: Span[] }
  | { kind: 'task'; checked: boolean; spans: Span[] }
  | { kind: 'list'; spans: Span[] }
  | { kind: 'menu'; highlighted: boolean; spans: Span[] }
  | { kind: 'bar'; items: BarItem[] }
  | { kind: 'divider'; label: string }
  | { kind: 'card'; icon: string; title: Span[]; subtitle: Span[] };

const NONE: SpanStyle = { bold: false, muted: false };
const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);

/** An internal asset id must never be shown as text: it becomes an image avatar (placeholder when unresolved). */
const RAW_ID = /^ast_[\w-]+/;
/** Internal id tokens (also behind `@`, `@img:`, `@avatar:`): never visible text, whatever syntax carried them. */
const ID_TOKEN =
  /(?<![\p{L}\p{N}_])(?:@(?:img:|avatar:)?)?(?:ast|clip|cmp|prj|trk|req|prop|mrk|trn)_[A-Za-z0-9-]+/gu;
export const hasIdToken = (text: string) => new RegExp(ID_TOKEN.source, 'u').test(text);
/** Removes id tokens and collapses the whitespace they leave behind. */
export function stripIds(text: string): string {
  if (!hasIdToken(text)) return text;
  return text
    .replace(ID_TOKEN, '')
    .replace(/ {2,}/g, ' ')
    .replace(/\( *\)/g, '')
    .replace(/ +([.,;:!?])/g, '$1');
}

/** Inline syntax: `**bold**`, `~muted~`, `:iconName:`, `@Mention`, `@img:<id>`, `@avatar:<n>`. Unmatched markers stay literal. */
export function parseInline(src: string, style: SpanStyle = NONE, depth = 0): Span[] {
  const out: Span[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push({ t: 'text', text: buf, ...style });
    buf = '';
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i] as string;
    if (depth < 4 && ch === '*' && src[i + 1] === '*') {
      const j = src.indexOf('**', i + 2);
      if (j > i + 2) {
        flush();
        out.push(...parseInline(src.slice(i + 2, j), { ...style, bold: true }, depth + 1));
        i = j + 2;
        continue;
      }
    }
    if (depth < 4 && ch === '~') {
      const j = src.indexOf('~', i + 1);
      if (j > i + 1) {
        flush();
        out.push(...parseInline(src.slice(i + 1, j), { ...style, muted: true }, depth + 1));
        i = j + 1;
        continue;
      }
    }
    if (ch === ':') {
      const m = /^:([A-Za-z]+):/.exec(src.slice(i, i + 24));
      if (m && isIconName(m[1] as string)) {
        flush();
        out.push({ t: 'icon', name: m[1] as string, ...style });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '@' && !isWord(src[i - 1])) {
      const tok = /^@(?:(avatar|img):)?([\w-]+)/.exec(src.slice(i, i + 96));
      const kind = tok?.[1] ?? (tok && RAW_ID.test(tok[2] as string) ? 'img' : undefined);
      if (tok && kind) {
        flush();
        out.push({ t: 'avatar', avatar: toAvatar(kind, tok[2] as string), ...style });
        i += tok[0].length;
        continue;
      }
    }
    if (!isWord(src[i - 1]) && (ch === 'a' || ch === 'A')) {
      const raw = RAW_ID.exec(src.slice(i, i + 96));
      if (raw) {
        flush();
        out.push({ t: 'avatar', avatar: { kind: 'img', assetId: raw[0] }, ...style });
        i += raw[0].length;
        continue;
      }
    }
    if (ch === '@' && !isWord(src[i - 1])) {
      const m = /^@([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/u.exec(src.slice(i, i + 64));
      if (m) {
        const name = (m[1] as string).replace(/[.-]+$/, '');
        flush();
        out.push({ t: 'mention', text: `@${name}`, ...style });
        i += 1 + name.length;
        continue;
      }
    }
    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

function toAvatar(kind: string, id: string): Avatar {
  return kind === 'img'
    ? { kind: 'img', assetId: id }
    : { kind: 'color', index: Number.parseInt(id, 10) || 0 };
}

/** The plain text of spans (icons count as nothing), e.g. for an avatar initial. */
export function spansText(spans: Span[]): string {
  return spans.map((s) => (s.t === 'icon' || s.t === 'avatar' ? '' : s.text)).join('');
}

function parseButton(inner: string): BarItem {
  const label = inner.trim();
  const primary = /^\*(.+)\*$/.exec(label);
  if (primary) return { kind: 'button', label: (primary[1] as string).trim(), style: 'primary' };
  const danger = /^!(.+)!$/.exec(label);
  if (danger) return { kind: 'button', label: (danger[1] as string).trim(), style: 'danger' };
  return { kind: 'button', label, style: 'default' };
}

function parseToolbar(inner: string): BarItem | null {
  const items: Array<string | '|'> = [];
  for (const token of inner.split(/\s+/).filter(Boolean)) {
    if (token === '|') items.push('|');
    else if (isIconName(token)) items.push(token);
    else return null;
  }
  return items.length > 0 ? { kind: 'toolbar', items } : null;
}

/** A line made only of `(Button)`, `{icon icon | icon}` and `[[Pill v]]` groups, or null when anything else is in it. */
function parseBar(line: string): BarItem[] | null {
  const items: BarItem[] = [];
  let rest = line.trim();
  while (rest) {
    let m: RegExpExecArray | null;
    if ((m = /^\(([^()]+)\)/.exec(rest))) {
      if (hasIdToken(m[1] as string)) return null;
      items.push(parseButton(m[1] as string));
    } else if ((m = /^\{([^{}]*)\}/.exec(rest))) {
      const toolbar = parseToolbar(m[1] as string);
      if (!toolbar) return null;
      items.push(toolbar);
    } else if ((m = /^\[\[([^[\]]+)\]\]/.exec(rest))) {
      const text = (m[1] as string).trim();
      if (hasIdToken(text)) return null;
      const chevron = /(^|\s)v$/.test(text);
      items.push({ kind: 'pill', label: chevron ? text.replace(/\s*v$/, '') : text, chevron });
    } else return null;
    rest = rest.slice(m[0].length).trimStart();
  }
  return items.length > 0 ? items : null;
}

/** `Some text (Cancel) (*Start*)` or `**Title** {minus plus}`: text followed by buttons/icon groups/pills at the end. */
function splitTrailingBar(line: string): { text: string; items: BarItem[] } | null {
  for (let at = 1; at < line.length; at += 1) {
    if (!/\s/.test(line[at - 1] as string) || !'({['.includes(line[at] as string)) continue;
    const items = parseBar(line.slice(at));
    if (items) return { text: line.slice(0, at).trimEnd(), items };
  }
  return null;
}

function trimSpans(spans: Span[]): Span[] {
  const out = spans.map((s) => ({ ...s }));
  const first = out[0];
  if (first && (first.t === 'text' || first.t === 'mention')) first.text = first.text.trimStart();
  const last = out[out.length - 1];
  if (last && (last.t === 'text' || last.t === 'mention')) last.text = last.text.trimEnd();
  return out.filter((s) => s.t === 'icon' || s.t === 'avatar' || s.text !== '');
}

function parseCard(inner: string): Row {
  let body = inner.trim();
  let icon = 'doc';
  const lead = /^:([A-Za-z]+):\s*/.exec(body);
  if (lead && isIconName(lead[1] as string)) {
    icon = lead[1] as string;
    body = body.slice(lead[0].length);
  }
  const spans = parseInline(body);
  return {
    kind: 'card',
    icon,
    title: trimSpans(spans.filter((s) => !s.muted)),
    subtitle: trimSpans(spans.filter((s) => s.muted)),
  };
}

function parseLine(raw: string): Row {
  const line = raw.trim();
  if (!line) return { kind: 'spacer' };
  let m: RegExpExecArray | null;
  if ((m = /^(#{1,2})\s+(.*)$/.exec(line))) {
    return {
      kind: 'heading',
      level: (m[1] as string).length === 1 ? 1 : 2,
      spans: parseInline(m[2] as string),
    };
  }
  if (
    (m = /^@(avatar|img):([\w-]+)\s+(.*)$/.exec(line)) &&
    !/(^|[^\p{L}\p{N}_])@(avatar|img):[\w-]/u.test(m[3] as string)
  ) {
    const avatar = toAvatar(m[1] as string, m[2] as string);
    const rest = m[3] as string;
    const bar = rest.indexOf('|');
    return {
      kind: 'message',
      avatar,
      header: bar < 0 ? [] : parseInline(rest.slice(0, bar).trim()),
      body: parseInline(bar < 0 ? rest.trim() : rest.slice(bar + 1).trim()),
    };
  }
  if ((m = /^(>>|>)\s+(.*)$/.exec(line))) {
    return { kind: 'menu', highlighted: m[1] === '>>', spans: parseInline(m[2] as string) };
  }
  if ((m = /^\[( |x|X)\]\s+(.*)$/.exec(line))) {
    return { kind: 'task', checked: m[1] !== ' ', spans: parseInline(m[2] as string) };
  }
  if ((m = /^---+(?:\s+(.*))?$/.exec(line))) return { kind: 'divider', label: (m[1] ?? '').trim() };
  if ((m = /^-\s+(.*)$/.exec(line))) return { kind: 'list', spans: parseInline(m[1] as string) };
  if ((m = /^\[card\s+(.*)\]$/i.exec(line))) return parseCard(m[1] as string);
  const bar = parseBar(line);
  if (bar) return { kind: 'bar', items: bar };
  const trail = splitTrailingBar(line);
  if (trail) return { kind: 'text', spans: parseInline(trail.text), actions: trail.items };
  return { kind: 'text', spans: parseInline(line) };
}

function cleanSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const span of spans) {
    if (span.t === 'text' || span.t === 'mention') {
      const text = stripIds(span.text);
      if (text.trim() === '' && text !== span.text) continue;
      out.push(text === span.text ? span : { ...span, text });
    } else out.push(span);
  }
  return out;
}

function cleanBar(items: BarItem[]): BarItem[] {
  return items.flatMap((item): BarItem[] => {
    if (item.kind === 'toolbar') return [item];
    const label = stripIds(item.label).trim();
    return label ? [{ ...item, label }] : [];
  });
}

/** The one final step over every visible text segment of every row kind: no internal id is ever shown. */
export function sanitizeRow(row: Row): Row {
  switch (row.kind) {
    case 'spacer':
      return row;
    case 'divider':
      return { ...row, label: stripIds(row.label).trim() };
    case 'bar': {
      const items = cleanBar(row.items);
      return items.length > 0 ? { ...row, items } : { kind: 'spacer' };
    }
    case 'message':
      return { ...row, header: cleanSpans(row.header), body: cleanSpans(row.body) };
    case 'card':
      return { ...row, title: cleanSpans(row.title), subtitle: cleanSpans(row.subtitle) };
    case 'text': {
      const { actions, ...rest } = row;
      const kept = actions ? cleanBar(actions) : [];
      return { ...rest, spans: cleanSpans(row.spans), ...(kept.length > 0 ? { actions: kept } : {}) };
    }
    default:
      return { ...row, spans: cleanSpans(row.spans) };
  }
}

/** Parses the whole `content` field into rows (at most MAX_ROWS). Never throws. */
export function parseMarkup(content: string): Row[] {
  // Agents sometimes send a literal backslash-n instead of a real newline.
  const text = !content.includes('\n') && content.includes('\\n') ? content.replace(/\\n/g, '\n') : content;
  return text
    .split(/\r?\n/)
    .slice(0, MAX_ROWS)
    .map((line): Row => {
      try {
        return sanitizeRow(parseLine(line));
      } catch {
        return { kind: 'text', spans: [{ t: 'text', text: stripIds(line), ...NONE }] };
      }
    });
}
