import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, type Project, type Proposal } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { createApp } from '../app';
import { prune } from './persist';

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

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-persist-'));
  return { dataDir, clean: () => rm(dataDir, { recursive: true, force: true }) };
}
const rename = [{ op: 'project.rename', name: 'Draft' }];
async function propose(app: Awaited<ReturnType<typeof createApp>>, projectId: string, rev: number) {
  const r = await app.inject({
    method: 'POST',
    url: `/api/projects/${projectId}/proposals`,
    payload: {
      projectId,
      expectedRevision: rev,
      commands: rename,
      requestId: newId('req'),
      rationale: 'Rename',
    },
  });
  expect(r.statusCode).toBe(200);
  return r.json<{ proposal: Proposal }>().proposal.id;
}

it('keeps a pending proposal across a restart and applies it; files are mode 600', async () => {
  const { dataDir, clean } = await setup();
  try {
    const first = await createApp({ dataDir });
    const { project } = (
      await first.inject({ method: 'POST', url: '/api/projects', payload: { name: 'P', preset: '9:16' } })
    ).json<{ project: Project }>();
    const id = await propose(first, project.id, 0);
    await first.close();
    const file = join(dataDir, 'projects', project.id, 'proposals.json');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    const second = await createApp({ dataDir });
    const url = `/api/projects/${project.id}/proposals`;
    const list = (await second.inject(url)).json<{ proposals: Proposal[] }>().proposals;
    expect(list.map((p) => [p.id, p.status])).toEqual([[id, 'pending']]);
    const apply = await second.inject({
      method: 'POST',
      url: `${url}/${id}/apply`,
      payload: { requestId: newId('req'), expectedRevision: 0 },
    });
    expect(apply.statusCode).toBe(200);
    await second.close();
    const third = await createApp({ dataDir });
    expect(
      (await third.inject(url)).json<{ proposals: Proposal[] }>().proposals.map((p) => p.status),
    ).toEqual(['applied']);
    await third.close();
  } finally {
    await clean();
  }
});

it('reports a restored proposal stale when the revision moved', async () => {
  const { dataDir, clean } = await setup();
  try {
    const first = await createApp({ dataDir });
    const { project } = (
      await first.inject({ method: 'POST', url: '/api/projects', payload: { name: 'P', preset: '9:16' } })
    ).json<{ project: Project }>();
    const id = await propose(first, project.id, 0);
    await first.close();
    // Move the project on while the proposals file still says pending.
    const second = await createApp({ dataDir });
    const url = `/api/projects/${project.id}`;
    const edit = await second.inject({
      method: 'POST',
      url: `${url}/edits`,
      payload: {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: [{ op: 'project.rename', name: 'Other' }],
      },
    });
    expect(edit.statusCode).toBe(200);
    await second.close();
    const third = await createApp({ dataDir });
    const [p] = (await third.inject(`${url}/proposals`)).json<{ proposals: Proposal[] }>().proposals;
    expect([p?.id, p?.status]).toEqual([id, 'stale']);
    const apply = await third.inject({
      method: 'POST',
      url: `${url}/proposals/${id}/apply`,
      payload: { requestId: newId('req'), expectedRevision: 1 },
    });
    expect(apply.statusCode).toBe(409);
    await third.close();
  } finally {
    await clean();
  }
});

it('prunes the oldest non-pending proposals first and caps the count', () => {
  const make = (n: number, status: Proposal['status']) =>
    ({ id: `prop_${n}`, status, createdAt: String(n) }) as unknown as Proposal;
  const list = [make(0, 'pending'), make(1, 'applied'), make(2, 'rejected'), make(3, 'pending')];
  expect(prune(list, 3).map((p) => p.id)).toEqual(['prop_0', 'prop_2', 'prop_3']);
  expect(prune(list, 2).map((p) => p.id)).toEqual(['prop_0', 'prop_3']);
  expect(prune(list, 1).map((p) => p.id)).toEqual(['prop_3']);
  const many = Array.from({ length: 80 }, (_, i) => make(i, 'pending'));
  expect(prune(many)).toHaveLength(50);
});
