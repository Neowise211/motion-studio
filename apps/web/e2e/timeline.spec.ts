// Run with pnpm --filter @motion-studio/web exec playwright test timeline.spec.ts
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
    const diamonds = page.locator('.tl-key');
    const edits: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/edits')) edits.push(request.postDataJSON().commands[0].op);
    });
    await page.keyboard.press('k');
    await expect(diamonds).toHaveCount(1);
    await page.keyboard.press('k');
    await page.keyboard.press('m');
    const marker = page.locator('.tl-marker').filter({ hasText: /Marker \d+/ });
    await expect(marker).toHaveText('⚑ Marker 1');
    expect(edits).toEqual(['key.set', 'marker.set']);
    await page.getByLabel('Seek timeline').click({ position: { x: 72, y: 12 } });
    await page.getByRole('button', { name: 'Add opacity key at playhead' }).click();
    await expect(diamonds).toHaveCount(2);
    await diamonds.first().click();
    const value = page.getByLabel('opacity key value');
    await value.fill('0.5');
    await value.press('Enter');
    await expect(diamonds.first()).toHaveAttribute('title', /source 18f · 0.5/);
    await page.getByRole('button', { name: 'Add fade' }).first().click();
    const fade = page.getByRole('button', { name: /Remove fade/ });
    await expect(fade).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel('Transition type')).toBeInViewport({ ratio: 1 });
    await diamonds.last().click();
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:12');
    await capture(page, `timeline-${sample.file}`);
    await page.reload();
    await page.locator('[data-clip]').first().press('Enter');
    await expect(diamonds).toHaveCount(2);
    await expect(marker).toHaveCount(1);
    const firstClip = page.locator('[data-clip]').first();
    const bounds = await firstClip.boundingBox();
    if (!bounds) throw Error('Missing first clip');
    await page.mouse.move(bounds.x + 40, bounds.y + 15);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 52, bounds.y + 15);
    await expect(page.locator('.tl-draft')).toHaveAttribute('data-valid', 'true');
    await page.mouse.up();
    await expect(fade).toHaveAttribute('title', 'Remove fade · 11f');
    await page.keyboard.press('t');
    await expect(fade).toHaveCount(0);
    const box = await marker.boundingBox();
    if (!box) throw Error('Missing marker');
    await page.mouse.move(box.x + 4, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(box.x + 24, box.y + 4);
    await page.mouse.up();
    await expect(marker).toHaveCSS('left', '188px');
    await marker.press('Delete');
    await expect(marker).toHaveCount(0);
    await diamonds.first().press('Delete');
    await expect(diamonds).toHaveCount(1);
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
