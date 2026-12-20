import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
  test(`poster art, crop marks and shape templates ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${sample.id}`);
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    // Hide the sample's own text so the new templates show on a clean stage.
    await page.getByRole('button', { name: /Hide.*Motion/ }).click();
    // Templates drop in at the first free slot from the playhead, so adding them with the playhead
    // inside the poster stacks them on their own tracks above it.
    const seek = async (frame: number) => {
      await page.getByLabel('Seek timeline').click({ position: { x: 1, y: 10 } });
      for (let i = 0; i < Math.floor(frame / 10); i++) await page.keyboard.press('Shift+ArrowRight');
      for (let i = 0; i < frame % 10; i++) await page.keyboard.press('ArrowRight');
      await page.mouse.move(2, 2);
    };
    const summary = page.getByTestId('project-summary');
    await page
      .getByRole('region', { name: 'Image templates' })
      .getByRole('button', { name: /Poster art/ })
      .click();
    await expect(summary).toContainText('4 clips');
    await seek(30);
    await page.screenshot({ path: `${root}evidence/posterArt-${sample.name}.png` });
    const shapes = page.getByRole('region', { name: 'Shapes templates' });
    await shapes.getByRole('button', { name: /Crop marks/ }).click();
    await expect(summary).toContainText('5 clips');
    await seek(150);
    await page.screenshot({ path: `${root}evidence/cropMarks-${sample.name}.png` });
    await shapes.getByRole('button', { name: /^Shape \d/ }).click();
    await expect(summary).toContainText('6 clips');
    await seek(250);
    await page.screenshot({ path: `${root}evidence/shape-${sample.name}.png` });
    await page
      .getByRole('region', { name: 'Preview' })
      .locator('.ms-preview-stage')
      .screenshot({ path: `${root}evidence/artStack-closeup-${sample.name}.png` });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
