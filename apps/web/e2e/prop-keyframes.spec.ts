import { fileURLToPath } from 'node:url';
import { newId } from '@motion-studio/core';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));

// A waveform whose amplitude is keyed 0 -> 1 -> 0 over 90 frames. Stills at frame 0, 45 and 89.
for (const sample of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'portrait', width: 430, height: 932 },
]) {
  test(`keyed waveform amplitude ${sample.name}`, async ({ page }) => {
    const created = await page.request.post('/api/projects', { data: { name: 'Prop keys', preset: '16:9' } });
    const { project } = await created.json();
    const overlay = project.tracks.find((t: { kind: string }) => t.kind === 'overlay').id;
    const key = (at: number, value: number) => ({
      op: 'key.set',
      id: 'clip_wave',
      channel: 'prop:amplitude',
      key: { at, value, ease: 'easeInOut' },
    });
    const edit = await page.request.post(`/api/projects/${project.id}/edits`, {
      data: {
        projectId: project.id,
        requestId: newId('req'),
        expectedRevision: project.revision,
        commands: [
          {
            op: 'clip.add',
            clip: {
              id: 'clip_wave',
              kind: 'motion',
              trackId: overlay,
              start: 0,
              in: 0,
              length: 90,
              values: {},
              keys: {},
              component: { type: 'template', id: 'waveform' },
              props: {},
              designDurationInFrames: 90,
            },
          },
          key(0, 0),
          key(45, 1),
          key(89, 0),
        ],
      },
    });
    expect(edit.ok()).toBe(true);
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    await expect(page.getByTestId('project-summary')).toContainText('1 clip');
    const seek = page.getByLabel('Seek timeline');
    const amplitude = page.getByRole('spinbutton', { name: 'amplitude', exact: true });
    await seek.press('Home');
    await page.locator('[data-clip]').first().click();
    await expect(page.getByRole('button', { name: 'Remove amplitude keyframe' })).toBeVisible();
    await amplitude.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${root}evidence/prop-keys-frame0-${sample.name}.png` });
    for (let i = 0; i < 45; i++) await seek.press('ArrowRight');
    await expect(amplitude).toHaveValue('1');
    await page.screenshot({ path: `${root}evidence/prop-keys-frame45-${sample.name}.png` });
    for (let i = 0; i < 44; i++) await seek.press('ArrowRight');
    await expect(amplitude).toHaveValue('0');
    await page.screenshot({ path: `${root}evidence/prop-keys-frame89-${sample.name}.png` });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
