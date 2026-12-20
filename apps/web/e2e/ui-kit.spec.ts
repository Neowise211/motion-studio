import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// Evidence for the UI kit (icon + uiPanel templates): each example from the manifest, in the Player, desktop
// 1440x900 (16:9 project) and 9:16 430x932 (9:16 project). Screenshots go to evidence/ui-kit-*.png.
const root = fileURLToPath(new URL('../../../', import.meta.url));
test.use({ deviceScaleFactor: 2 });
const api = `http://127.0.0.1:${process.env.MOTION_EVIDENCE_API_PORT ?? '14317'}/api/projects`;

type Scene = {
  file: string;
  panel: Record<string, string | number | boolean>;
  icons?: Array<Record<string, string | number | boolean>>;
};

const scenes: Scene[] = [
  {
    file: 'channel',
    panel: {
      width: 1100,
      content:
        ':hash: **launch-plans** ~48 members~\n---\n@avatar:2 **Maya** ~11:42 AM~ | Draft is ready, @Sam can you review?\n@avatar:5 **Sam** ~11:44 AM~ | On it :check:',
      revealStagger: 8,
    },
  },
  {
    file: 'menu',
    panel: {
      width: 520,
      fontSize: 32,
      content:
        '> :pencil: Rename channel\n> :users: Invite people\n> :star: Add to favourites\n> :bell: Mute notifications\n---\n> :close: Leave channel',
      highlightRow: 3,
      highlightAt: 20,
    },
  },
  {
    file: 'dialog',
    panel: {
      width: 760,
      chrome: 'header',
      title: 'Leave channel?',
      content:
        'You will stop getting messages from this channel. You can rejoin at any time.\n\n(Cancel) (!Leave!)',
    },
  },
  {
    file: 'callbar',
    panel: {
      width: 1300,
      radius: 60,
      fontSize: 32,
      background: '#1f2430',
      textColor: '#f4f4f6',
      mutedColor: '#9aa0ae',
      borderColor: '#343b4b',
      content: '{mic video screen smile | hand} [[Call: On v]] (!Leave!)',
    },
  },
  {
    file: 'thread',
    panel: {
      width: 820,
      chrome: 'header',
      title: 'Thread',
      content:
        '@avatar:3 **Priya** ~9:03 AM~ | Notes from the sync are in the doc.\n--- New\n@avatar:6 **Leo** ~9:10 AM~ | Thanks, adding my part now.\n[card :canvas: **Sprint notes** ~Last viewed today~]',
    },
  },
  {
    file: 'notes',
    panel: {
      width: 1000,
      chrome: 'window',
      title: 'Notes',
      content:
        '# Sprint notes\n:star: **Summary**\nShip the new onboarding flow, ping @Maya for copy.\n[x] Write the announcement\n[ ] Record the demo\n- Collect feedback from the beta group',
    },
  },
  {
    // Several avatars on one row (call tiles); the unresolved image id shows a placeholder, never its text.
    file: 'calltiles',
    panel: {
      width: 1100,
      content:
        '@avatar:2 **Mae**   @avatar:5 **Ravi**   @img:ast_missing **Noor**\n~Three people in the call~',
    },
  },
  {
    // Text with buttons and an icon group on the same row.
    file: 'inline',
    panel: {
      width: 1100,
      chrome: 'header',
      title: 'Start call',
      content: '**Zoom** {minus plus}\nEveryone ready? (Cancel) (*Start*)\nPlans for today (!Leave!)',
    },
  },
  {
    file: 'icons',
    // A small panel with the whole icon set on one toolbar-like grid, plus three icon clips on top.
    panel: {
      width: 1100,
      content:
        '{hash chevronDown chevronRight close minus plus pencil expand headphones mic micOff}\n{video screen hand smile more list search star heart check checkSquare}\n{square doc canvas thread bell send user users record}',
      enter: 'none',
    },
    icons: [
      { name: 'mic', background: 'circle', size: 72, x: -100, y: 200, enter: 'none' },
      { name: 'heart', filled: true, color: '#ef4444', size: 72, x: 0, y: 200, enter: 'none' },
      {
        name: 'record',
        color: '#ef4444',
        background: 'rounded',
        backgroundColor: '#1f2430',
        size: 72,
        x: 160,
        y: 250,
        enter: 'none',
      },
    ],
  },
];

async function post(path: string, body: unknown) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json() as Promise<{ project: { id: string; revision: number } }>;
}

async function makeProject(preset: string, scene: Scene) {
  const { project } = await post('', { name: `UI kit ${scene.file}`, preset });
  const clip = (id: string, template: string, props: object, trackId: string) => ({
    op: 'clip.add',
    clip: {
      id,
      kind: 'motion',
      trackId,
      start: 0,
      length: 120,
      component: { type: 'template', id: template },
      props,
      designDurationInFrames: 120,
    },
  });
  const dark = scene.panel.background !== undefined;
  const commands = [
    { op: 'track.add', id: 'trk_bg', kind: 'overlay', name: 'Background' },
    { op: 'track.add', id: 'trk_ui', kind: 'overlay', name: 'UI' },
    ...(scene.icons ?? []).map((_, i) => ({
      op: 'track.add',
      id: `trk_ic${i}`,
      kind: 'overlay',
      name: `Icon ${i + 1}`,
    })),
    clip(
      'clip_bg',
      'background',
      { mode: 'linear', color: dark ? '#e8ecf8' : '#2b3a67', color2: dark ? '#cfd8f0' : '#6a5acd' },
      'trk_bg',
    ),
    clip('clip_ui', 'uiPanel', { enter: 'rise', enterFrames: 20, ...scene.panel }, 'trk_ui'),
    ...(scene.icons ?? []).map((props, i) => clip(`clip_ic${i}`, 'icon', props, `trk_ic${i}`)),
  ];
  await post(`/${project.id}/edits`, {
    projectId: project.id,
    expectedRevision: project.revision,
    requestId: `req_${crypto.randomUUID()}`,
    label: 'UI kit',
    commands,
  });
  return project.id;
}

for (const sample of [
  { name: 'desktop', preset: '16:9', width: 1440, height: 900 },
  { name: 'portrait', preset: '9:16', width: 430, height: 932 },
]) {
  for (const scene of scenes) {
    test(`ui kit ${scene.file} ${sample.name}`, async ({ page }) => {
      const id = await makeProject(sample.preset, scene);
      await page.setViewportSize({ width: sample.width, height: sample.height });
      await page.goto(`/?project=${id}`);
      await expect(page.getByTestId('project-summary')).toContainText(scene.icons ? '5 clips' : '2 clips');
      // The ruler seeks on pointer down; the editor zoom is 4 px per frame, so x = 4 * frame (frame 100 of 120).
      const ruler = page.getByLabel('Seek timeline');
      const box = await ruler.evaluate((el) => el.getBoundingClientRect().left);
      await ruler.dispatchEvent('pointerdown', { button: 0, clientX: box + 400 });
      await expect(page.getByRole('timer', { name: 'Current timecode' })).not.toHaveText('00:00:00:00');
      await expect(page.getByTestId('ui-panel')).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.screenshot({ path: `${root}evidence/ui-kit-${scene.file}-${sample.name}.png` });
      if (sample.name === 'desktop') {
        await page
          .getByRole('region', { name: 'Preview' })
          .screenshot({ path: `${root}evidence/ui-kit-${scene.file}-closeup.png` });
      }
    });
  }
}

// Full 1920x1080 frame at scale 1 (the stage is pinned to the frame size so the still is the composition itself).
test.describe('full frame', () => {
  test.use({ deviceScaleFactor: 1 });
  for (const scene of scenes) {
    test(`ui kit ${scene.file} 1920x1080`, async ({ page }) => {
      const id = await makeProject('16:9', scene);
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto(`/?project=${id}`);
      await expect(page.getByTestId('project-summary')).toContainText(scene.icons ? '5 clips' : '2 clips');
      const ruler = page.getByLabel('Seek timeline');
      const left = await ruler.evaluate((el) => el.getBoundingClientRect().left);
      await ruler.dispatchEvent('pointerdown', { button: 0, clientX: left + 400 });
      await page.locator('.ms-preview-stage').evaluate((el) => {
        const style = (el as HTMLElement).style;
        style.cssText =
          'position:fixed;left:0;top:0;width:1920px;height:1080px;padding:0;z-index:99999;background:#000';
      });
      await expect(page.getByTestId('ui-panel')).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${root}evidence/ui-kit-${scene.file}-1920x1080.png` });
    });
  }
});
