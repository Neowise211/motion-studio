// biome-ignore-all lint/suspicious/noAssignInExpressions: regex-match chains read best as `if ((m = re.exec(x)))`.
// Parser of the small line-based markup used by the uiPanel template. Pure: no React, no DOM, never throws.
// Unknown syntax becomes a plain text row. Full syntax: docs/ui-markup.md.
import { isIconName } from './icons';

export const MAX_ROWS = 60;

export type SpanStyle = { bold: boolean; muted: boolean };
export type Span =
  | ({ t: 'text'; text: string } & SpanStyle)
  | ({ t: 'icon'; name: string } & SpanStyle)
  | ({ t: 'mention'; text: string } & SpanStyle);

export type Avatar = { kind: 'color'; index: number } | { kind: 'img'; assetId: string };
export type ButtonKind = 'default' | 'primary' | 'danger';
export type BarItem =
  | { kind: 'button'; label: string; style: ButtonKind }
  | { kind: 'toolbar'; items: Array<string | '|'> }
  | { kind: 'pill'; label: string; chevron: boolean };

export type Row =
  | { kind: 'spacer' }
  | { kind: 'heading'; level: 1 | 2; spans: Span[] }
  | { kind: 'text'; spans: Span[] }
  | { kind: 'message'; avatar: Avatar; header: Span[]; body: Span[] }
  | { kind: 'task'; checked: boolean; spans: Span[] }
  | { kind: 'list'; spans: Span[] }
  | { kind: 'menu'; highlighted: boolean; spans: Span[] }
  | { kind: 'bar'; items: BarItem[] }
  | { kind: 'divider'; label: string }
  | { kind: 'card'; icon: string; title: Span[]; subtitle: Span[] };

const NONE: SpanStyle = { bold: false, muted: false };
const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);

/** Inline syntax: `**bold**`, `~muted~`, `:iconName:`, `@Mention`. Unmatched markers stay literal. */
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

/** The plain text of spans (icons count as nothing), e.g. for an avatar initial. */
export function spansText(spans: Span[]): string {
  return spans.map((s) => (s.t === 'icon' ? '' : s.text)).join('');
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
    if ((m = /^\(([^()]+)\)/.exec(rest))) items.push(parseButton(m[1] as string));
    else if ((m = /^\{([^{}]*)\}/.exec(rest))) {
      const toolbar = parseToolbar(m[1] as string);
      if (!toolbar) return null;
      items.push(toolbar);
    } else if ((m = /^\[\[([^[\]]+)\]\]/.exec(rest))) {
      const text = (m[1] as string).trim();
      const chevron = /(^|\s)v$/.test(text);
      items.push({ kind: 'pill', label: chevron ? text.replace(/\s*v$/, '') : text, chevron });
    } else return null;
    rest = rest.slice(m[0].length).trimStart();
  }
  return items.length > 0 ? items : null;
}

function trimSpans(spans: Span[]): Span[] {
  const out = spans.map((s) => ({ ...s }));
  const first = out[0];
  if (first && first.t !== 'icon') first.text = first.text.trimStart();
  const last = out[out.length - 1];
  if (last && last.t !== 'icon') last.text = last.text.trimEnd();
  return out.filter((s) => s.t === 'icon' || s.text !== '');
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
  if ((m = /^@(avatar|img):([\w-]+)\s+(.*)$/.exec(line))) {
    const avatar: Avatar =
      m[1] === 'img'
        ? { kind: 'img', assetId: m[2] as string }
        : { kind: 'color', index: Number.parseInt(m[2] as string, 10) || 0 };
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
  return { kind: 'text', spans: parseInline(line) };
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
        return parseLine(line);
      } catch {
        return { kind: 'text', spans: [{ t: 'text', text: line, ...NONE }] };
      }
    });
}
