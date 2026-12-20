import { createProject } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { assetUrlsFor } from './assetUrls';

const asset = (id: string) => ({
  id,
  name: `${id}.png`,
  sha256: 'a'.repeat(64),
  mime: 'image/png',
  kind: 'image' as const,
  length: null,
});

it('routes only uncommitted assets through the pending proposal', () => {
  const committed = createProject({ name: 'P', preset: '16:9' });
  committed.assets.ast_old = asset('ast_old');
  const candidate = { ...committed, assets: { ...committed.assets, ast_new: asset('ast_new') } };
  const urls = assetUrlsFor(candidate, committed, 'prop_1');
  expect(urls.ast_old).toBe(`/api/projects/${committed.id}/assets/ast_old`);
  expect(urls.ast_new).toBe(`/api/projects/${committed.id}/proposals/prop_1/assets/ast_new`);
  expect(assetUrlsFor(committed, committed, null).ast_old).toBe(
    `/api/projects/${committed.id}/assets/ast_old`,
  );
});
