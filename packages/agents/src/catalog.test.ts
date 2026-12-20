import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TEMPLATE_CATALOG } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { catalogSearch, MAX_CATALOG_BYTES } from './catalog';
import { guideRead, guideTopics } from './guide';
import { AGENT_GUIDE_MARKDOWN } from './guide.generated';

const projectId = 'prj_test';
const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).byteLength;

it('finds templates by tag, name and field words, best match first', () => {
  const r = catalogSearch({ projectId, query: 'pointer click' });
  expect(r.templates.map((t) => t.id)).toContain('pointer');
  expect(catalogSearch({ projectId, query: 'zzzz-nothing' }).matched).toBe(0);
  expect(
    catalogSearch({ projectId, category: 'Built-in' }).templates.every((t) => t.category === 'Built-in'),
  ).toBe(true);
});

it('gives full fields and ready clip.add examples for ids, and suggests close ids', () => {
  const r = catalogSearch({ projectId, ids: ['typeText', 'typText'] });
  expect(r.detail).toBe('full');
  const typeText = r.templates[0] as unknown as {
    fields: Record<string, { type: string; label?: string }>;
    examples: { command: { op: string; clip: { component: unknown } } }[];
  };
  expect(Object.keys(typeText.fields).length).toBeGreaterThan(5);
  expect(typeText.examples.length).toBe((TEMPLATE_CATALOG.typeText?.examples ?? []).length);
  // Every template that ships examples gets them as ready clip.add commands.
  for (const manifest of Object.values(TEMPLATE_CATALOG).filter((m) => m.examples?.length)) {
    const [entry] = catalogSearch({ projectId, ids: [manifest.id] })
      .templates as unknown as (typeof typeText)[];
    expect(entry?.examples[0]?.command).toMatchObject({
      op: 'clip.add',
      clip: { component: { type: 'template', id: manifest.id } },
    });
  }
  expect(r.missing).toEqual([{ id: 'typText', didYouMean: ['typeText'] }]);
});

it('stays compact for broad searches, pages under the size limit and reads reference data from the schemas', () => {
  const all = catalogSearch({ projectId });
  expect(all.detail).toBe('compact');
  expect(size(all)).toBeLessThanOrEqual(MAX_CATALOG_BYTES);
  const { reference } = all;
  expect(reference.transitions.kinds).toEqual(
    expect.arrayContaining(['fade', 'wipe', 'slide', 'wave', 'iris']),
  );
  expect(reference.easings.names).toEqual(expect.arrayContaining(['linear', 'easeInOut']));
  expect(reference.transitions.options).toMatchObject({
    direction: { values: ['left', 'right', 'up', 'down'] },
    edgeWidth: { min: 0, max: 400 },
    easing: { values: expect.arrayContaining(['easeInOut']) },
  });
  expect(Object.keys(reference.keyframeChannels)).toContain('opacity');
  expect(reference.rules.join(' ')).toMatch(/overlap/);
  for (const n of [1, 2])
    expect(catalogSearch({ projectId, offset: n }).templates.length).toBeLessThanOrEqual(all.matched);
  const full = catalogSearch({ projectId, ids: Object.keys(TEMPLATE_CATALOG) });
  expect(size(full)).toBeLessThanOrEqual(MAX_CATALOG_BYTES);
  let seen = full.templates.length;
  let next = full.nextOffset;
  while (next !== null) {
    const page = catalogSearch({ projectId, ids: Object.keys(TEMPLATE_CATALOG), offset: next });
    expect(size(page)).toBeLessThanOrEqual(MAX_CATALOG_BYTES);
    seen += page.templates.length;
    next = page.nextOffset;
  }
  expect(seen).toBe(Object.keys(TEMPLATE_CATALOG).length);
});

it('embeds docs/agent-guide.md exactly and serves sections by topic', () => {
  const markdown = readFileSync(
    fileURLToPath(new URL('../../../docs/agent-guide.md', import.meta.url)),
    'utf8',
  );
  expect(AGENT_GUIDE_MARKDOWN).toBe(markdown);
  expect(guideRead().markdown).toBe(markdown);
  expect(guideTopics()).toContain('Recipes');
  expect(guideRead('recipes').markdown).toMatch(/^## Recipes/);
  expect(() => guideRead('nope')).toThrow(/Topics:/);
});

it('tells every agent that edits go through edit_propose and that the whole request belongs in one turn', async () => {
  const { promptFor } = await import('./adapters/prompt');
  const text = promptFor({
    runId: 'run_x',
    projectId: 'prj_x',
    revision: 0,
    prompt: 'Build it',
    history: [],
  } as never);
  expect(text).toContain('Every project change goes through the edit_propose tool');
  expect(text).toContain('read-only');
  expect(text).toContain('Finish the whole request in this turn');
});
