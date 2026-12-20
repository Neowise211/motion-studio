import { writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// A 2x2 PNG with four flat colours. The endpoint is a local fake: no real key and no real host.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFUlEQVR4nGP8z8Dwn4GBgYGJAQoAABQnAgNF8qvsAAAAAElFTkSuQmCC',
  'base64',
);
let fake: Server;

test.beforeAll(async ({ browserName: _browser }, info) => {
  fake = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'gpt-4o' }, { id: 'gpt-image-1' }, { id: 'flux-dev' }] }));
    } else if (req.url === '/v1/images/generations') {
      req.resume();
      req.on('end', () => res.end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] })));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', () => resolve()));
  const { port } = fake.address() as { port: number };
  // The server re-reads config.json on every request, so the test needs no server restart.
  await writeFile(
    join(String(info.config.metadata.home), 'config.json'),
    JSON.stringify({ openai: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'chat' } }),
    { mode: 0o600 },
  );
});
test.afterAll(() => new Promise<void>((resolve) => fake.close(() => resolve())));

for (const sample of [
  { name: 'image generation desktop', width: 1440, height: 900 },
  { name: 'image generation portrait', width: 430, height: 932 },
]) {
  test(sample.name, async ({ page }) => {
    const created = await page.request.post('/api/projects', {
      data: { name: 'Image evidence', preset: '16:9' },
    });
    expect(created.ok()).toBe(true);
    const { project } = await created.json();
    await page.setViewportSize({ width: sample.width, height: sample.height });
    await page.goto(`/?project=${project.id}`);
    const section = page.getByRole('region', { name: 'Generate image' });
    await section.scrollIntoViewIfNeeded();
    await section.getByLabel('Image model').focus();
    await expect(section.getByRole('option', { name: 'gpt-image-1' })).toBeAttached();
    await expect(section.getByRole('option', { name: 'gpt-4o' })).toHaveCount(0);
    await section.getByLabel('Image model').selectOption('flux-dev');
    await section.getByLabel('Prompt').fill('A cover with four flat colour blocks');
    await section.getByRole('button', { name: 'Generate image' }).click();
    await expect(section.getByRole('status')).toContainText('Added a-cover-with-four-flat-colour-blocks.png');
    await expect(
      page.getByRole('button', { name: 'a-cover-with-four-flat-colour-blocks.png' }).first(),
    ).toBeVisible();
    await page.screenshot({ path: `evidence/image-gen-${sample.width}x${sample.height}.png` });
  });
}
