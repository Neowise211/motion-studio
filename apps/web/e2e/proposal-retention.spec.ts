import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newId } from '@motion-studio/core';
import { expect, test } from '@playwright/test';

test('an open chat drops an evicted pending card and its preview', async ({ page }) => {
  const [, projectId] = execFileSync(process.execPath, ['samples/load.mjs'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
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
  const path = `/api/projects/${projectId}`;
  const { project } = await (await page.request.get(path)).json();
  await page.setViewportSize({ width: 430, height: 932 });
  await page.goto(`/?project=${projectId}`);
  const chat = page.getByRole('region', { name: 'Agent chat' });
  await chat.getByLabel('Agent', { exact: true }).selectOption('mock');
  await chat.getByLabel('Message').fill('Make a 3-scene intro with editable titles.');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByRole('article')).toContainText('pending');
  await page.reload();
  const first = chat.getByRole('article').filter({ hasText: '3 clips changed' });
  await expect(first).toContainText('pending');
  await chat.getByLabel('Agent', { exact: true }).selectOption('mock');
  await first.scrollIntoViewIfNeeded();
  await page.screenshot({ path: '../../evidence/proposal-retention-portrait.png' });
  await first.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('[data-ghost="true"]')).not.toHaveCount(0);
  for (let i = 1; i <= 50; i++) {
    const response = await page.request.post(`${path}/proposals`, {
      data: {
        projectId,
        requestId: newId('req'),
        expectedRevision: project.revision,
        commands: [{ op: 'project.rename', name: `Draft ${i}` }],
        rationale: `Rename draft ${i}`,
      },
    });
    expect(response.ok()).toBe(true);
  }
  await expect(chat.getByText('Rename draft 50')).toBeVisible();
  await expect(first).toHaveCount(0);
  await expect(chat.getByRole('article')).toHaveCount(50);
  await expect(page.locator('[data-ghost="true"]')).toHaveCount(0);
});
