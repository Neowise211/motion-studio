import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${root}evidence/${name}.png` });
}
function loadSamples() {
  return execFileSync(process.execPath, ['samples/load.mjs'], {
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
}
let ids: string[];
test.beforeAll(() => {
  ids = loadSamples();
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

    const buffer = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'aevalsrc=sin(2*PI*880*t)*lt(mod(t\\,0.5)\\,0.01):s=8000:d=4',
        '-f',
        'wav',
        '-',
      ],
      { windowsHide: true },
    );
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: 'Clicks 120 BPM.wav', mimeType: 'audio/wav', buffer });
    const clip = page.locator('[data-clip][data-kind="audio"]');
    await clip.click({ button: 'right' });
    await page.getByRole('button', { name: 'Add beat markers' }).click();
    const markers = page.locator('[data-marker][title="beat"]');
    await expect(markers).toHaveCount(8);
    await markers.nth(3).click();
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:15');
    await page.locator('.tl-scroll').evaluate((el) => {
      el.scrollLeft = 0;
    });
    await capture(page, `beats-${sample.file}`);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(markers).toHaveCount(0);
    await expect(clip).toHaveCount(1);
  });
}
