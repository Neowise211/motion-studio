// Evidence for Lane U interface and image templates. Run with MOTION_EVIDENCE_API_PORT and MOTION_EVIDENCE_WEB_PORT.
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
  { name: 'Desktop', file: 'interface-desktop', width: 1440, height: 900 },
  { name: 'Portrait', file: 'interface-portrait', width: 430, height: 932 },
].entries()) {
  test(`interface templates in ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    await page.locator('input[type="file"]').setInputFiles(`${root}apps/web/e2e/fixtures/interface.jpg`);
    await page.waitForTimeout(3000);
    let count = 3;
    for (const [category, names] of [
      ['Interface templates', ['App window', 'Pill']],
      ['Image templates', ['Image card', 'Halftone']],
    ] as const) {
      const section = page.getByRole('region', { name: category });
      for (const name of names) {
        await section.getByRole('button', { name: new RegExp(name) }).click();
        count += 1;
        await expect(page.locator('.motion-inspector strong')).toContainText(name);
        await expect(page.getByTestId('project-summary')).toContainText(`${count} clips`);
        if (name === 'Image card' || name === 'Halftone') {
          const image = page
            .locator('.motion-inspector select')
            .filter({ has: page.locator('option', { hasText: 'None' }) })
            .first();
          if ((await image.locator('option').count()) > 1) await image.selectOption({ index: 1 });
        }
      }
    }
    await expect(page.getByTestId('project-summary')).toContainText('7 clips');
    for (let i = 0; i < 48; i++) await page.keyboard.press('Shift+ArrowRight');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
  });
}
