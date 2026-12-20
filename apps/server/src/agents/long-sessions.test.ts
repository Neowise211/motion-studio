import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId, type Project, type Proposal } from '@motion-studio/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { RenderEngine } from '../render/engine';
import { setConfigValue } from '../settings/config';
import { ChatHistory, type HistoryEntry, historyFor, MAX_HISTORY_BYTES, MAX_HISTORY_TURNS } from './history';
import { turnMinutes, writeTurnMinutes } from './settings';

const FAKE = fileURLToPath(new URL('./fixtures/fake-claude-stacked.mjs', import.meta.url));
type App = Awaited<ReturnType<typeof createApp>>;
let dataDir: string;
let app: App;
let project: Project;
const envName = 'MOTION_AGENT_TURN_MINUTES';

async function open(extra: object = {}) {
  app = await createApp({ dataDir, agents: { claudeBin: FAKE }, ...extra });
  await app.listen({ host: '127.0.0.1', port: 0 });
}
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'ms-long-'));
  delete process.env[envName];
  await open();
  project = (
    await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Long', preset: '9:16' } })
  ).json().project;
});
afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  delete process.env[envName];
  await rm(dataDir, { recursive: true, force: true });
});

const path = () => `/api/projects/${project.id}`;
async function chat(prompt: string) {
  const started = await app.inject({
    method: 'POST',
    url: `${path()}/chat`,
    payload: { provider: 'claude', prompt },
  });
  expect(started.statusCode).toBe(200);
  const { runId } = started.json();
  for (let i = 0; i < 200; i++) {
    const run = (await app.inject(`${path()}/chat/${runId}`)).json();
    if (run.status !== 'running') return run;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('chat did not finish');
}
function addClip(start: number, id = newId('clip')) {
  return {
    op: 'clip.add',
    clip: {
      id,
      kind: 'motion',
      trackId: project.tracks.find((t) => t.kind === 'overlay')?.id,
      start,
      length: 45,
      component: { type: 'builtin', id: 'title' },
      props: { text: `At ${start}` },
      designDurationInFrames: 45,
    },
  };
}
async function propose(commands: object[], baseProposalId?: string, revision = project.revision) {
  const response = await app.inject({
    method: 'POST',
    url: `${path()}/proposals`,
    payload: {
      projectId: project.id,
      expectedRevision: revision,
      requestId: newId('req'),
      rationale: 'Scene',
      commands,
      ...(baseProposalId ? { baseProposalId } : {}),
    },
  });
  return response;
}
const ok = async (commands: object[], base?: string) => {
  const r = await propose(commands, base);
  expect(r.statusCode).toBe(200);
  return r.json().proposal as Proposal;
};
const act = (id: string, action: 'apply' | 'reject' | 'candidate', revision: number) =>
  action === 'candidate'
    ? app.inject(`${path()}/proposals/${id}/candidate`)
    : app.inject({
        method: 'POST',
        url: `${path()}/proposals/${id}/${action}`,
        payload: action === 'apply' ? { requestId: newId('req'), expectedRevision: revision } : {},
      });
const status = async (id: string) =>
  ((await app.inject(`${path()}/proposals`)).json().proposals as Proposal[]).find((p) => p.id === id);

describe('turn deadline', () => {
  it('reads minutes from env, then config.json (mode 600, other keys kept), then defaults to 3', async () => {
    const ctx = { dataDir } as Parameters<typeof turnMinutes>[0];
    expect(await turnMinutes(ctx)).toEqual({ minutes: 3, source: 'default' });
    await writeFile(join(dataDir, 'config.json'), JSON.stringify({ imageModel: 'keep-me' }), { mode: 0o600 });
    await writeTurnMinutes(dataDir, 25);
    expect(await turnMinutes(ctx)).toEqual({ minutes: 25, source: 'config' });
    const file = join(dataDir, 'config.json');
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ imageModel: 'keep-me', agentTurnMinutes: 25 });
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
    process.env[envName] = '12';
    expect(await turnMinutes(ctx)).toEqual({ minutes: 12, source: 'env' });
    for (const bad of ['0', '61', 'abc', '1.5', '']) {
      process.env[envName] = bad;
      expect((await turnMinutes(ctx)).minutes).toBe(25);
    }
  });

  it('is set through the settings route within 1-60 and reaches the run', async () => {
    expect((await app.inject('/api/settings/agent')).json()).toEqual({ minutes: 3, source: 'default' });
    for (const bad of [0, 61, 2.5, '5'])
      expect(
        (await app.inject({ method: 'PUT', url: '/api/settings/agent', payload: { agentTurnMinutes: bad } }))
          .statusCode,
      ).toBe(422);
    const put = await app.inject({
      method: 'PUT',
      url: '/api/settings/agent',
      payload: { agentTurnMinutes: 20 },
    });
    expect(put.json()).toEqual({ minutes: 20, source: 'config' });
    const run = await chat('Say hi');
    expect(run.deadlineMs).toBe(20 * 60_000);
    process.env[envName] = '7';
    expect((await chat('Again')).deadlineMs).toBe(7 * 60_000);
  });
});

describe('config.json writers', () => {
  it('keeps both keys and a valid mode-600 file under concurrent image-model and turn-limit writes', async () => {
    const file = join(dataDir, 'config.json');
    await writeFile(file, JSON.stringify({ openai: { baseURL: 'http://x.example/v1' } }), { mode: 0o600 });
    for (let i = 0; i < 40; i++) {
      await Promise.all([
        setConfigValue(dataDir, 'imageModel', `model-${i}`),
        writeTurnMinutes(dataDir, (i % 60) + 1),
        setConfigValue(dataDir, 'elevenlabsKey', `k${i}`),
      ]);
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      expect(parsed).toMatchObject({
        imageModel: `model-${i}`,
        agentTurnMinutes: (i % 60) + 1,
        elevenlabsKey: `k${i}`,
        openai: { baseURL: 'http://x.example/v1' },
      });
    }
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('refuses to overwrite a malformed config.json from the settings route', async () => {
    await writeFile(join(dataDir, 'config.json'), '{ not json', { mode: 0o600 });
    const put = await app.inject({
      method: 'PUT',
      url: '/api/settings/agent',
      payload: { agentTurnMinutes: 9 },
    });
    expect(put.statusCode).toBe(409);
    expect(await readFile(join(dataDir, 'config.json'), 'utf8')).toBe('{ not json');
  });
});

describe('chat history', () => {
  const entry = (n: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
    runId: newId('run'),
    at: new Date(2026, 0, 1, 0, n).toISOString(),
    provider: 'claude',
    prompt: `Prompt ${n}`,
    text: `Answer ${n}`,
    status: 'done',
    proposalIds: [],
    ...extra,
  });

  it('keeps at most 12 turns, newest last, with proposal statuses and failures', () => {
    const entries = Array.from({ length: 20 }, (_, n) => entry(n));
    const history = historyFor(entries, new Map());
    expect(history).toHaveLength(MAX_HISTORY_TURNS * 2);
    expect(history[0]).toEqual({ role: 'user', text: 'Prompt 8' });
    expect(history.at(-1)?.text).toBe('Answer 19');
    const rich = historyFor(
      [
        entry(1, { proposalIds: ['prop_a', 'prop_b'] }),
        entry(2, { status: 'error', error: 'The agent timed out.' }),
        entry(3, { status: 'cancelled' }),
      ],
      new Map([['prop_a', 'applied']]),
    );
    expect(rich[1]?.text).toContain('prop_a (applied), prop_b (removed)');
    expect(rich[3]?.text).toContain('This turn failed: The agent timed out.');
    expect(rich[5]?.text).toContain('stopped by the user');
  });

  it('stays under 24 KB and drops the oldest turns first', () => {
    const big = 'x'.repeat(7000);
    const entries = Array.from({ length: 12 }, (_, n) => entry(n, { text: big, prompt: `P${n} ${big}` }));
    const history = historyFor(entries, new Map());
    const bytes = history.reduce((n, m) => n + Buffer.byteLength(m.text), 0);
    expect(bytes).toBeLessThanOrEqual(MAX_HISTORY_BYTES);
    expect(history.length).toBeGreaterThan(0);
    expect(history.length).toBeLessThan(24);
    expect(history.at(-1)?.text).toContain('xxxx');
    expect(history.some((m) => m.text.startsWith('P11 '))).toBe(true);
    expect(history.some((m) => m.text.startsWith('P0 '))).toBe(false);
  });

  it('is saved in the project data dir, survives a new instance and clears', async () => {
    const root = join(dataDir, 'projects');
    const first = new ChatHistory(root);
    const e = entry(1);
    await first.append(project.id, e);
    await first.append(project.id, entry(2));
    const second = new ChatHistory(root);
    expect((await second.load(project.id)).map((x) => x.prompt)).toEqual(['Prompt 1', 'Prompt 2']);
    if (process.platform !== 'win32')
      expect((await stat(join(root, project.id, 'chat.json'))).mode & 0o777).toBe(0o600);
    await second.clear(project.id);
    expect(await first.load(project.id)).toEqual([]);
  });

  it('gives the next turn the earlier ones, across a server restart, until a new conversation', async () => {
    const first = await chat('Make scene 1');
    expect(first.text).toContain('earlier=0');
    const second = await chat('Continue with scene 2');
    expect(second.text).toContain('earlier=2');
    await app.close();
    await open();
    const third = await chat('Continue with scene 3');
    expect(third.text).toContain('earlier=4');
    const saved = (await app.inject(`${path()}/chat/history`)).json().turns as HistoryEntry[];
    expect(saved.map((t) => t.prompt)).toEqual([
      'Make scene 1',
      'Continue with scene 2',
      'Continue with scene 3',
    ]);
    expect(saved[0]?.proposalIds).toHaveLength(3);
    expect((await app.inject({ method: 'DELETE', url: `${path()}/chat` })).json()).toEqual({ turns: [] });
    expect((await chat('Fresh start')).text).toContain('earlier=0');
    expect(
      (await app.inject({ method: 'DELETE', url: `/api/projects/${newId('prj')}/chat` })).statusCode,
    ).toBe(404);
  });
});

describe('stacked proposals', () => {
  it('validates a batch on top of its base chain, so ids created by the base are visible', async () => {
    const clipId = newId('clip');
    const patch = [{ op: 'clip.props', id: clipId, patch: { text: 'Edited' } }];
    const base = await ok([addClip(0, clipId)]);
    // Without the base the clip does not exist yet.
    expect((await propose(patch)).statusCode).toBe(422);
    const stacked = await ok(patch, base.id);
    expect(stacked.baseProposalId).toBe(base.id);
    expect(stacked.baseRevision).toBe(base.baseRevision);
    const third = await ok([addClip(90)], stacked.id);
    const candidate = (await act(third.id, 'candidate', 0)).json().project as Project;
    expect(Object.keys(candidate.clips)).toHaveLength(2);
    expect((candidate.clips[clipId] as { props?: object })?.props).toMatchObject({ text: 'Edited' });
    // The committed project is untouched.
    expect(Object.keys((await app.inject(path())).json().project.clips)).toHaveLength(0);
  });

  it('refuses unknown, foreign, non-pending and stale bases with a clear error', async () => {
    const unknown = await propose([addClip(0)], newId('prop'));
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json().error.message).toContain('Unknown base proposal');
    const other = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'O', preset: '16:9' } })
    ).json().project as Project;
    const foreign = await app.inject({
      method: 'POST',
      url: `/api/projects/${other.id}/proposals`,
      payload: {
        projectId: other.id,
        expectedRevision: 0,
        requestId: newId('req'),
        rationale: 'x',
        commands: [{ op: 'project.rename', name: 'N' }],
        baseProposalId: (await ok([addClip(0)])).id,
      },
    });
    expect(foreign.statusCode).toBe(422);
    const rejected = await ok([addClip(0)]);
    await act(rejected.id, 'reject', 0);
    const afterReject = await propose([addClip(90)], rejected.id);
    expect(afterReject.statusCode).toBe(422);
    expect(afterReject.json().error.message).toContain('is rejected');
  });

  it('applies in order, rebasing the rest of the chain; a later one is refused with the base to apply first', async () => {
    const a = await ok([addClip(0)]);
    const second = await ok([addClip(90)], a.id);
    const third = await ok([addClip(180)], second.id);
    const refused = await act(third.id, 'apply', 0);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain(`Apply proposal ${a.id} first`);
    expect((await act(second.id, 'apply', 0)).statusCode).toBe(409);
    expect((await status(second.id))?.status).toBe('pending');

    const first = await act(a.id, 'apply', 0);
    expect(first.statusCode).toBe(200);
    // The rest of the chain follows the new revision; the direct child no longer has a base.
    const rebased = await status(second.id);
    expect(rebased).toMatchObject({ status: 'pending', baseRevision: 1 });
    expect(rebased?.baseProposalId).toBeUndefined();
    expect(await status(third.id)).toMatchObject({
      status: 'pending',
      baseRevision: 1,
      baseProposalId: second.id,
    });
    expect((await act(third.id, 'apply', 1)).statusCode).toBe(409);
    const next = await act(second.id, 'apply', 1);
    expect(next.statusCode).toBe(200);
    expect((await act(third.id, 'apply', 2)).statusCode).toBe(200);
    const final = (await app.inject(path())).json();
    expect(final.project.revision).toBe(3);
    expect(Object.keys(final.project.clips)).toHaveLength(3);
    // Three separate undoable batches.
    for (let left = 2; left >= 0; left--) {
      const { revision } = (await app.inject(path())).json().project;
      const undo = await app.inject({
        method: 'POST',
        url: `${path()}/undo`,
        payload: { requestId: newId('req'), expectedRevision: revision },
      });
      expect(undo.statusCode).toBe(200);
      expect(Object.keys((await app.inject(path())).json().project.clips)).toHaveLength(left);
    }
  });

  it('marks dependants stale when the base is rejected or the project changes', async () => {
    const a = await ok([addClip(0)]);
    const b = await ok([addClip(90)], a.id);
    const c = await ok([addClip(180)], b.id);
    const lone = await ok([addClip(270)]);
    expect((await act(a.id, 'reject', 0)).statusCode).toBe(200);
    for (const id of [b.id, c.id]) {
      const p = await status(id);
      expect(p?.status).toBe('stale');
      expect(p?.error?.message).toContain(a.id);
    }
    expect((await status(lone.id))?.status).toBe('pending');
    expect((await act(c.id, 'candidate', 0)).statusCode).toBe(409);

    const d = await ok([addClip(0)]);
    const e = await ok([addClip(90)], d.id);
    const edit = await app.inject({
      method: 'POST',
      url: `${path()}/edits`,
      payload: {
        projectId: project.id,
        expectedRevision: 0,
        requestId: newId('req'),
        commands: [{ op: 'project.rename', name: 'Elsewhere' }],
      },
    });
    expect(edit.statusCode).toBe(200);
    expect((await status(d.id))?.status).toBe('stale');
    expect((await status(e.id))?.status).toBe('stale');
  });

  it('keeps the chain across a restart', async () => {
    const a = await ok([addClip(0)]);
    const b = await ok([addClip(90)], a.id);
    await app.close();
    await open();
    expect(await status(b.id)).toMatchObject({ status: 'pending', baseProposalId: a.id });
    expect((await act(b.id, 'candidate', 0)).json().project.clips).toBeTruthy();
  });

  it('renders the whole chain in frame_preview', async () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const still = vi.spyOn(RenderEngine.prototype, 'still').mockResolvedValue(png);
    const a = await ok([addClip(0)]);
    const b = await ok([addClip(90)], a.id);
    const c = await ok([addClip(180)], b.id);
    const response = await app.inject({
      method: 'POST',
      url: `${path()}/frame`,
      payload: { frame: 190, scale: 0.5, proposalId: c.id },
    });
    expect(response.statusCode).toBe(200);
    expect(Object.keys(still.mock.calls[0]?.[0].clips ?? {})).toHaveLength(3);
  });

  it('lets a fake CLI agent make three stacked proposals in one turn', async () => {
    const run = await chat('Build three scenes');
    expect(run.status).toBe('done');
    expect(run.text).toContain('Made 3 proposals');
    expect(run.proposalIds).toHaveLength(3);
    const [first, second, third] = (await Promise.all(run.proposalIds.map(status))) as Proposal[];
    expect(first?.baseProposalId).toBeUndefined();
    expect(second?.baseProposalId).toBe(first?.id);
    expect(third?.baseProposalId).toBe(second?.id);
    const candidate = (await act(third?.id as string, 'candidate', 0)).json().project as Project;
    expect(Object.keys(candidate.clips)).toHaveLength(3);
  });
});

describe('Player media of a stacked proposal', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  async function stored() {
    const sha256 = createHash('sha256').update(png).digest('hex');
    const media = join(dataDir, 'projects', project.id, 'media');
    await mkdir(media, { recursive: true });
    await writeFile(join(media, sha256), png);
    return {
      id: newId('ast'),
      name: 'Generated',
      sha256,
      mime: 'image/png',
      kind: 'image',
      length: null,
      width: 1,
      height: 1,
    };
  }
  const url = (proposal: string, asset: string) => `${path()}/proposals/${proposal}/assets/${asset}`;
  const useAsset = (asset: string) => ({
    op: 'clip.add',
    clip: {
      id: newId('clip'),
      kind: 'image',
      assetId: asset,
      trackId: project.tracks.find((t) => t.kind === 'video')?.id,
      start: 0,
      length: 30,
      in: 0,
      values: {},
      keys: {},
    },
  });

  it('serves a base proposal image through the child, until the chain is rejected, stale or applied', async () => {
    const asset = await stored();
    const base = await ok([{ op: 'asset.register', asset }]);
    const child = await ok([useAsset(asset.id)], base.id);
    const grandchild = await ok([addClip(60)], child.id);
    for (const id of [base.id, child.id, grandchild.id]) {
      const response = await app.inject(url(id, asset.id));
      expect(response.statusCode).toBe(200);
      expect(response.rawPayload.equals(png)).toBe(true);
    }
    // Unknown asset, a proposal of another project and the committed route stay closed.
    expect((await app.inject(url(child.id, 'ast_unknown'))).statusCode).toBe(404);
    expect((await app.inject(`${path()}/assets/${asset.id}`)).statusCode).toBe(404);
    const other = (
      await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'O', preset: '16:9' } })
    ).json().project as Project;
    expect(
      (await app.inject(`/api/projects/${other.id}/proposals/${child.id}/assets/${asset.id}`)).statusCode,
    ).toBe(404);
    // Another pending proposal that does not build on the base cannot read its image.
    const unrelated = await ok([addClip(300)]);
    expect((await app.inject(url(unrelated.id, asset.id))).statusCode).toBe(404);

    // Applying the base: the child still previews (rebased); the base itself no longer serves the file.
    expect((await act(base.id, 'apply', 0)).statusCode).toBe(200);
    expect((await app.inject(url(base.id, asset.id))).statusCode).toBe(404);
    expect((await app.inject(`${path()}/assets/${asset.id}`)).statusCode).toBe(200);
  });

  it('stops serving a child image when its base is rejected', async () => {
    const asset = await stored();
    const base = await ok([{ op: 'asset.register', asset }]);
    const child = await ok([useAsset(asset.id)], base.id);
    expect((await app.inject(url(child.id, asset.id))).statusCode).toBe(200);
    await act(base.id, 'reject', 0);
    expect((await app.inject(url(child.id, asset.id))).statusCode).toBe(404);
    expect((await app.inject(url(base.id, asset.id))).statusCode).toBe(404);
  });
});

describe('chain limit', () => {
  it('counts the proposed node: 40 proposals fit, the 41st is refused', async () => {
    let base: string | undefined;
    for (let i = 0; i < 40; i++) base = (await ok([addClip(i * 50)], base)).id;
    const refused = await propose([addClip(40 * 50)], base);
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.message).toContain('at most 40');
  });
});
