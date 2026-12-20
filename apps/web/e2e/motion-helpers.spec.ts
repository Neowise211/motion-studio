import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));

type Layer = { template: string; props: Record<string, unknown>; length?: number };
type Shot = { name: string; layers: Layer[]; at: number };

const POINTER_PATH = '-260,220@0; 90,-30@24 click; 120,70@44; 120,70@58 click';

const SHOTS: Shot[] = [
  {
    name: 'scribble-pencil',
    at: 0.115,
    layers: [
      {
        template: 'scribble',
        props: {
          shape: 'ellipseLoose',
          cursor: 'pencil',
          cursorAfter: 'hide',
          strokeWidth: 12,
          drawFrames: 40,
        },
        length: 90,
      },
    ],
  },
  {
    name: 'pointer-path',
    at: 0.115,
    layers: [{ template: 'pointer', props: { path: POINTER_PATH, size: 80 }, length: 90 }],
  },
  {
    name: 'waveform-bars-grow',
    at: 0.05,
    layers: [{ template: 'waveform', props: { grow: 'fromFlat', growFrames: 40 }, length: 120 }],
  },
  {
    name: 'waveform-dots',
    at: 0.5,
    layers: [{ template: 'waveform', props: { style: 'dots', barWidth: 10, count: 28 } }],
  },
  {
    name: 'waveform-line',
    at: 0.5,
    layers: [{ template: 'waveform', props: { style: 'line', barWidth: 10, height: 240 } }],
  },
  {
    name: 'waveform-divider',
    at: 0.5,
    layers: [{ template: 'waveform', props: { lineMode: true, blipWidth: 300, height: 160, barWidth: 8 } }],
  },
];

async function makeProject(page: Page, preset: string, shot: Shot) {
  const created = await page.request.post('/api/projects', { data: { name: shot.name, preset } });
  const { project } = await created.json();
  const commands: unknown[] = [];
  shot.layers.forEach((layer, i) => {
    commands.push({ op: 'track.add', id: `trk_mh${i}`, kind: 'overlay', name: `Layer ${i + 1}` });
    commands.push({
      op: 'clip.add',
      clip: {
        id: `clip_mh${i}`,
        kind: 'motion',
        trackId: `trk_mh${i}`,
        start: 0,
        length: layer.length ?? 120,
        component: { type: 'template', id: layer.template },
        props: layer.props,
        designDurationInFrames: layer.length ?? 120,
      },
    });
  });
  const edit = await page.request.post(`/api/projects/${project.id}/edits`, {
    data: {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: `req_${crypto.randomUUID()}`,
      label: shot.name,
      commands,
    },
  });
  expect(edit.ok()).toBe(true);
  return project.id as string;
}

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  for (const shot of SHOTS) {
    test(`motion helpers ${shot.name} ${sample.name}`, async ({ page }) => {
      const id = await makeProject(page, sample.preset, shot);
      await page.setViewportSize({ width: sample.width, height: sample.height });
      await page.goto(`/?project=${id}`);
      await expect(page.getByTestId('project-summary')).toContainText('1 clip');
      const seek = page.getByLabel('Seek timeline');
      const box = await seek.boundingBox();
      if (!box) throw new Error('timeline seek bar not visible');
      await seek.click({ position: { x: Math.max(2, box.width * shot.at), y: 12 } });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.screenshot({ path: `${root}evidence/helpers-${shot.name}-${sample.name}.png` });
    });
  }
}
