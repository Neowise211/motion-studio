import { createProject, newId, type Proposal } from '@motion-studio/core';
import { expect, it } from 'vitest';
import { mock, projectTools } from './index';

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
