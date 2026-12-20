import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, type Project, type Proposal } from '@motion-studio/core';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { ProposalDisk, prune } from './persist';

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

it('does not acknowledge or retain failed creates and rejections, and persists a successful retry', async () => {
  const { dataDir, clean } = await setup();
  const save = vi.spyOn(ProposalDisk.prototype, 'save');
  let app = await createApp({ dataDir });
  try {
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'P', preset: '9:16' } })
    ).json<{ project: Project }>();
    const projectId = project.id;
    const url = `/api/projects/${projectId}/proposals`;
    const id = await propose(app, projectId, 0);
    const reject = () => app.inject({ method: 'POST', url: `${url}/${id}/reject` });
    const list = async () => (await app.inject(url)).json().proposals;
    const before = await list();
    save.mockRejectedValueOnce(new Error('write failed')).mockRejectedValueOnce(new Error('write failed'));
    const failed = await app.inject({
      method: 'POST',
      url,
      payload: {
        projectId,
        expectedRevision: 0,
        commands: rename,
        requestId: newId('req'),
        rationale: 'Another draft',
      },
    });
    expect(failed.statusCode).toBe(500);
    expect((await reject()).statusCode).toBe(500);
    expect(await list()).toEqual(before);
    await app.close();
    app = await createApp({ dataDir });
    expect(await list()).toEqual(before);
    expect((await reject()).statusCode).toBe(200);
    await app.close();
    app = await createApp({ dataDir });
    expect(await list()).toMatchObject([{ id, status: 'rejected' }]);
    expect((await reject()).statusCode).toBe(409);
  } finally {
    save.mockRestore();
    await app.close();
    await clean();
  }
});

it('saves one snapshot for a commit and retries a failed snapshot without losing the edit', async () => {
  const { dataDir, clean } = await setup();
  const save = vi.spyOn(ProposalDisk.prototype, 'save');
  let app = await createApp({ dataDir });
  try {
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'P', preset: '9:16' } })
    ).json<{ project: Project }>();
    const url = `/api/projects/${project.id}/proposals`;
    const ids = await Promise.all(Array.from({ length: 4 }, () => propose(app, project.id, 0)));
    save.mockClear().mockRejectedValueOnce(new Error('write failed'));
    const apply = await app.inject({
      method: 'POST',
      url: `${url}/${ids[0]}/apply`,
      payload: { requestId: newId('req'), expectedRevision: 0 },
    });
    expect(apply.statusCode).toBe(200);
    expect(apply.json().project.name).toBe('Draft');
    expect(save).toHaveBeenCalledTimes(1);
    await app.close();
    expect(save).toHaveBeenCalledTimes(2);
    app = await createApp({ dataDir });
    const { proposals } = (await app.inject(url)).json<{ proposals: Proposal[] }>();
    expect(proposals).toHaveLength(4);
    for (const p of proposals) expect(p.status).toBe(p.id === ids[0] ? 'applied' : 'stale');
  } finally {
    save.mockRestore();
    await app.close();
    await clean();
  }
});

it('rebases a stale proposal only when it is disjoint from later edits, as one undoable batch', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ms-rebase-'));
  const app = await createApp({ dataDir });
  try {
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Rebase', preset: '9:16' } })
    ).json<{ project: Project }>();
    const path = `/api/projects/${project.id}`;
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url: `${path}${url}`, payload });
    const edit = (expectedRevision: number, commands: object[]) =>
      post('/edits', { projectId: project.id, requestId: newId('req'), expectedRevision, commands });
    const propose = async (commands: object[]) => {
      const response = await post('/proposals', {
        projectId: project.id,
        expectedRevision: 0,
        commands,
        requestId: newId('req'),
        rationale: 'Add things',
      });
      expect(response.statusCode).toBe(200);
      return response.json<{ proposal: Proposal }>().proposal.id;
    };
    const rebase = (id: string, expectedRevision: number) =>
      post(`/proposals/${id}/rebase`, { requestId: newId('req'), expectedRevision });
    const track = newId('trk');
    const shared = newId('mrk');
    const disjoint = await propose([
      { op: 'track.add', id: track, kind: 'overlay', name: 'Agent' },
      { op: 'marker.set', id: newId('mrk'), at: 3, label: 'Agent' },
    ]);
    const overlapping = await propose([{ op: 'marker.set', id: shared, at: 9, label: 'Agent' }]);
    expect((await edit(0, [{ op: 'marker.set', id: newId('mrk'), at: 1, label: 'Mine' }])).statusCode).toBe(
      200,
    );
    expect((await edit(1, [{ op: 'marker.set', id: shared, at: 5, label: 'Mine' }])).statusCode).toBe(200);
    // Both proposals are stale now; nothing is rebased until the user asks.
    expect((await app.inject(`${path}/proposals`)).json().proposals.map((p: Proposal) => p.status)).toEqual([
      'stale',
      'stale',
    ]);

    const refused = await rebase(overlapping, 2);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().conflictIds).toEqual([shared]);
    expect(refused.json().error.message).toContain(shared);
    expect((await app.inject(path)).json().project.revision).toBe(2);

    const applied = await rebase(disjoint, 2);
    expect(applied.statusCode).toBe(200);
    expect(applied.json().proposal.status).toBe('applied');
    expect(applied.json().receipt.origin).toMatchObject({ kind: 'agent', proposalId: disjoint });
    expect(applied.json().project.revision).toBe(3);
    expect(applied.json().project.tracks.some((t: { id: string }) => t.id === track)).toBe(true);
    expect((await rebase(disjoint, 3)).statusCode).toBe(409);

    const undo = await post('/undo', { requestId: newId('req'), expectedRevision: 3 });
    expect(undo.statusCode).toBe(200);
    const after = (await app.inject(path)).json().project;
    expect(after.tracks.some((t: { id: string }) => t.id === track)).toBe(false);
    expect(Object.keys(after.markers)).toHaveLength(2);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

describe('rebase conflicts beyond simulated ids', () => {
  async function scenario(
    proposed: (ids: { track: string }) => object[],
    later: (ids: { track: string }) => object[],
  ) {
    const dataDir = await mkdtemp(join(tmpdir(), 'ms-rebase-'));
    const app = await createApp({ dataDir });
    const { project } = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Rebase', preset: '9:16' } })
    ).json<{ project: Project }>();
    const path = `/api/projects/${project.id}`;
    const post = (url: string, payload: object) =>
      app.inject({ method: 'POST', url: `${path}${url}`, payload });
    const edit = (expectedRevision: number, commands: object[]) =>
      post('/edits', { projectId: project.id, requestId: newId('req'), expectedRevision, commands });
    const track = newId('trk');
    expect((await edit(0, [{ op: 'track.add', id: track, kind: 'caption', name: 'Top' }])).statusCode).toBe(
      200,
    );
    const created = await post('/proposals', {
      projectId: project.id,
      expectedRevision: 1,
      commands: proposed({ track }),
      requestId: newId('req'),
      rationale: 'Agent edit',
    });
    expect(created.statusCode).toBe(200);
    const id = created.json<{ proposal: Proposal }>().proposal.id;
    expect((await edit(1, later({ track }))).statusCode).toBe(200);
    const refused = await post(`/proposals/${id}/rebase`, { requestId: newId('req'), expectedRevision: 2 });
    const current = (await app.inject(path)).json().project as Project;
    return { app, dataDir, refused, current, track };
  }

  it('refuses a stale rename after the user renamed the project', async () => {
    const { app, dataDir, refused, current } = await scenario(
      () => [{ op: 'project.rename', name: 'Agent' }],
      () => [{ op: 'project.rename', name: 'User' }],
    );
    try {
      expect(refused.statusCode).toBe(409);
      expect(refused.json().conflictIds).toEqual([current.id]);
      expect(current.name).toBe('User');
      expect(current.revision).toBe(2);
    } finally {
      await app.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it.each([
    { change: 'hid', command: { op: 'track.update', hidden: true } },
    { change: 'moved', command: { op: 'track.move', index: 0 } },
  ])('refuses a caption added to a track the user $change since', async ({ command }) => {
    const caption = {
      id: newId('clip'),
      kind: 'caption',
      start: 0,
      length: 30,
      text: 'Hi',
    };
    const { app, dataDir, refused, current, track } = await scenario(
      ({ track }) => [{ op: 'clip.add', clip: { ...caption, trackId: track } }],
      ({ track }) => [{ ...command, id: track }],
    );
    try {
      expect(refused.json().error.code).toBe('STALE_REVISION');
      expect(refused.statusCode).toBe(409);
      expect(refused.json().conflictIds).toEqual([track]);
      expect(current.revision).toBe(2);
      expect(Object.keys(current.clips)).toHaveLength(0);
    } finally {
      await app.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
