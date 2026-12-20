// Run with pnpm --filter @motion-studio/web exec playwright test transition-options.spec.ts
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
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

// Each edit is one request; wait for it so the next edit builds on the saved transition.
async function saved(page: Page, edit: () => Promise<unknown>) {
  const response = page.waitForResponse((r) => r.url().endsWith('/edits') && r.request().method() === 'POST');
  await edit();
  expect((await response).ok()).toBe(true);
}

async function field(page: Page, label: string, value: string) {
  const input = page.getByRole('region', { name: 'Transition options' }).getByLabel(label, { exact: true });
  await input.fill(value);
  await saved(page, () => input.blur());
}

async function stills(page: Page, start: number, frames: number, name: string) {
  for (const percent of [25, 50, 75]) {
    const target = start + Math.round(((frames - 1) * percent) / 100);
    await page.getByLabel('Seek timeline').click({ position: { x: target * 2, y: 12 } });
    const seconds = Math.floor(target / 30);
    const timecode = `00:00:${String(seconds).padStart(2, '0')}:${String(target % 30).padStart(2, '0')}`;
    await expect(page.getByLabel('Current timecode')).toHaveText(timecode);
    await page.screenshot({ path: `${root}evidence/${name}-${percent}.png` });
  }
}

for (const [index, sample] of [
  { name: 'desktop', width: 1440, height: 900, boundary: 90 },
  { name: 'portrait', width: 430, height: 932, boundary: 75 },
].entries()) {
  test(`transition options ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    await expect(page.getByTestId('project-summary')).toContainText('3 clips');
    // Two pixels per frame keeps the transition inside the narrow 9:16 window.
    await page.getByLabel('Timeline zoom').fill('2');
    await page.getByLabel('Transition type').selectOption('wave');
    await page.getByRole('button', { name: 'Add wave' }).first().click();
    const cut = page.getByRole('button', { name: /Remove wave/ });
    await expect(cut).toHaveCount(1);
    const frames = Number((await cut.getAttribute('title'))?.match(/(\d+)f/)?.[1]);
    expect(frames).toBeGreaterThan(4);
    const start = sample.boundary - frames;

    // Light-blue halftone band sweeping right to left.
    await page.getByRole('button', { name: 'Edit wave options' }).click();
    const panel = page.getByRole('region', { name: 'Transition options' });
    await saved(page, () => panel.getByLabel('Direction').selectOption('left'));
    await saved(page, () => panel.getByLabel('Edge', { exact: true }).selectOption('halftone'));
    await field(page, 'Edge colour', '#bfe6ff');
    await field(page, 'Edge colour 2', '#5fb4f5');
    await field(page, 'Edge width', '160');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await stills(page, start, frames, `transition-halftone-left-${sample.name}`);

    // Dark wave rising from the bottom with a bright blue rim.
    await saved(page, () => panel.getByLabel('Direction').selectOption('up'));
    await saved(page, () => panel.getByLabel('Edge', { exact: true }).selectOption('glow'));
    await field(page, 'Edge colour', '#3da5ff');
    await field(page, 'Edge width', '56');
    await stills(page, start, frames, `transition-glow-up-${sample.name}`);

    // One undo step per edit.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(panel.getByLabel('Edge width')).toHaveValue('160');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
