// Evidence for readable Inspector labels and field help lines: a typeText clip and a title built-in, desktop and 9:16.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
let ids: string[];
test.beforeAll(() => {
  ids = execFileSync(process.execPath, ['samples/load.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      MOTION_STUDIO_DEV: '1',
      MOTION_STUDIO_PORT: process.env.MOTION_EVIDENCE_API_PORT ?? '14317',
    },
  })
    .trim()
    .split(/\s+/);
});

for (const [index, sample] of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'portrait', width: 430, height: 932 },
].entries()) {
  test(`inspector labels and help in ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    const summary = page.getByTestId('project-summary');
    await expect(summary).toContainText('3 clips');

    await page
      .getByRole('region', { name: 'Text templates' })
      .getByRole('button', { name: /Type Text/ })
      .click();
    await expect(summary).toContainText('4 clips');
    const speed = page.getByLabel('Chars per second', { exact: true });
    await speed.scrollIntoViewIfNeeded();
    const help = await speed.getAttribute('aria-describedby');
    expect(help).toBeTruthy();
    await expect(page.locator(`[id="${help}"]`)).toContainText('characters per second');
    await expect(page.getByText('charsPerSecond', { exact: true })).toHaveCount(0);
    await expect(page.getByText('highlightUntil', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/inspector-labels-typeText-${sample.name}.png` });
    await page
      .locator('.motion-inspector')
      .first()
      .screenshot({
        path: `${root}evidence/inspector-labels-typeText-panel-${sample.name}.png`,
      });

    await page
      .getByRole('button', { name: /^Title/ })
      .first()
      .click();
    await expect(summary).toContainText('5 clips');
    await expect(page.getByLabel('Subtitle')).toBeVisible();
    await expect(page.getByText('Smaller line under the headline', { exact: false })).toBeVisible();
    await page.screenshot({ path: `${root}evidence/inspector-labels-title-${sample.name}.png` });
    await page
      .locator('.motion-inspector')
      .first()
      .screenshot({
        path: `${root}evidence/inspector-labels-title-panel-${sample.name}.png`,
      });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
