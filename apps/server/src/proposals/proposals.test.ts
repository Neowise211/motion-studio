import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, type Project, type Proposal } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { createApp } from '../app';

it('prepares generated previews without committing them, and invalidates pending peers on commit and undo', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-proposals-'));
  const app = await createApp({ dataDir });
  try {
    const create = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Candidate', preset: '9:16' },
    });
    const { project } = create.json<{ project: Project }>();
    const projectId = project.id;
    const path = `/api/projects/${projectId}`;
    const id = newId('cmp');
    const propose = async (expectedRevision: number, commands: object[]) => {
      const response = await app.inject({
        method: 'POST',
        url: `${path}/proposals`,
        payload: {
          projectId,
          expectedRevision,
          commands,
          requestId: newId('req'),
          rationale: 'Prepare a scene',
        },
      });
      expect(response.statusCode).toBe(200);
      return response.json<{ proposal: Proposal }>().proposal.id;
    };
    const scene = await propose(0, [
      {
        op: 'motion.define',
        id,
        name: 'Intro',
        source: 'export default function Intro(){return <div>Intro</div>}',
        fields: {},
      },
    ]);
    const rename = [{ op: 'project.rename', name: 'Draft' }];
    const peer = await propose(0, rename);
    const candidate = await app.inject(`${path}/proposals/${scene}/candidate`);
    expect(candidate.json().project.components[id].compiled).toBeTruthy();
    expect((await app.inject(path)).json().project.components).toEqual({});
    const apply = () =>
      app.inject({
        method: 'POST',
        url: `${path}/proposals/${scene}/apply`,
        payload: { requestId: newId('req'), expectedRevision: 0 },
      });
    const results = await Promise.all([apply(), apply()]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 200)?.json().receipt.origin).toEqual({
      kind: 'agent',
      provider: 'mcp',
      proposalId: scene,
    });
    const next = await propose(1, rename);
    const undo = await app.inject({
      method: 'POST',
      url: `${path}/undo`,
      payload: { requestId: newId('req'), expectedRevision: 1 },
    });
    expect(undo.statusCode).toBe(200);
    const { proposals } = (await app.inject(`${path}/proposals`)).json<{ proposals: Proposal[] }>();
    expect(proposals.map((p) => [p.id, p.status])).toEqual([
      [next, 'stale'],
      [peer, 'stale'],
      [scene, 'applied'],
    ]);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
