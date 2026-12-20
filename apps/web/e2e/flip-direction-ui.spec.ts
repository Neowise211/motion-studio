// Evidence for flip direction control in the transition options panel.
// Run with `pnpm --filter @motion-studio/web exec playwright test e2e/flip-direction-ui.spec.ts`.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const outDir = fileURLToPath(new URL('../../../evidence/flip-direction-ui/', import.meta.url));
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

async function saved(page: Page, edit: () => Promise<unknown>) {
  const response = page.waitForResponse((r) => r.url().endsWith('/edits') && r.request().method() === 'POST');
  await edit();
  expect((await response).ok()).toBe(true);
}

for (const [index, sample] of [
  { name: 'desktop', width: 1440, height: 900, boundary: 90 },
  { name: 'portrait', width: 430, height: 932, boundary: 75 },
].entries()) {
  test(`flip direction ui ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    await page.getByLabel('Timeline zoom').fill('2');
    await page.getByLabel('Transition type').selectOption('flip');
    await saved(page, () => page.getByRole('button', { name: 'Add flip' }).first().click());
    const cut = page.getByRole('button', { name: /Remove flip/ });
    await expect(cut).toHaveCount(1);
    const frames = Number((await cut.getAttribute('title'))?.match(/(\d+)f/)?.[1]);
    expect(frames).toBeGreaterThan(4);
    const start = sample.boundary - frames;
    const mid = start + Math.round((frames - 1) / 2);

    await page.getByRole('button', { name: 'Edit flip options' }).click();
    const panel = page.getByRole('region', { name: 'Transition options' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/no extra options/)).toHaveCount(0);
    await expect(panel.getByLabel('Edge', { exact: true })).toHaveCount(0);
    await expect(panel.getByLabel('Easing', { exact: true })).toHaveCount(0);

    const direction = panel.getByLabel('Direction', { exact: true });
    await expect(direction).toHaveValue('right');
    await expect(direction.locator('option')).toHaveText([
      'Left (right to left)',
      'Right (left to right)',
      'Up (bottom to top)',
      'Down (top to bottom)',
    ]);

    // Seek to midpoint of the flip transition so both the panel and the mid-flip frame show up.
    await page.getByLabel('Seek timeline').click({ position: { x: mid * 2, y: 12 } });
    const seconds = Math.floor(mid / 30);
    const timecode = `00:00:${String(seconds).padStart(2, '0')}:${String(mid % 30).padStart(2, '0')}`;
    await expect(page.getByLabel('Current timecode')).toHaveText(timecode);

    // Switch to vertical flip (up) through a single transition.set command.
    await saved(page, () => direction.selectOption('up'));
    await expect(direction).toHaveValue('up');
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.screenshot({ path: `${outDir}flip-direction-up-${sample.name}.png` });
    await panel.screenshot({ path: `${outDir}flip-direction-panel-${sample.name}.png` });

    // Switch to down, then verify a single Undo restores up.
    await saved(page, () => direction.selectOption('down'));
    await expect(direction).toHaveValue('down');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(direction).toHaveValue('up');

    // Reset options removes options cleanly in one undoable command.
    await saved(page, () => panel.getByRole('button', { name: 'Reset options' }).click());
    await expect(direction).toHaveValue('right');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
