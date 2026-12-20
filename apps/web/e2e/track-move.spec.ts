import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const rows = (page: import('@playwright/test').Page) =>
  page.locator('.tl-row[data-track] .tl-header strong').allTextContents();

for (const sample of [
  { name: 'track move desktop', file: 'track-move-desktop', width: 1440, height: 900 },
  { name: 'track move portrait', file: 'track-move-portrait', width: 430, height: 932 },
]) {
  test(sample.name, async ({ page }) => {
    const created = await page.request.post('/api/projects', {
      data: { name: 'Track order', preset: '16:9' },
    });
    const { project } = await created.json();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    await expect(page.locator('.tl-row[data-track]')).toHaveCount(4);
    const before = await rows(page);
    expect(before[0]).toBe('Captions');
    await page.getByLabel(/^Track Video\./).press('Alt+ArrowUp');
    await expect.poll(() => rows(page)).toEqual(['Captions', 'Audio', 'Video', 'Overlay']);
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
  });
}
