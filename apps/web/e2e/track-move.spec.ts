import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import launch from '../../../samples/launch.json' with { type: 'json' };
import reel from '../../../samples/reel.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../', import.meta.url));

for (const sample of [
  { source: launch, file: 'track-move-desktop', width: 1440, height: 900 },
  { source: reel, file: 'track-move-portrait', width: 430, height: 932 },
]) {
  const { name, preset, commands } = sample.source;
  test(`track move in ${name}`, async ({ page }) => {
    const created = await page.request.post('/api/projects', { data: { name, preset } });
    const { project } = await created.json();
    // Put a lower third behind the opaque sample title so reordering reveals it.
    const edited = await page.request.post(`/api/projects/${project.id}/edits`, {
      data: {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: `req_${randomUUID()}`,
        label: name,
        commands: [
          { op: 'track.add', id: 'trk_label', name: 'Label', kind: 'overlay' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_label',
              kind: 'motion',
              trackId: 'trk_label',
              start: 0,
              length: 75,
              component: { type: 'builtin', id: 'lowerThird' },
              props: { name: 'Field notes', role: 'Volume 01', accent: '#65dfca' },
              designDurationInFrames: 75,
            },
          },
          ...commands,
        ],
      },
    });
    await expect(edited).toBeOK();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    const rows = page.locator('.tl-row[data-track] .tl-header strong');
    const initial = ['Motion', 'Label', 'Captions', 'Audio', 'Overlay', 'Video'];
    const moved = ['Label', 'Motion', ...initial.slice(2)];
    await expect(rows).toHaveText(initial);
    await page.locator('[data-track="trk_motion"] [data-clip]').first().press('Enter');
    await page.getByLabel('Seek timeline').click({ position: { x: 168, y: 12 } });
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:01:12');
    const label = page.getByLabel(/^Track Label\./);
    await label.locator('strong').dragTo(page.locator('.tl-keys .tl-lane'));
    await expect(rows).toHaveText(moved);
    await label.press('Alt+ArrowDown');
    await expect(rows).toHaveText(initial);
    await label.press('Alt+ArrowUp');
    await expect(rows).toHaveText(moved);
    await expect(page.locator('.ms-preview').getByText('Field notes')).toBeVisible();
    await page.screenshot({ path: `${root}evidence/${sample.file}.png` });
  });
}
