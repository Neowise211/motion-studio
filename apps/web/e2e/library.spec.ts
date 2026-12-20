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
  { name: 'Launch 16:9', file: 'library-desktop', width: 1440, height: 900 },
  { name: 'Reel 9:16', file: 'library-portrait', width: 430, height: 932 },
].entries()) {
  test(`template previews in ${sample.name}`, async ({ page }) => {
    await page.setViewportSize(sample);
    await page.goto(`/?project=${ids[index]}`);
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    const search = page.getByRole('searchbox', { name: 'Search templates' });
    const preview = page.locator('.template-preview');
    await expect(preview).toHaveCount(0);
    const widths = await page
      .locator('.template-entry')
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().width));
    expect(widths.length).toBeGreaterThan(5);
    expect(new Set(widths).size).toBe(1);

    const builtins = page.getByRole('button', { name: /Built-ins/ });
    await builtins.press('Enter');
    await page.reload();
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    await expect(builtins).toHaveAttribute('aria-expanded', 'false');
    await search.fill('headline');
    await search.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator('.motion-library').getByRole('button', { name: /^Title / })).toBeFocused();
    await expect(preview).toContainText('Your headline');
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await search.clear();
    await expect(builtins).toHaveAttribute('aria-expanded', 'false');
    const typeText = page.getByRole('button', { name: /Type Text/ });
    await page.getByRole('button', { name: /^Annotate$/ }).press('Enter');
    await page
      .getByRole('heading', { name: 'Motion templates' })
      .evaluate((heading) => heading.scrollIntoView({ block: 'start' }));
    await typeText.hover();
    await expect(preview).toHaveCount(1);
    await expect(preview).toHaveCSS('width', '160px');
    const thumbnail = preview.locator(':scope > div').first();
    await expect(thumbnail).toHaveCSS('width', '160px');
    await expect(thumbnail).toHaveCSS('height', '90px');
    await expect(preview.locator('.template-preview-caption')).toBeVisible();
    const box = await preview.boundingBox();
    expect(box?.height).toBeLessThanOrEqual(170);
    await expect(preview).toContainText('Make every frame count.');
    const waveform = page.getByRole('button', { name: /^Waveform / });
    await waveform.hover();
    await expect(preview).toHaveCount(1);
    await expect(preview.locator('div[style*="linear-gradient"]')).toHaveCount(40);
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
    await page.mouse.move(0, 0);
    await expect(preview).toHaveCount(0);
  });
}
