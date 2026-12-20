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

const typeText = {
  text: 'Send the blue cover to print, then check the proof with the team.',
  mode: 'none',
  cursor: false,
  highlight: 'blue cover',
  highlightColor: '#ffd166',
  highlight2: 'proof',
  highlightColor2: '#4cc9f0',
  annotate: 'circle',
  annotateWords: 'blue cover',
  annotateStart: 10,
  annotateFrames: 40,
  fontSize: 72,
  transparent: false,
  background: '#101014',
};

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  test(`word annotations mid-draw ${sample.name}`, async ({ page }) => {
    const { project } = await post('', { name: `Word annotations ${sample.name}`, preset: sample.preset });
    const clip = (id: string, template: string, props: unknown) => ({
      op: 'clip.add',
      clip: {
        id,
        kind: 'motion',
        trackId: 'trk_motion',
        start: 0,
        length: 90,
        component: { type: 'template', id: template },
        props,
        designDurationInFrames: 90,
      },
    });
    await post(`/${project.id}/edits`, {
      projectId: project.id,
      expectedRevision: project.revision,
      requestId: `req_${crypto.randomUUID()}`,
      label: 'Word annotations',
      commands: [
        { op: 'track.add', id: 'trk_motion', kind: 'overlay', name: 'Motion' },
        clip('clip_wordtext', 'typeText', typeText),
      ],
    });
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(
      `http://127.0.0.1:${process.env.MOTION_EVIDENCE_WEB_PORT ?? '15173'}/?project=${project.id}`,
    );
    const seek = page.getByLabel('Seek timeline');
    await seek.press('Home');
    for (let i = 0; i < 25; i++) await seek.press('ArrowRight');
    await expect(page.getByTestId('annotation-stroke').first()).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: `${root}evidence/word-annotations-${sample.name}.png` });
  });
}
