// From the repo root, run pnpm --filter @motion-studio/web e2e:evidence.
// Install Chromium once with pnpm --filter @motion-studio/web exec playwright install chromium.
// Uses a disposable home. Override MOTION_EVIDENCE_API_PORT and MOTION_EVIDENCE_WEB_PORT for parallel lanes.
// Add lane interactions after the summary check and save additional states with capture(page, 'unique-name').
// For a manual sample load with pnpm dev running, use node samples/load.mjs.
import { execFileSync } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ProjectResponseSchema } from '@motion-studio/core';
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
    // Show a settled title and the editable clip at the same frame in both presets.
    await page.locator('[data-clip]').first().press('Enter');
    await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:12');
    await capture(page, sample.file);
  });
}

test('history shortcuts respect text input and the new preset persists', async ({ page }) => {
  await page.goto('/');
  const summary = page.getByTestId('project-summary');
  await expect(summary).toContainText('3 clips');
  await page.keyboard.press('Control+z');
  await expect(summary).toContainText('0 clips');
  await page.keyboard.press('Meta+Shift+z');
  await expect(summary).toContainText('3 clips');
  await page.getByRole('button', { name: 'New project' }).click();
  const name = page.getByLabel('Project name');
  await name.fill('Working copy');
  const historyRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/undo')) historyRequests.push(request.url());
  });
  await name.press('Control+z');
  await name.fill('Working copy');
  await page.getByLabel(/9:16 · Portrait/).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(summary).toHaveText('9:16 · 30 fps · 0 clips');
  expect(historyRequests).toEqual([]);
  await page.reload();
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText(
    'Working copy',
  );
});

for (const viewport of [
  { name: 'desktop', width: 1440, height: 900, zoom: 3.25 },
  { name: 'portrait', width: 430, height: 932, zoom: 1 },
]) {
  test(`Mock title proposal on Launch · ${viewport.name}`, async ({ page }) => {
    // A fresh Launch per run keeps history and outstanding proposals independent.
    const [id] = loadSamples();
    const snapshot = async () => {
      const response = await page.request.get(`/api/projects/${id}`);
      expect(response.ok()).toBe(true);
      return ProjectResponseSchema.parse(await response.json());
    };
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(`/?project=${id}`);
    await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText(
      'Launch 16:9',
    );
    const before = await snapshot();
    const summary = page.getByTestId('project-summary');
    const chat = page.getByRole('region', { name: 'Agent chat' });
    const offer = chat.getByRole('article');
    const ghosts = page.locator('[data-ghost="true"]');
    const clips = page.locator('[data-clip]');
    const player = page.getByRole('region', { name: 'Preview' });
    const titles = [/text Scene 1/, /text Scene 2/, /text Scene 3/];
    // Fit all three scenes and seek behind Launch's transparent lower third.
    const zoom = page.getByLabel('Timeline zoom');
    await zoom.press('Home');
    for (let step = 0.25; step < viewport.zoom; step += 0.25) await zoom.press('ArrowRight');
    await expect(zoom).toHaveValue(String(viewport.zoom));
    await page.getByLabel('Seek timeline').click({ position: { x: 132 * viewport.zoom, y: 12 } });
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:04:12');
    await expect(player).not.toContainText('Scene 2');
    await chat.getByLabel('Agent', { exact: true }).selectOption('mock');
    await chat.getByLabel('Message').fill('Make a 3-scene intro with editable titles.');
    await chat.getByRole('button', { name: 'Send' }).click();
    await expect(offer).toContainText('3 clips changed');
    await expect(offer).toContainText('pending');
    await expect(ghosts).toHaveCount(0);
    await offer.getByRole('button', { name: 'Preview' }).click();
    await expect(offer).toContainText('Previewing');
    await expect(ghosts).toHaveText(titles);
    await expect(clips).toHaveCount(3);
    await expect(player).toContainText('Scene 2');
    expect(await snapshot()).toEqual(before);

    async function record(state: string) {
      // Chat is below the fold on portrait, so preserve both the conversation and the edit.
      if (viewport.name === 'portrait') {
        await chat.scrollIntoViewIfNeeded();
        await capture(page, `proposal-${state}-chat-portrait`);
        // Keep the overlay row fully visible beneath the sticky ruler and marker strip.
        await page.locator('.tl-scroll').evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await page.locator('.tl-tools').evaluate((el) => {
          el.scrollLeft = 0;
        });
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await capture(page, `proposal-${state}-${viewport.name}`);
    }
    await record('preview');
    await offer.getByRole('button', { name: 'Apply' }).click();
    await expect(offer).toContainText('applied');
    await expect(summary).toContainText('6 clips');
    await expect(ghosts).toHaveCount(0);
    await expect(clips).toHaveCount(6);
    await expect(page.locator('[data-clip][aria-pressed="true"]')).toHaveText(titles);
    await expect(player).toContainText('Scene 2');
    const applied = await snapshot();
    expect(applied.project.revision).toBe(before.project.revision + 1);
    expect(applied.canUndo).toBe(true);
    await record('applied');

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(summary).toContainText('3 clips');
    await expect(clips).toHaveCount(3);
    await expect(player).not.toContainText('Scene 2');
    const undone = await snapshot();
    expect(undone.project).toEqual({ ...before.project, revision: applied.project.revision + 1 });
    expect(undone.canRedo).toBe(true);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(summary).toContainText('6 clips');
    await expect(clips).toHaveCount(6);
    await expect(player).toContainText('Scene 2');
    expect((await snapshot()).project).toEqual({ ...applied.project, revision: undone.project.revision + 1 });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

// MOTION_RENDER_TESTS=1 pnpm --filter @motion-studio/web e2e:evidence
test('export Reel to MP4', async ({ page }) => {
  test.skip(process.env.MOTION_RENDER_TESTS !== '1', 'Requires a local Remotion renderer');
  test.setTimeout(135000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${ids[1]}`);
  await expect(page.getByLabel('Project', { exact: true }).locator('option:checked')).toHaveText('Reel 9:16');
  await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
  const button = page.getByRole('button', { name: 'Export', exact: true });
  const panel = page.getByRole('region', { name: 'MP4 export' });
  await button.click();
  await expect(button).toBeDisabled();
  const progress = panel.getByRole('progressbar');
  await expect
    .poll(async () => Number(await progress.getAttribute('value', { timeout: 2000 })), { timeout: 110000 })
    .toBeGreaterThan(0.35);
  await expect(panel).toContainText(/rendering|encoding/i);
  await capture(page, 'export-desktop');
  await page.setViewportSize({ width: 430, height: 932 });
  await expect(button).toBeDisabled();
  await capture(page, 'export-portrait');
  await expect(panel).toContainText('Export complete', { timeout: 120000 });
  await expect(button).toBeEnabled();
  const file = await panel.locator('code').innerText();
  expect(file).toMatch(/\.mp4$/);
  expect((await stat(file)).size).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'Dismiss export' }).click();
  await expect(panel).toHaveCount(0);
});
