import { fileURLToPath } from 'node:url';
import { newId } from '@motion-studio/core';
import { expect, test } from '@playwright/test';
import launch from '../../../samples/launch.json' with { type: 'json' };
import reel from '../../../samples/reel.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../', import.meta.url));
const key = (id: string, at: number, value: number) => ({
  op: 'key.set',
  id,
  channel: 'rotateY',
  key: { at, value, ease: 'linear' },
});

for (const { name, width, height, source } of [
  { name: 'desktop', width: 1440, height: 900, source: launch },
  { name: 'portrait', width: 430, height: 932, source: reel },
]) {
  test(`3D flip evidence ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const created = await page.request.post('/api/projects', {
      data: { name: source.name, preset: source.preset },
    });
    const { project } = await created.json();
    const path = `/api/projects/${project.id}`;
    // A static print, imported through the same media endpoint as a user's poster.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Canvas unavailable');
      ctx.fillStyle = '#ff673e';
      ctx.fillRect(0, 0, 800, 1000);
      ctx.fillStyle = '#19132e';
      ctx.font = '900 178px sans-serif';
      ctx.fillText('ECHO', 42, 194);
      ctx.font = 'bold 28px monospace';
      ctx.fillText('SOUND STUDIES                    VOL. 04', 54, 952);
      for (let i = 0; i < 21; i++) {
        ctx.beginPath();
        ctx.ellipse(400, 554, 343, 106, (i * Math.PI) / 21, 0, 2 * Math.PI);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#19132e';
        ctx.stroke();
      }
      ctx.fillStyle = '#fff1c4';
      ctx.beginPath();
      ctx.arc(400, 554, 91, 0, 2 * Math.PI);
      ctx.fill();
      return canvas.toDataURL().split(',')[1] ?? '';
    });
    const upload = await page.request.post(`${path}/assets?name=echo.png`, {
      headers: { 'Content-Type': 'image/png' },
      data: Buffer.from(png, 'base64'),
    });
    await expect(upload).toBeOK();
    const { asset, revision } = await upload.json();
    const trackId = 'trk_turn';
    const wave = (id: string, start: number, length: number) => ({
      op: 'clip.add',
      clip: {
        id,
        start,
        length,
        trackId,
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
        designDurationInFrames: length,
      },
    });
    const poster = (id: string, start: number, length: number) => ({
      op: 'clip.add',
      clip: {
        id,
        start,
        length,
        trackId,
        kind: 'image',
        assetId: asset.id,
        values: { scale: name === 'desktop' ? 0.79 : 0.83 },
      },
    });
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
          { op: 'track.add', id: trackId, kind: 'overlay', name: 'Card turn' },
          wave('clip_wave', 0, 21),
          poster('clip_poster', 21, 21),
          key('clip_wave', 0, 0),
          key('clip_wave', 20, 90),
          key('clip_poster', 0, -90),
          key('clip_poster', 20, 0),
          wave('clip_front', 42, 33),
          poster('clip_back', 50, 40),
          {
            op: 'transition.set',
            transition: { id: 'trn_flip', left: 'clip_front', right: 'clip_back', frames: 25, kind: 'flip' },
          },
        ],
      },
    });
    await expect(response).toBeOK();
    await page.goto(`/?project=${project.id}`);
    await expect(page.getByTestId('project-summary')).toContainText('8 clips');
    await page.getByLabel('Keyframe channel').selectOption('rotateY');
    await page.getByLabel('Transition type').selectOption('flip');
    const seek = page.getByLabel('Seek timeline');
    const player = page.getByRole('region', { name: 'Preview' });
    let previous = 0;
    for (const [frame, label, angle] of [
      [0, 'rotateY-0', 0],
      [31, 'rotateY-31', -45],
      [41, 'rotateY-41', 0],
      [56, 'flip-25pct', -67.5],
      [62, 'flip-50pct', -45],
      [68, 'flip-75pct', -22.5],
    ] as const) {
      for (; previous < frame; previous++) await seek.press('ArrowRight');
      await expect(page.getByLabel('Current timecode')).toHaveText(
        `00:00:0${Math.floor(frame / 30)}:${String(frame % 30).padStart(2, '0')}`,
      );
      if (angle) await expect(player.locator(`[style*="rotateY(${angle}deg)"]`)).toHaveCount(1);
      if (frame)
        await player
          .locator('img')
          .first()
          .evaluate((img) => img.decode());
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${root}evidence/pr-74/${label}-${name}.png` });
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
