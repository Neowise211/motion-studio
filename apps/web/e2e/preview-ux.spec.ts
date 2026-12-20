import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const shotsDir = '/tmp/preview-ux-shots';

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

async function capture(page: Page, name: string) {
  mkdirSync(shotsDir, { recursive: true });
  await page.screenshot({ path: `${shotsDir}/${name}.png` });
}

let ids: string[];
test.beforeAll(() => {
  ids = loadSamples();
});

test('desktop 16:9 guides, speed, loop, zoom, frame toggle, shortcuts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${ids[0]}`);
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText(
    'Launch 16:9',
  );
  await expect(page.getByTestId('preview-overlays')).toHaveCount(0);

  // Seek to a settled frame and verify frame-vs-timecode toggle + copy button.
  await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
  const clock = page.getByLabel('Current timecode');
  await expect(clock).toHaveText('00:00:01:12');
  await clock.click();
  await expect(clock).toHaveText(/^F 0042 \/ \d+$/);
  await clock.click();
  await expect(clock).toHaveText('00:00:01:12');

  // Copy frame number button works cleanly without errors.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy frame number' }).click();
  await expect(page.getByRole('button', { name: 'Copy frame number' })).toHaveClass(/is-active/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('42');

  // Speed, loop, and zoom controls.
  const speed = page.getByLabel('Playback speed');
  await speed.selectOption('1.5');
  await expect(speed).toHaveValue('1.5');

  const loop = page.getByLabel('Toggle loop');
  await expect(loop).toHaveAttribute('aria-pressed', 'false');
  await loop.click();
  await expect(loop).toHaveAttribute('aria-pressed', 'true');

  const zoom = page.getByLabel('Preview zoom');
  await zoom.selectOption('1');
  await expect(page.locator('.ms-preview-stage')).toHaveAttribute('data-zoom', '1');
  await zoom.selectOption('fit');
  await expect(page.locator('.ms-preview-stage')).toHaveAttribute('data-zoom', 'fit');

  // Guides menu + persistence + G cycling.
  await page.getByRole('button', { name: 'Guides' }).click();
  await page.getByRole('menuitemradio', { name: /All/ }).click();
  await expect(page.getByTestId('preview-overlays')).toHaveAttribute('data-guide-mode', 'all');
  await capture(page, 'desktop-16x9-guides');

  await page.reload();
  await expect(page.getByTestId('preview-overlays')).toHaveAttribute('data-guide-mode', 'all');
  await page.keyboard.press('g');
  await expect(page.getByTestId('preview-overlays')).toHaveCount(0);
  await page.keyboard.press('g');
  await expect(page.getByTestId('preview-overlays')).toHaveAttribute('data-guide-mode', 'safe');

  // Home/End/J/L navigation shortcuts.
  await page.keyboard.press('Home');
  await expect(clock).toHaveText('00:00:00:00');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(clock).toHaveText('00:00:00:10');
  await page.keyboard.press('End');
  await expect(clock).not.toHaveText('00:00:00:10');
  await page.keyboard.press('j');
  const afterJ = await clock.textContent();
  expect(afterJ).not.toBeNull();

  // Shortcuts help dialog opens on ? and closes on Escape.
  await page.keyboard.press('?');
  const helpDialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(helpDialog).toBeVisible();
  await capture(page, 'desktop-16x9-shortcuts');
  await page.keyboard.press('Escape');
  await expect(helpDialog).not.toBeVisible();
});

test('reel 9:16 social safe zone on desktop and portrait', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${ids[1]}`);
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText('Reel 9:16');
  await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
  await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:12');

  await page.getByRole('button', { name: 'Guides' }).click();
  const socialItem = page.getByRole('menuitemradio', { name: /Social 9:16 Safe/ });
  await expect(socialItem).toContainText('9:16');
  await socialItem.click();
  await expect(page.getByTestId('preview-overlays')).toHaveAttribute('data-guide-mode', 'social');
  await expect(page.locator('[data-guide="social-safe"]')).toBeVisible();
  await capture(page, 'desktop-9x16-social');

  // Switch to portrait 9:16 mobile viewport and frame counter mode.
  await page.setViewportSize({ width: 430, height: 932 });
  await page.getByLabel('Current timecode').click();
  await expect(page.getByLabel('Current timecode')).toHaveText(/^F 0042 \/ \d+$/);
  await capture(page, 'portrait-9x16-social');

  // Ensure transport bar does not overflow horizontally at 430px.
  const overflow = await page.locator('[data-testid="preview-transport"]').evaluate((el) => {
    return el.scrollWidth > el.clientWidth + 1;
  });
  expect(overflow).toBe(false);
});
