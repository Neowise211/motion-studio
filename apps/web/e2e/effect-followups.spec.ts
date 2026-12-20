// Evidence for effect follow-ups: directional 3D flip transitions and scaled pill overflow clamping.
// Run with `pnpm --filter @motion-studio/web exec playwright test e2e/effect-followups.spec.ts`.
import { fileURLToPath } from 'node:url';
import { newId } from '@motion-studio/core';
import { expect, test } from '@playwright/test';
import launch from '../../../samples/launch.json' with { type: 'json' };
import reel from '../../../samples/reel.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../evidence/effect-followups/', import.meta.url));
const LONG_LABEL = 'Long status label clipped cleanly inside';

const DIRECTIONS = [
  { direction: 'right', outTransform: 'rotateY(45deg)', inTransform: 'rotateY(-45deg)' },
  { direction: 'left', outTransform: 'rotateY(-45deg)', inTransform: 'rotateY(45deg)' },
  { direction: 'up', outTransform: 'rotateX(45deg)', inTransform: 'rotateX(-45deg)' },
  { direction: 'down', outTransform: 'rotateX(-45deg)', inTransform: 'rotateX(45deg)' },
] as const;

for (const { name, width, height, source } of [
  { name: 'desktop', width: 1440, height: 900, source: launch },
  { name: 'portrait', width: 430, height: 932, source: reel },
]) {
  test(`flip directions evidence ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const created = await page.request.post('/api/projects', {
      data: { name: source.name, preset: source.preset },
    });
    const { project } = await created.json();
    const path = `/api/projects/${project.id}`;
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Canvas unavailable');
      ctx.fillStyle = '#ff673e';
      ctx.fillRect(0, 0, 800, 1000);
      ctx.fillStyle = '#19132e';
      ctx.font = '900 140px sans-serif';
      ctx.fillText('CARD', 180, 210);
      ctx.font = 'bold 28px monospace';
      ctx.fillText('BACK SIDE           FRAME CHECK', 110, 930);
      ctx.fillStyle = '#fff1c4';
      ctx.beginPath();
      ctx.arc(400, 540, 170, 0, 2 * Math.PI);
      ctx.fill();
      return canvas.toDataURL().split(',')[1] ?? '';
    });
    const upload = await page.request.post(`${path}/assets?name=card.png`, {
      headers: { 'Content-Type': 'image/png' },
      data: Buffer.from(png, 'base64'),
    });
    await expect(upload).toBeOK();
    const { asset, revision: uploadedRevision } = await upload.json();
    let revision = uploadedRevision;

    const response = await page.request.post(`${path}/edits`, {
      data: {
        projectId: project.id,
        requestId: newId('req'),
        expectedRevision: revision,
        commands: [
          ...source.commands,
          { op: 'track.add', id: 'trk_base', kind: 'overlay', name: 'Backdrop' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_base',
              trackId: 'trk_base',
              start: 0,
              length: 90,
              kind: 'motion',
              component: { type: 'template', id: 'background' },
              props: { mode: 'radial', color: '#31294a', color2: '#0b0915' },
              designDurationInFrames: 90,
            },
          },
          { op: 'track.add', id: 'trk_flip', kind: 'overlay', name: 'Flip' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_front',
              start: 0,
              length: 75,
              trackId: 'trk_flip',
              kind: 'motion',
              component: { type: 'template', id: 'waveform' },
              props: {
                count: 40,
                barWidth: 15,
                gap: 7,
                height: 620,
                amplitude: 1,
                colorFrom: '#fff1c4',
                colorTo: '#ff673e',
              },
              designDurationInFrames: 75,
            },
          },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_back',
              start: 50,
              length: 40,
              trackId: 'trk_flip',
              kind: 'image',
              assetId: asset.id,
              values: { scale: name === 'desktop' ? 0.79 : 0.83 },
            },
          },
          {
            op: 'transition.set',
            transition: {
              id: 'trn_flip',
              left: 'clip_front',
              right: 'clip_back',
              frames: 25,
              kind: 'flip',
              options: { direction: 'right' },
            },
          },
        ],
      },
    });
    await expect(response).toBeOK();
    revision = (await response.json()).revision;

    await page.goto(`/?project=${project.id}`);
    await expect(page.getByTestId('project-summary')).toContainText('6 clips');
    const seek = page.getByLabel('Seek timeline');
    const player = page.getByRole('region', { name: 'Preview' });

    for (let i = 0; i < 62; i++) await seek.press('ArrowRight');
    await expect(page.getByLabel('Current timecode')).toHaveText('00:00:02:02');

    for (const { direction, outTransform, inTransform } of DIRECTIONS) {
      const edit = await page.request.post(`${path}/edits`, {
        data: {
          projectId: project.id,
          requestId: newId('req'),
          expectedRevision: revision,
          commands: [
            {
              op: 'transition.set',
              transition: {
                id: 'trn_flip',
                left: 'clip_front',
                right: 'clip_back',
                frames: 25,
                kind: 'flip',
                options: { direction },
              },
            },
          ],
        },
      });
      await expect(edit).toBeOK();
      revision = (await edit.json()).revision;
      await expect(player.locator(`[style*="${outTransform}"]`)).toHaveCount(1);
      await expect(player.locator(`[style*="${inTransform}"]`)).toHaveCount(1);
      await player
        .locator('img')
        .first()
        .evaluate((img) => img.decode());
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${root}flip-${direction}-${name}.png` });
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test(`pill overflow clamp evidence ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const created = await page.request.post('/api/projects', {
      data: { name: source.name, preset: source.preset },
    });
    const { project } = await created.json();
    const path = `/api/projects/${project.id}`;
    const response = await page.request.post(`${path}/edits`, {
      data: {
        projectId: project.id,
        requestId: newId('req'),
        expectedRevision: project.revision,
        commands: [
          ...source.commands,
          { op: 'track.add', id: 'trk_pill', kind: 'overlay', name: 'Pill' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_pill',
              trackId: 'trk_pill',
              start: 0,
              length: 90,
              kind: 'motion',
              component: { type: 'template', id: 'pill' },
              props: {
                label: LONG_LABEL,
                scale: 4,
                switchAt: 0,
                pressAt: 0,
                chevron: true,
                dot: true,
              },
              designDurationInFrames: 90,
            },
          },
        ],
      },
    });
    await expect(response).toBeOK();
    await page.goto(`/?project=${project.id}`);
    const stage = page.locator('.ms-preview-stage');
    await expect(stage.getByText(LONG_LABEL, { exact: true })).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
    const bounds = await stage.evaluate((el) => {
      const frame = el.querySelector('div[style*="overflow: hidden"]');
      const pill = el.querySelector('div[style*="translate: -50% -50%"]');
      if (!frame || !pill) throw new Error('Missing frame or pill');
      const f = frame.getBoundingClientRect();
      const p = pill.getBoundingClientRect();
      const label = pill.querySelector('span[style*="text-overflow: ellipsis"]');
      return {
        frameWidth: f.width,
        pillWidth: p.width,
        pillLeft: p.left,
        pillRight: p.right,
        frameLeft: f.left,
        frameRight: f.right,
        overflowing: label ? label.scrollWidth > label.clientWidth : false,
      };
    });
    expect(bounds.pillWidth).toBeLessThanOrEqual(bounds.frameWidth + 1);
    expect(bounds.pillLeft).toBeGreaterThanOrEqual(bounds.frameLeft - 1);
    expect(bounds.pillRight).toBeLessThanOrEqual(bounds.frameRight + 1);
    expect(bounds.overflowing).toBe(true);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}pill-overflow-${name}.png` });
  });
}
