import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const api = `http://127.0.0.1:${process.env.MOTION_EVIDENCE_API_PORT ?? '14317'}/api/projects`;

async function post(path: string, body: unknown) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json() as Promise<{ project: { id: string; revision: number } }>;
}

const common = {
  transparent: false,
  background: '#101014',
  fontFamily: 'Figtree',
  fontWeight: '600',
  fontSize: 96,
};

const scenes = [
  {
    name: 'letters',
    frames: [0, 20, 32, 42, 90],
    props: {
      ...common,
      from: 'launch',
      to: 'Ready when you are: launch.',
      mode: 'letters',
      morphStart: 20,
      morphFrames: 30,
      stagger: 1,
      overshoot: 0.85,
      fromColor: '#ffffff',
      toColor: '#ffffff',
      highlight: 'launch.',
      highlightColor: '#ffd166',
    },
  },
  {
    name: 'words',
    frames: [0, 32, 70],
    props: {
      ...common,
      from: 'Simple notes',
      to: 'Clear notes for the team.',
      mode: 'words',
      morphStart: 20,
      morphFrames: 28,
      stagger: 3,
      overshoot: 0.85,
      fromColor: '#e2e8f0',
      toColor: '#ffffff',
      highlight: 'Clear notes',
      highlightColor: '#38bdf8',
    },
  },
  {
    name: 'anagram',
    frames: [10, 34, 65],
    props: {
      ...common,
      from: 'listen',
      to: 'silent',
      mode: 'letters',
      morphStart: 18,
      morphFrames: 30,
      stagger: 1.5,
      overshoot: 1.0,
      fontSize: 120,
      fromColor: '#cbd5e1',
      toColor: '#ffffff',
      highlight: '',
    },
  },
];

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  for (const scene of scenes) {
    test(`text morph ${scene.name} ${sample.name}`, async ({ page }) => {
      const { project } = await post('', { name: `Text morph ${scene.name}`, preset: sample.preset });
      await post(`/${project.id}/edits`, {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: `req_${crypto.randomUUID()}`,
        label: 'Text morph',
        commands: [
          { op: 'track.add', id: 'trk_morph', kind: 'overlay', name: 'Morph' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_morph',
              kind: 'motion',
              trackId: 'trk_morph',
              start: 0,
              length: 120,
              component: { type: 'template', id: 'textMorph' },
              props: scene.props,
              designDurationInFrames: 120,
            },
          },
        ],
      });
      await page.setViewportSize({ width: sample.width, height: sample.height });
      await page.goto(
        `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173'}/?project=${project.id}`,
      );
      const seek = page.getByLabel('Seek timeline');
      await seek.press('Home');
      let at = 0;
      for (const frame of scene.frames) {
        for (; at < frame; at++) await seek.press('ArrowRight');
        await page.waitForTimeout(180);
        await expect(page.getByRole('alert')).toHaveCount(0);
        await page.screenshot({
          path: `${root}evidence/text-morph-${scene.name}-f${frame}-${sample.name}.png`,
        });
      }
    });
  }
}

test('text morph close-up player stage', async ({ page }) => {
  const { project } = await post('', { name: 'Text morph closeup', preset: '16:9' });
  await post(`/${project.id}/edits`, {
    projectId: project.id,
    expectedRevision: project.revision,
    requestId: `req_${crypto.randomUUID()}`,
    label: 'Text morph closeup',
    commands: [
      { op: 'track.add', id: 'trk_morph', kind: 'overlay', name: 'Morph' },
      {
        op: 'clip.add',
        clip: {
          id: 'clip_morph',
          kind: 'motion',
          trackId: 'trk_morph',
          start: 0,
          length: 120,
          component: { type: 'template', id: 'textMorph' },
          props: scenes[0].props,
          designDurationInFrames: 120,
        },
      },
    ],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173'}/?project=${project.id}`,
  );
  const seek = page.getByLabel('Seek timeline');
  await seek.press('Home');
  const stage = page.getByTestId('text-morph-root');
  await expect(stage).toBeVisible();
  let at = 0;
  for (const frame of [19, 20, 32, 42, 71, 72]) {
    for (; at < frame; at++) await seek.press('ArrowRight');
    await page.waitForTimeout(180);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await stage.screenshot({
      path: `${root}evidence/text-morph-closeup-f${frame}.png`,
    });
  }
});
