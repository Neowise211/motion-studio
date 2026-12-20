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
  mode: 'none',
  cursor: false,
  fontSize: 84,
  transparent: false,
  background: '#101014',
};

// Each scene is shot at the listed clip frames (clip-local, 30 fps).
const scenes = [
  {
    name: 'rise-fall',
    frames: [8, 20, 95, 104],
    props: {
      ...common,
      text: 'Ship the whole story in one take.',
      enter: 'rise',
      enterStagger: 5,
      exit: 'fall',
      exitStart: 90,
      highlight: 'whole story',
    },
  },
  {
    name: 'unfold-collapse',
    frames: [6, 14, 30, 60, 88, 96],
    props: {
      ...common,
      text: 'Fold the line open.',
      enter: 'unfold',
      enterStagger: 6,
      exit: 'collapse',
      exitStart: 80,
      annotate: 'underline',
      annotateWords: 'line open',
      annotateStart: 30,
    },
  },
  {
    name: 'spread',
    frames: [60, 96, 104],
    props: {
      ...common,
      text: 'Make room for the pictures.',
      enter: 'pop',
      exit: 'spread',
      exitStart: 90,
      exitDistance: 200,
      align: 'center',
    },
  },
  {
    name: 'emphasis',
    frames: [4, 20, 50, 70],
    props: {
      ...common,
      text: 'Make every frame count.',
      enter: 'bounce',
      emphasisWords: 'every',
      emphasisScale: 1.9,
      emphasisAt: 14,
      emphasisFirst: true,
      highlight: 'every',
    },
  },
  {
    name: 'letters-blur',
    frames: [6, 18, 40],
    props: { ...common, text: 'Sharpen up.', enter: 'blur', enterUnit: 'letter', enterStagger: 2 },
  },
];

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  for (const scene of scenes) {
    test(`text motion ${scene.name} ${sample.name}`, async ({ page }) => {
      const { project } = await post('', { name: `Text motion ${scene.name}`, preset: sample.preset });
      await post(`/${project.id}/edits`, {
        projectId: project.id,
        expectedRevision: project.revision,
        requestId: `req_${crypto.randomUUID()}`,
        label: 'Text motion',
        commands: [
          { op: 'track.add', id: 'trk_motion', kind: 'overlay', name: 'Motion' },
          {
            op: 'clip.add',
            clip: {
              id: 'clip_motiontext',
              kind: 'motion',
              trackId: 'trk_motion',
              start: 0,
              length: 120,
              component: { type: 'template', id: 'typeText' },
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
        await page.waitForTimeout(150);
        await expect(page.getByRole('alert')).toHaveCount(0);
        if (scene.props.annotate && frame >= 30 && frame < 80)
          await expect(page.getByTestId('annotation-stroke').first()).toBeVisible();
        await page.screenshot({
          path: `${root}evidence/text-motion-${scene.name}-f${frame}-${sample.name}.png`,
        });
      }
    });
  }
}
