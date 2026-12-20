import { TEMPLATE_CATALOG } from '@motion-studio/core';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, ICONS, iconElements, isIconName } from './icons';
import { MAX_ROWS, parseInline, parseMarkup, spansText } from './uiMarkup';

const one = (line: string) => parseMarkup(line)[0];

it('parses headings, plain text and blank lines', () => {
  expect(one('# Title')).toMatchObject({ kind: 'heading', level: 1 });
  expect(one('## Sub')).toMatchObject({ kind: 'heading', level: 2 });
  expect(one('### Too deep')).toMatchObject({ kind: 'text' });
  expect(one('hello world')).toMatchObject({ kind: 'text' });
  expect(parseMarkup('a\n\nb').map((r) => r.kind)).toEqual(['text', 'spacer', 'text']);
});

it('parses inline bold, muted, icons and mentions', () => {
  const spans = parseInline('**Name** ~11:42 AM~ :star: @Maya.');
  expect(spans.find((s) => s.t === 'text' && s.bold)).toMatchObject({ text: 'Name' });
  expect(spans.find((s) => s.t === 'text' && s.muted)).toMatchObject({ text: '11:42 AM' });
  expect(spans.find((s) => s.t === 'icon')).toMatchObject({ name: 'star' });
  expect(spans.find((s) => s.t === 'mention')).toMatchObject({ text: '@Maya' });
  expect(spansText(spans)).toContain('11:42 AM');
});

it('keeps unknown icons, lone markers and email-like text literal', () => {
  expect(spansText(parseInline(':nope: ok'))).toBe(':nope: ok');
  expect(spansText(parseInline('a ~ b ** c'))).toBe('a ~ b ** c');
  expect(parseInline('mail me at ann@example.com').some((s) => s.t === 'mention')).toBe(false);
  expect(spansText(parseInline('**~both~**'))).toBe('both');
});

it('parses message rows with colour and image avatars and the pipe split', () => {
  const m = one('@avatar:2 **Maya** ~11:42 AM~ | Hello @Sam');
  expect(m).toMatchObject({ kind: 'message', avatar: { kind: 'color', index: 2 } });
  if (m?.kind === 'message') {
    expect(spansText(m.header)).toBe('Maya 11:42 AM');
    expect(spansText(m.body)).toBe('Hello @Sam');
  }
  expect(one('@img:ast_abc-1 **A** | b')).toMatchObject({
    kind: 'message',
    avatar: { kind: 'img', assetId: 'ast_abc-1' },
  });
  const nopipe = one('@avatar:1 just text');
  expect(nopipe).toMatchObject({ kind: 'message', header: [] });
});

it('parses tasks, list items and menu items', () => {
  expect(one('[ ] Task')).toMatchObject({ kind: 'task', checked: false });
  expect(one('[x] Done')).toMatchObject({ kind: 'task', checked: true });
  expect(one('- item')).toMatchObject({ kind: 'list' });
  expect(one('> Item')).toMatchObject({ kind: 'menu', highlighted: false });
  expect(one('>> Item')).toMatchObject({ kind: 'menu', highlighted: true });
});

it('parses button, toolbar and pill rows including mixed bars', () => {
  expect(one('(Cancel) (*Start*) (!Leave!)')).toEqual({
    kind: 'bar',
    items: [
      { kind: 'button', label: 'Cancel', style: 'default' },
      { kind: 'button', label: 'Start', style: 'primary' },
      { kind: 'button', label: 'Leave', style: 'danger' },
    ],
  });
  expect(one('{minus plus | pencil expand close}')).toEqual({
    kind: 'bar',
    items: [{ kind: 'toolbar', items: ['minus', 'plus', '|', 'pencil', 'expand', 'close'] }],
  });
  expect(one('[[Pill: Off v]]')).toEqual({
    kind: 'bar',
    items: [{ kind: 'pill', label: 'Pill: Off', chevron: true }],
  });
  expect(one('[[Plain]]')).toEqual({
    kind: 'bar',
    items: [{ kind: 'pill', label: 'Plain', chevron: false }],
  });
  const mixed = one('{mic video} [[Call v]] (!Leave!)');
  expect(mixed?.kind === 'bar' && mixed.items.map((i) => i.kind)).toEqual(['toolbar', 'pill', 'button']);
});

it('falls back to plain text for malformed groups', () => {
  expect(one('{mic nope}')).toMatchObject({ kind: 'text' });
  expect(one('(Cancel) and more')).toMatchObject({ kind: 'text' });
  expect(one('{}')).toMatchObject({ kind: 'text' });
  expect(one('[[')).toMatchObject({ kind: 'text' });
});

it('parses dividers and attachment cards', () => {
  expect(one('--- New')).toEqual({ kind: 'divider', label: 'New' });
  expect(one('---')).toEqual({ kind: 'divider', label: '' });
  const card = one('[card :canvas: **Sprint notes** ~Last viewed today~]');
  expect(card).toMatchObject({ kind: 'card', icon: 'canvas' });
  if (card?.kind === 'card') {
    expect(spansText(card.title)).toBe('Sprint notes');
    expect(spansText(card.subtitle)).toBe('Last viewed today');
  }
  expect(one('[card Plain title]')).toMatchObject({ kind: 'card', icon: 'doc' });
});

it('splits literal backslash-n, caps rows and never throws on odd input', () => {
  expect(parseMarkup('# A\\n- b')).toHaveLength(2);
  expect(parseMarkup('x\n'.repeat(200))).toHaveLength(MAX_ROWS);
  for (const weird of [
    '',
    '**',
    '~',
    ':',
    '@',
    '@avatar:',
    '{',
    '((',
    '[[]]',
    '> ',
    '[x]',
    '\u0000',
    '**'.repeat(500),
  ]) {
    expect(() => parseMarkup(weird)).not.toThrow();
  }
});

it('ships about 30 icons, all drawable, matching the manifest list', () => {
  expect(ICON_NAMES.length).toBeGreaterThanOrEqual(30);
  for (const name of ICON_NAMES) {
    expect(isIconName(name)).toBe(true);
    expect(ICONS[name]?.length).toBeGreaterThan(0);
  }
  expect(isIconName('toString')).toBe(false);
  expect(iconElements('toString')).toBe(ICONS.square);
  const description = TEMPLATE_CATALOG.icon?.description ?? '';
  for (const name of ICON_NAMES) expect(description).toContain(`${name}`);
  const listed = description.split('Icon names: ')[1]?.split('.')[0]?.split(', ') ?? [];
  expect([...listed].sort()).toEqual([...ICON_NAMES].sort());
});

describe('inline avatars, trailing actions and raw ids', () => {
  it('parses several avatar tokens in one row (call tiles)', () => {
    const row = parseMarkup('@img:ast_a **Mae**   @img:ast_b **Ravi**')[0];
    expect(row?.kind).toBe('text');
    const spans = (row as { spans: Array<{ t: string }> }).spans;
    expect(spans.filter((s) => s.t === 'avatar')).toHaveLength(2);
    expect(JSON.stringify(spans)).not.toMatch(/"text":"[^"]*@img/);
  });

  it('parses an avatar token in the middle of a row and @avatar:n too', () => {
    const row = parseMarkup('Host @avatar:3 Sam and @img:ast_z Lee')[0] as { spans: Array<{ t: string }> };
    expect(row.spans.filter((s) => s.t === 'avatar')).toHaveLength(2);
  });

  it('keeps a single leading avatar as a message row', () => {
    expect(parseMarkup('@avatar:2 **Maya** | Hi')[0]?.kind).toBe('message');
  });

  it('turns a bare raw asset id into a placeholder-capable avatar, never text', () => {
    const row = parseMarkup('Photo ast_9f3-x here')[0] as { spans: Array<{ t: string; text?: string }> };
    expect(row.spans.some((s) => s.t === 'avatar')).toBe(true);
    expect(row.spans.some((s) => s.text?.includes('ast_'))).toBe(false);
  });

  it('allows buttons after text on one row', () => {
    expect(parseMarkup('Everyone ready? (Cancel) (*Start*)')[0]).toMatchObject({
      kind: 'text',
      spans: [{ t: 'text', text: 'Everyone ready?' }],
      actions: [
        { kind: 'button', label: 'Cancel', style: 'default' },
        { kind: 'button', label: 'Start', style: 'primary' },
      ],
    });
  });

  it('allows an icon group after text', () => {
    expect(parseMarkup('**Title** {minus plus}')[0]).toMatchObject({
      kind: 'text',
      actions: [{ kind: 'toolbar', items: ['minus', 'plus'] }],
    });
  });

  it('leaves ordinary parentheses and unknown icon groups as text', () => {
    expect(parseMarkup('Meet (at noon) then go')[0]).toMatchObject({ kind: 'text' });
    expect((parseMarkup('Meet (at noon) then go')[0] as { actions?: unknown }).actions).toBeUndefined();
    expect((parseMarkup('Hi {nope}')[0] as { actions?: unknown }).actions).toBeUndefined();
  });
});
