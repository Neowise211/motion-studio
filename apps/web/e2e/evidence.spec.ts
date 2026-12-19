// From the repo root, run pnpm --filter @motion-studio/web e2e:evidence.
// Install Chromium once with pnpm --filter @motion-studio/web exec playwright install chromium.
// Uses a disposable home. Override MOTION_EVIDENCE_API_PORT and MOTION_EVIDENCE_WEB_PORT for parallel lanes.
// Add lane interactions after the summary check and save additional states with capture(page, 'unique-name').
// For a manual sample load with pnpm dev running, use node samples/load.mjs.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${root}evidence/${name}.png` });
}
let ids: string[];
test.beforeAll(() => {
  ids = execFileSync(process.execPath, ['samples/load.mjs'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, MOTION_STUDIO_PORT: process.env.MOTION_EVIDENCE_API_PORT ?? '14317' },
  })
    .trim()
    .split(/\s+/);
});
for (const [index, sample] of [
  { name: 'Launch 16:9', file: 'launch-desktop', width: 1440, height: 900 },
  { name: 'Reel 9:16', file: 'reel-portrait', width: 430, height: 932 },
].entries()) {
  test(sample.name, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText(
      sample.name,
    );
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    // Show a settled title and the editable clip at the same frame in both presets.
    await page.locator('[data-clip]').first().press('Enter');
    await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:12');
    await capture(page, sample.file);
  });
}

test('history shortcuts respect text input and the new preset persists', async ({ page }) => {
  await page.goto('/');
  const summary = page.getByTestId('project-summary');
  await expect(summary).toContainText('3 clips');
  await page.keyboard.press('Control+z');
  await expect(summary).toContainText('0 clips');
  await page.keyboard.press('Meta+Shift+z');
  await expect(summary).toContainText('3 clips');
  await page.getByRole('button', { name: 'New project' }).click();
  const name = page.getByLabel('Project name');
  await name.fill('Working copy');
  const historyRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/undo')) historyRequests.push(request.url());
  });
  await name.press('Control+z');
  await name.fill('Working copy');
  await page.getByLabel(/9:16 · Portrait/).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(summary).toHaveText('9:16 · 30 fps · 0 clips');
  expect(historyRequests).toEqual([]);
  await page.reload();
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText(
    'Working copy',
  );
});
