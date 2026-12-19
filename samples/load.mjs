// With pnpm dev running, run node samples/load.mjs from the repository root.
// Each invocation creates two new projects and prints their ids in sample order.
import { readFile } from 'node:fs/promises';

const url = `http://127.0.0.1:${process.env.MOTION_STUDIO_PORT ?? 4317}/api/projects`;
async function post(path, body) {
  const response = await fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json();
}
for (const file of ['launch', 'reel']) {
  const { name, preset, commands } = JSON.parse(
    await readFile(new URL(`./${file}.json`, import.meta.url), 'utf8'),
  );
  const { project } = await post('', { name, preset });
  await post(`/${project.id}/edits`, {
    projectId: project.id,
    expectedRevision: project.revision,
    requestId: `req_${crypto.randomUUID()}`,
    label: name,
    commands,
  });
  console.log(project.id);
}
