// Evidence for the template library (ADR-013): the Library lists templates by category, a click adds one as an
// editable clip, and the Inspector edits its fields. Run like evidence.spec.ts.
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
  { name: 'Launch 16:9', file: 'templates-desktop', width: 1440, height: 900 },
  { name: 'Reel 9:16', file: 'templates-portrait', width: 430, height: 932 },
].entries()) {
  test(`template library in ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    const summary = page.getByTestId('project-summary');
    await expect(summary).toContainText('3 clips');
    const section = page.getByRole('region', { name: 'Shapes templates' });
    await section.getByRole('button', { name: /Background/ }).click();
    await expect(summary).toContainText('4 clips');
    const fill = page.getByLabel('Fill');
    await fill.selectOption('linear');
    await expect(fill).toHaveValue('linear');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
  });
}
