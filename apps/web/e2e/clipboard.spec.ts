// Run with pnpm --filter @motion-studio/web exec playwright test clipboard.spec.ts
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
    const summary = page.getByTestId('project-summary');
    await expect(summary).toContainText('3 clips');
    const first = page.locator('[data-clip]').first();
    const tracks = page.locator('[data-track]');
    const initialTracks = await tracks.count();
    await first.press('Enter');
    await page.getByLabel('Seek timeline').click({ position: { x: 120, y: 12 } });
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Meta+v');
    await expect(summary).toContainText('4 clips');
    await expect(tracks).toHaveCount(initialTracks + 1);
    await page.getByLabel('Seek timeline').click({ position: { x: 248, y: 12 } });
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:02:02');
    await first.click({ button: 'right', position: { x: 32, y: 16 } });
    await expect(page.locator('.tl-menu')).toBeVisible();
    await capture(page, `clipboard-${sample.file}`);
    await page.locator('.tl-menu button').first().click();
    await expect(summary).toContainText('5 clips');
    await page.keyboard.press('Control+z');
    await expect(summary).toContainText('4 clips');
    await page.keyboard.press('Control+z');
    await expect(summary).toContainText('3 clips');
    await expect(tracks).toHaveCount(initialTracks);
    await first.press('Enter');
    await page.keyboard.press('Control+d');
    await expect(summary).toContainText('4 clips');
    const box = await first.boundingBox();
    if (!box) throw Error('Missing original');
    await page.keyboard.down('Alt');
    await page.mouse.move(box.x + 30, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + 110, box.y + 16);
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect(summary).toContainText('5 clips');
    await expect(page.locator('.tl-key')).toHaveCount(0);
    await first.click({ modifiers: ['Alt'], position: { x: 30, y: 16 } });
    await expect(page.locator('.tl-key')).toHaveCount(1);
    await page.getByRole('button', { name: 'New project' }).click();
    const input = page.getByLabel('Project name');
    await input.fill('Working copy');
    await input.evaluate((el) =>
      window.addEventListener('keydown', (event) => {
        if (event.target === el && event.defaultPrevented) el.dataset.intercepted = event.key;
      }),
    );
    for (const key of ['Control+c', 'Meta+d', 'Control+v']) {
      await input.press(key);
    }
    expect(await input.getAttribute('data-intercepted')).toBeNull();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(summary).toContainText('5 clips');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
