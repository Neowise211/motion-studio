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
  { name: 'desktop', file: 'annotate-desktop', width: 1440, height: 900 },
  { name: 'portrait', file: 'annotate-portrait', width: 430, height: 932 },
].entries()) {
  test(`annotation templates in ${sample.name}`, async ({ page }) => {
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${ids[index]}`);
    const section = page.getByRole('region', { name: 'Annotate templates' });
    for (const name of ['Scribble', 'Pointer', 'Checkbox']) {
      await section.getByRole('button', { name: new RegExp(name) }).click();
    }
    await expect(page.getByTestId('project-summary')).toContainText('6 clips');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
  });
}
