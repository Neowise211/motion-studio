import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newId } from '@motion-studio/core';
import { expect, test } from '@playwright/test';

// 1x1 PNG. The server stores it under the project data dir, not as a project asset.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function loadSample() {
  const [, projectId] = execFileSync(process.execPath, ['samples/load.mjs'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      MOTION_STUDIO_DEV: '1',
      MOTION_STUDIO_PORT: process.env.MOTION_EVIDENCE_API_PORT ?? '14317',
    },
  })
    .trim()
    .split(/\s+/);
  return projectId as string;
}

for (const [name, size] of [
  ['desktop', { width: 1440, height: 900 }],
  ['portrait', { width: 430, height: 932 }],
] as const) {
  test(`attaches a reference image to the chat (${name})`, async ({ page }) => {
    const projectId = loadSample();
    await page.setViewportSize(size);
    await page.goto(`/?project=${projectId}`);
    const chat = page.getByRole('region', { name: 'Agent chat' });
    await chat.getByLabel('Agent', { exact: true }).selectOption('mock');
    await chat
      .getByLabel('Attach reference images')
      .setInputFiles({ name: 'reference frame.png', mimeType: 'image/png', buffer: PNG });
    const list = chat.getByRole('list', { name: 'Attached reference images' });
    await expect(list).toContainText('reference-frame.png');
    await chat.getByLabel('Message').fill('Make a 3-scene intro that matches the attached look.');
    await chat.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../evidence/agent-attachment-${name}.png` });
    await chat.getByRole('button', { name: 'Send' }).click();
    await expect(chat.getByRole('article')).toContainText('pending');
    await expect(list).toHaveCount(0);
  });
}

test('rejects bad props with the clip, field, allowed values and a suggestion', async ({ page }) => {
  const projectId = loadSample();
  const path = `/api/projects/${projectId}`;
  const { project } = await (await page.request.get(path)).json();
  const track = project.tracks.find((t: { kind: string }) => t.kind === 'overlay');
  const response = await page.request.post(`${path}/proposals`, {
    data: {
      projectId,
      requestId: newId('req'),
      expectedRevision: project.revision,
      rationale: 'Typo in a prop name',
      commands: [
        {
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            kind: 'motion',
            trackId: track.id,
            start: 5000,
            length: 30,
            designDurationInFrames: 30,
            component: { type: 'template', id: 'typeText' },
            props: { charsPerSecon: 10 },
          },
        },
      ],
    },
  });
  expect(response.status()).toBe(422);
  const { error } = await response.json();
  expect(error.code).toBe('INVALID_PROPS');
  expect(error.message).toContain('did you mean "charsPerSecond"');
});
