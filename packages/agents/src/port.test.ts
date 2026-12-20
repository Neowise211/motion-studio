import { type AnyCommand, createProject, newId, type Proposal, simulate } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { mock, projectTools } from './index';
import type { TimelineSummary } from './tools';

const project = createProject({ name: 'Demo', preset: '9:16' });
const projectId = project.id;
const signal = new AbortController().signal;
const proposals: Proposal[] = [];
const tools = projectTools(
  {
    async get() {
      return {
        ...project,
        components: {
          cmp_one: {
            id: 'cmp_one',
            name: 'One',
            source: 'private source',
            compiled: 'private compiled',
            fields: {},
          },
        },
      };
    },
    proposal: (_, id) => proposals.find((p) => p.id === id),
    async propose(input) {
      const proposal: Proposal = {
        ...input,
        id: newId('prop'),
        provider: 'mock',
        baseRevision: 0,
        changedIds: [],
        createdAt: '',
        status: 'pending',
      };
      proposals.push(proposal);
      return { ok: true, proposal };
    },
  },
  projectId,
);
it('scopes tools and separates source reads from public snapshots', async () => {
  const snapshot = await tools.call('timeline_read', { projectId }, signal);
  expect(JSON.stringify(snapshot)).not.toContain('private');
  expect(snapshot.builtins).toHaveLength(5);
  const source = await tools.call('motion_read', { projectId, componentId: 'cmp_one' }, signal);
  expect(source.source).toBe('private source');
  expect(source).not.toHaveProperty('compiled');
  await expect(tools.call('timeline_read', { projectId: newId('prj') }, signal)).rejects.toThrow('outside');
});
it('proposes a single ordered batch without writing', async () => {
  const run = mock.run(
    { projectId, revision: 0, history: [], prompt: 'Create a 4-scene intro', runId: newId('run') },
    { tools, mcp: { url: '', token: '', tokenEnvVar: '' } },
    signal,
  );
  let last: import('.').AgentEvent | undefined;
  for await (const event of run) last = event;
  expect(last?.kind).toBe('done');
  expect(proposals).toHaveLength(1);
  expect(proposals[0]?.commands.map((c) => c.op === 'clip.add' && c.clip.start)).toEqual([0, 90, 180, 270]);
  expect(project.clips).toEqual({});
});

function bigTools(busyFirstTrack = false) {
  const initial = createProject({ name: 'Big', preset: '16:9' });
  const [video, overlay] = initial.tracks;
  if (!video || !overlay) throw new Error('Missing default tracks');
  const commands: AnyCommand[] = [
    {
      op: 'asset.register',
      asset: {
        id: 'ast_video',
        name: 'interview-take-03.mp4',
        sha256: 'a'.repeat(64),
        mime: 'video/mp4',
        kind: 'video',
        length: 900,
      },
    },
    {
      op: 'asset.register',
      asset: {
        id: 'ast_cover',
        name: 'cover.png',
        sha256: 'b'.repeat(64),
        mime: 'image/png',
        kind: 'image',
        length: null,
      },
    },
  ];
  const prepared: Record<string, { compiled: string }> = {};
  const components = Array.from({ length: 8 }, (_, i) => {
    const id = newId('cmp');
    commands.push({
      op: 'motion.define',
      id,
      name: `Scene ${i}`,
      source: 'x'.repeat(2000),
      fields: {
        text: { type: 'text', default: '', maxLength: 512, multiline: false },
        cover: { type: 'image', default: '' },
      },
    });
    prepared[id] = { compiled: 'y'.repeat(2000) };
    return id;
  });
  for (let i = 0; i < 50; i++) {
    const base = { id: newId('clip'), start: i * 30, length: 30, in: 0, values: {}, keys: {} };
    commands.push({
      op: 'clip.add',
      clip:
        !busyFirstTrack && i % 2
          ? { ...base, trackId: video.id, kind: 'video', assetId: 'ast_video' }
          : {
              ...base,
              trackId: busyFirstTrack ? video.id : overlay.id,
              kind: 'motion',
              component: { type: 'generated', id: components[i % 8] as string },
              props: { text: i === 0 ? 'ast_video' : 'p'.repeat(300), cover: i === 0 ? 'ast_cover' : '' },
              designDurationInFrames: 30,
            },
    });
  }
  for (let i = 0; i < 4; i++) {
    commands.push({ op: 'marker.set', id: newId('mrk'), at: i * 300, label: '場'.repeat(40) });
  }
  const result = simulate(initial, commands, prepared);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const p = result.value.project;
  return {
    p,
    tools: projectTools({
      get: async () => p,
      proposal: () => undefined,
      propose: async () => ({ ok: false }) as never,
    }),
  };
}

it('timeline_summary stays under 8 KB for 50 clips and lists tracks in order', async () => {
  const { p, tools: t } = bigTools();
  const summary = await t.call('timeline_summary', { projectId: p.id }, signal);
  expect(new TextEncoder().encode(JSON.stringify(summary)).byteLength).toBeLessThan(8 * 1024);
  expect(JSON.stringify(await t.call('timeline_read', { projectId: p.id }, signal)).length).toBeGreaterThan(
    20 * 1024,
  );
  expect(Object.keys(summary).slice(0, 2)).toEqual(['revision', 'projectId']);
  expect(summary.revision).toBe(p.revision);
  expect(summary.tracks.map((x) => [x.index, x.id])).toEqual(p.tracks.map((x, i) => [i, x.id]));
  const clips = summary.tracks.flatMap((x) => x.clips);
  expect(clips).toHaveLength(50);
  for (const x of summary.tracks)
    expect(x.clips.map((c) => c.start)).toEqual([...x.clips.map((c) => c.start)].sort((a, b) => a - b));
  expect(summary.tracks[0]?.clips[0]?.ref).toBe('interview-take-03.mp4');
  expect(summary.tracks[1]?.clips[0]?.ref).toMatch(/^generated:cmp_/);
  expect(JSON.stringify(summary)).not.toContain('xxxx');
});

it('keeps every track ID in the first 2 KiB and pages busy tracks without losing details', async () => {
  const { p, tools: t } = bigTools(true);
  const ids = p.tracks.map((track) => track.id);
  const clips: string[] = [];
  const markers: string[] = [];
  let offset: number | null = 0;
  do {
    const page: TimelineSummary = await t.call('timeline_summary', { projectId: p.id, offset }, signal);
    const bytes = new TextEncoder().encode(JSON.stringify(page));
    expect(bytes.byteLength).toBeLessThan(8192);
    expect(new TextDecoder().decode(bytes.slice(0, 2048))).toContain(JSON.stringify(ids));
    expect(page.trackIds).toEqual(ids);
    clips.push(...page.tracks.flatMap((track) => track.clips.map((c) => c.id)));
    markers.push(...page.markers.map((m) => m.id));
    if (offset === 0) expect(page.nextOffset).not.toBeNull();
    if (page.nextOffset !== null) expect(page.nextOffset).toBeGreaterThan(offset);
    offset = page.nextOffset;
  } while (offset !== null);
  expect(clips).toEqual(Object.keys(p.clips));
  expect(markers).toEqual(Object.keys(p.markers));
});

it('keeps images referenced only by motion image fields and ignores asset IDs in text', async () => {
  const { p, tools: t } = bigTools();
  const read = await t.call(
    'timeline_read',
    { projectId: p.id, clipIds: Object.keys(p.clips).slice(0, 1) },
    signal,
  );
  expect(read.assets).toEqual({ ast_cover: p.assets.ast_cover });
});

it('timeline_read puts revision and tracks first and honours filters', async () => {
  const { p, tools: t } = bigTools();
  const full = await t.call('timeline_read', { projectId: p.id }, signal);
  expect(Object.keys(full).slice(0, 2)).toEqual(['revision', 'tracks']);
  expect(Object.keys(full.clips ?? {})).toHaveLength(50);

  const [main, overlay] = p.tracks;
  const one = await t.call('timeline_read', { projectId: p.id, trackIds: [main?.id as string] }, signal);
  expect(one.tracks?.map((x) => x.id)).toEqual([main?.id]);
  expect(Object.values(one.clips ?? {}).every((c) => c.trackId === main?.id)).toBe(true);
  expect(Object.keys(one.components ?? {})).toEqual([]);
  expect(Object.keys(one.assets ?? {})).toHaveLength(1);

  const ids = Object.keys(p.clips).slice(0, 2);
  const byId = await t.call('timeline_read', { projectId: p.id, clipIds: ids }, signal);
  expect(Object.keys(byId.clips ?? {}).sort()).toEqual([...ids].sort());
  expect(Object.keys(byId.components ?? {})).toHaveLength(1);

  const range = await t.call('timeline_read', { projectId: p.id, from: 100, to: 140 }, signal);
  for (const c of Object.values(range.clips ?? {}))
    expect(c.start < 140 && c.start + c.length > 100).toBe(true);
  expect(Object.keys(range.clips ?? {}).length).toBeGreaterThan(0);
  expect(Object.keys(range.clips ?? {}).length).toBeLessThan(10);
  expect(Object.values(range.markers ?? {}).map((m) => m.at)).toEqual([]);

  const only = await t.call('timeline_read', { projectId: p.id, include: ['markers'] }, signal);
  expect(Object.keys(only).sort()).toEqual(
    [
      'durationInFrames',
      'fps',
      'height',
      'id',
      'markers',
      'name',
      'preset',
      'revision',
      'schemaVersion',
      'tracks',
      'width',
    ].sort(),
  );
  expect(Object.keys(only.markers ?? {})).toHaveLength(4);
  const comps = await t.call('timeline_read', { projectId: p.id, include: ['components'] }, signal);
  expect(Object.keys(comps.components ?? {})).toHaveLength(8);
  expect(JSON.stringify(comps)).not.toContain('xxxx');
  expect(overlay).toBeDefined();
  await expect(t.call('timeline_read', { projectId: p.id, from: 50, to: 50 }, signal)).rejects.toThrow(
    'exceed',
  );
});
