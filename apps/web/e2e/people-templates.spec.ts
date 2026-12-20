import { fileURLToPath } from 'node:url';
import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));

// A generated stand-in portrait (head and shoulders on a gradient), drawn on a canvas in the page. Never a photo.
async function portraitPng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D;
    const sky = g.createLinearGradient(0, 0, 400, 400);
    sky.addColorStop(0, '#fbbf24');
    sky.addColorStop(1, '#ec4899');
    g.fillStyle = sky;
    g.fillRect(0, 0, 400, 400);
    g.fillStyle = '#1e293b';
    g.beginPath();
    g.ellipse(200, 430, 170, 150, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fde2c8';
    g.beginPath();
    g.arc(200, 170, 85, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7c2d12';
    g.beginPath();
    g.arc(200, 140, 90, Math.PI, Math.PI * 2);
    g.fill();
    return canvas.toDataURL('image/png').split(',')[1] as string;
  });
  return Buffer.from(base64, 'base64');
}

type Layout = {
  avatar: [number, number];
  second: [number, number];
  stack: [number, number];
  bars: [number, number];
};
const scenes: {
  name: string;
  preset: '16:9' | '9:16';
  width: number;
  height: number;
  layout: Layout;
  size: number;
}[] = [
  {
    name: 'desktop',
    preset: '16:9',
    width: 1440,
    height: 900,
    size: 260,
    layout: { avatar: [-560, -90], second: [-120, -90], stack: [-340, 270], bars: [380, -90] },
  },
  {
    name: 'portrait',
    preset: '9:16',
    width: 430,
    height: 932,
    size: 300,
    layout: { avatar: [-120, -640], second: [0, -250], stack: [0, 140], bars: [0, 480] },
  },
];

for (const scene of scenes) {
  test(`people templates ${scene.name}`, async ({ page }) => {
    const created = await page.request.post('/api/projects', {
      data: { name: 'People', preset: scene.preset },
    });
    const { project } = await created.json();
    await page.setViewportSize({ width: scene.width, height: scene.height });
    await page.goto(`/?project=${project.id}`);
    await expect(page.getByRole('button', { name: 'Import media' })).toBeEnabled();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: await portraitPng(page),
    });
    await expect(page.getByRole('button', { name: 'portrait.png' }).first()).toBeVisible();

    await expect(page.getByTestId('project-summary')).toContainText('1 clip');
    const state = await (await page.request.get(`/api/projects/${project.id}`)).json();
    const asset = Object.values(state.project.assets as Record<string, { id: string }>)[0] as { id: string };
    const { size, layout } = scene;
    // One overlay track per layer (clips on a track may not overlap). The library buttons use the same commands.
    const layer = (template: string, props: Record<string, string | number | boolean>) => {
      const track = `trk_${crypto.randomUUID()}`;
      const fields = (TEMPLATE_CATALOG[template] as { fields: never }).fields;
      return [
        { op: 'track.add', id: track, kind: 'overlay', name: template },
        {
          op: 'clip.add',
          clip: {
            id: `clip_${crypto.randomUUID()}`,
            kind: 'motion',
            trackId: track,
            start: 0,
            length: 120,
            component: { type: 'template', id: template },
            props: materializeProps(fields, props),
            designDurationInFrames: 120,
          },
        },
      ];
    };
    const edit = await page.request.post(`/api/projects/${project.id}/edits`, {
      data: {
        projectId: project.id,
        expectedRevision: state.project.revision,
        requestId: `req_${crypto.randomUUID()}`,
        label: 'People',
        commands: [
          layer('background', {}),
          layer('avatar', {
            image: asset.id,
            name: 'Maya',
            size,
            x: layout.avatar[0],
            y: layout.avatar[1],
            speaking: 'right',
            cornerRadius: size * 0.28,
            shape: 'roundedSquare',
            exit: 'fall',
            exitStart: 96,
          }),
          layer('avatar', {
            initials: 'JR',
            color: '#f97316',
            name: 'Jordan',
            size,
            x: layout.second[0],
            y: layout.second[1],
            speaking: 'both',
            speakingStart: 8,
            enter: 'rise',
            exit: 'shrink',
            exitStart: 90,
          }),
          layer('avatarStack', {
            image1: asset.id,
            size: size * 0.55,
            x: layout.stack[0],
            y: layout.stack[1],
          }),
          layer('speakingIndicator', {
            x: layout.bars[0],
            y: layout.bars[1],
            bars: 9,
            height: 160,
            colorTo: '#06b6d4',
          }),
        ].flat(),
      },
    });
    expect(edit.ok(), await edit.text()).toBe(true);
    await page.reload();
    await expect(page.getByRole('alert')).toHaveCount(0);

    const seek = page.getByLabel('Seek timeline');
    await seek.press('Home');
    for (let i = 0; i < 5; i++) await seek.press('ArrowRight');
    await page.screenshot({ path: `${root}evidence/people-pop-${scene.name}.png` });
    for (let i = 0; i < 45; i++) await seek.press('ArrowRight');
    await page.screenshot({ path: `${root}evidence/people-speaking-${scene.name}.png` });
    for (let i = 0; i < 56; i++) await seek.press('ArrowRight');
    await page.screenshot({ path: `${root}evidence/people-exit-${scene.name}.png` });
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
