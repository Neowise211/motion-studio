import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import launch from '../../../samples/launch.json' with { type: 'json' };
import reel from '../../../samples/reel.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../evidence/', import.meta.url));

for (const sample of [
  { source: launch, file: 'desktop', width: 1440, height: 900 },
  { source: reel, file: 'portrait', width: 430, height: 932 },
]) {
  const { name, preset, commands } = sample.source;
  test(`centre and offset in ${name}`, async ({ page }) => {
    const created = await page.request.post('/api/projects', { data: { name, preset } });
    const { project } = await created.json();
    const portrait = sample.file === 'portrait';
    const x = portrait ? 200 : 350;
    const y = -180;
    function layer(id: string, props: object, key = id) {
      const trackId = `trk_${key}`;
      return [
        { op: 'track.add', id: trackId, kind: 'overlay', name: key },
        {
          op: 'clip.add',
          clip: {
            id: `clip_${key}`,
            trackId,
            kind: 'motion',
            start: 0,
            length: 90,
            designDurationInFrames: 90,
            component: { type: 'template', id },
            props,
          },
        },
      ];
    }
    const edited = await page.request.post(`/api/projects/${project.id}/edits`, {
      data: {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: `req_${randomUUID()}`,
        label: 'Centre and offset',
        commands: [
          ...commands,
          ...layer('halftone', {
            fit: 'frame',
            mode: 'uniform',
            cell: 30,
            angle: 0,
            density: 0.14,
            paperColor: '#192039',
            inkColor: '#52597e',
            reveal: 'none',
          }),
          ...layer('appWindow', {
            width: portrait ? 940 : 1240,
            title: 'Workspace',
            entrance: 'none',
            bodyFrom: '#e9e5ff',
            bodyTo: '#b1a2ea',
            footer: true,
          }),
          ...layer('imageCard', {
            float: 0,
            entrance: 'none',
            width: portrait ? 660 : 850,
            height: 360,
            label: 'Status',
            background: '#564399',
            borderColor: '#9184cd',
          }),
          ...layer('pill', { label: 'Ready', dotColorOff: '#16b785' }),
          ...layer(
            'pill',
            {
              label: 'Preview',
              scale: 1.5,
              x,
              y,
              dot: false,
              chevron: true,
              background: '#282442',
              color: '#ffffff',
            },
            'offset',
          ),
        ],
      },
    });
    await expect(edited).toBeOK();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    const stage = page.locator('.ms-preview-stage');
    await expect(stage.getByText('Ready', { exact: true })).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}position-${sample.file}.png` });
    if (!portrait) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.addStyleTag({
        content:
          '.ms-preview-stage {position:fixed!important; inset:0!important; width:1920px!important; height:1080px!important; padding:0!important; border:0!important; z-index:9999}',
      });
      await expect
        .poll(() =>
          stage
            .locator('svg')
            .first()
            .evaluate((el) => el.parentElement?.parentElement?.getBoundingClientRect().width),
        )
        .toBe(1920);
      await stage.screenshot({ path: `${root}position-still.png` });
    }
    const boxes = await stage.locator('div[style*="translate: -50% -50%"]').evaluateAll((nodes) =>
      nodes.map((el) => {
        const b = el.getBoundingClientRect();
        const p = el.parentElement?.getBoundingClientRect();
        if (!p) throw new Error('Missing layer');
        return [(b.x + b.width / 2 - p.x) / p.width, (b.y + b.height / 2 - p.y) / p.height];
      }),
    );
    expect(boxes).toHaveLength(5);
    for (const [i, box] of boxes.entries()) {
      expect(box[0]).toBeCloseTo(0.5 + (i === 4 ? x / project.width : 0), 4);
      expect(box[1]).toBeCloseTo(0.5 + (i === 4 ? y / project.height : 0), 4);
    }
  });
}
