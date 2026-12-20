import type { Project } from '@motion-studio/core';

/**
 * Asset URLs for the Player. Assets of the committed project use the normal route; an asset that exists only in
 * the candidate of a pending proposal uses that proposal's read-only route, which stops working when the
 * proposal is applied, rejected or stale.
 */
export function assetUrlsFor(project: Project, committed: Project | null, proposalId: string | null) {
  return Object.fromEntries(
    Object.keys(project.assets).map((id) => {
      const pending = proposalId && committed && !Object.hasOwn(committed.assets, id);
      const base = `/api/projects/${project.id}`;
      return [id, pending ? `${base}/proposals/${proposalId}/assets/${id}` : `${base}/assets/${id}`];
    }),
  );
}
