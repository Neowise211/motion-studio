// Evidence for long agent sessions: stacked proposals in the chat, the turn limit setting, history that
// survives a reload and "New conversation". Run with `pnpm --filter @motion-studio/web exec playwright test long-sessions`.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newId, type Project } from '@motion-studio/core';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const ids = execFileSync(process.execPath, ['samples/load.mjs'], {
  cwd: root,
  encoding: 'utf8',
  windowsHide: true,
  env: {
    ...process.env,
    MOTION_STUDIO_DEV: '1',
    MOTION_STUDIO_PORT: process.env.MOTION_EVIDENCE_API_PORT ?? '14317',
  },
})
  .trim()
  .split(/\s+/);

for (const sample of [
  { name: 'desktop', id: ids[0], width: 1440, height: 900 },
  { name: 'portrait', id: ids[1], width: 430, height: 932 },
]) {
  test(`chat with a chain of stacked proposals ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    const path = `/api/projects/${sample.id}`;
    const { project } = (await (await page.request.get(path)).json()) as { project: Project };
    const overlay = project.tracks.find((t) => t.kind === 'overlay')?.id;
    const end = Math.max(0, ...Object.values(project.clips).map((c) => c.start + c.length));
    // One mock turn (history + a proposal), then a chain of three scenes like an agent would make.
    await page.goto(`/?project=${sample.id}`);
    const chat = page.getByRole('region', { name: 'Agent chat' });
    await chat.getByLabel('Agent', { exact: true }).selectOption('mock');
    await chat.getByLabel('Message').fill('Make a 1-scene intro');
    await chat.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByRole('article')).toContainText('pending');
    const clipIds = [newId('clip'), newId('clip'), newId('clip')];
    let base: string | undefined;
    for (const [i, id] of clipIds.entries()) {
      const response = await page.request.post(`${path}/proposals`, {
        data: {
          projectId: sample.id,
          requestId: newId('req'),
          expectedRevision: project.revision,
          rationale: `Scene ${i + 2}: title at ${end + 90 * (i + 1)}`,
          ...(base ? { baseProposalId: base } : {}),
          commands: [
            {
              op: 'clip.add',
              clip: {
                id,
                kind: 'motion',
                trackId: overlay,
                start: end + 90 * (i + 1),
                length: 90,
                component: { type: 'builtin', id: 'title' },
                props: { text: `Scene ${i + 2}` },
                designDurationInFrames: 90,
              },
            },
          ],
        },
      });
      expect(response.ok()).toBe(true);
      base = (await response.json()).proposal.id;
    }
    const cards = chat.getByRole('article');
    await expect(cards).toHaveCount(4);
    // Cards of the chain come first (they belong to no turn); the mock turn's proposal is last.
    await expect(cards.nth(2)).toContainText('after proposal #3');
    await expect(cards.nth(0).getByRole('button', { name: 'Apply' })).toBeEnabled();
    await expect(cards.nth(1).getByRole('button', { name: 'Apply' })).toBeDisabled();
    await expect(cards.nth(2).getByRole('button', { name: 'Apply' })).toBeDisabled();
    await chat.getByText('Settings').click();
    await expect(chat.getByLabel('Agent turn limit in minutes')).toHaveValue('3');
    await cards.nth(2).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${root}evidence/long-sessions-chain-${sample.name}.png` });

    // Applying in order makes the next one applicable.
    await cards.nth(0).getByRole('button', { name: 'Apply' }).click();
    await expect(cards.nth(1).getByRole('button', { name: 'Apply' })).toBeEnabled();
    await cards.nth(1).getByRole('button', { name: 'Apply' }).click();
    await expect(cards.nth(2).getByRole('button', { name: 'Apply' })).toBeEnabled();

    // The conversation is on the server: it is back after a reload, and gone after "New conversation".
    await page.reload();
    await expect(chat.getByText('Make a 1-scene intro')).toBeVisible();
    await chat.getByRole('button', { name: 'New conversation' }).click();
    await expect(chat.getByText('Make a 1-scene intro')).toHaveCount(0);
    await page.reload();
    await expect(chat.getByText('Make a 1-scene intro')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/long-sessions-new-conversation-${sample.name}.png` });
  });
}
