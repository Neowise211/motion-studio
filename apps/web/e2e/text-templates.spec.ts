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
    MOTION_STUDIO_PORT: process.env.MOTION_EVIDENCE_API_PORT ?? '14510',
  },
})
  .trim()
  .split(/\s+/);

for (const sample of [
  { name: 'desktop', id: ids[0], width: 1440, height: 900 },
  { name: 'portrait', id: ids[1], width: 430, height: 932 },
]) {
  test(`text and waveform templates ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(
      `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15510'}/?project=${sample.id}`,
    );
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    const text = page.getByRole('region', { name: 'Text templates' });
    await text.getByRole('button', { name: /Type Text/ }).click();
    await page.getByLabel('Seek timeline').press('Home');
    await page.screenshot({ path: `${root}evidence/typeText-frame0-export.png` });
    await expect(page.getByTestId('project-summary')).toContainText('4 clips');
    await page.screenshot({ path: `${root}evidence/typeText-${sample.name}.png` });
    await text.getByRole('button', { name: /Type Text/ }).click();
    await page.screenshot({ path: `${root}evidence/typeText-words-${sample.name}.png` });
    const shapes = page.getByRole('region', { name: 'Shapes templates' });
    await shapes.getByRole('button', { name: /Waveform/ }).click();
    await page.screenshot({ path: `${root}evidence/waveform-${sample.name}.png` });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
