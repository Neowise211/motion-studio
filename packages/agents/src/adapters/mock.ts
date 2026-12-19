import { newId } from '@motion-studio/core';
import type { AgentAdapter } from '../contract';
import { promptFor } from './prompt';

export const mock: AgentAdapter = {
  id: 'mock',
  label: 'Mock',
  probe: async () => ({ available: true, destination: 'Local demo' }),
  async *run(turn, { tools }, signal) {
    const count = Number(
      /\b(\d+)[ -]scenes?\b/i.exec(promptFor(turn).split('User request: ').at(-1) ?? '')?.[1] ?? 3,
    );
    if (count < 1 || count > 100) throw new Error('Choose 1–100 scenes.');
    const { projectId } = turn;
    const snapshot = await tools.call('timeline_read', { projectId }, signal);
    yield { kind: 'tool', name: 'timeline_read', ok: true };
    const track = snapshot.tracks.find((t) => t.kind === 'overlay');
    if (!track) throw new Error('Add an overlay first.');
    const result = await tools.call(
      'edit_propose',
      {
        projectId,
        expectedRevision: snapshot.revision,
        requestId: newId('req'),
        rationale: `Add ${count} consecutive title scenes, three seconds each.`,
        commands: Array.from({ length: count }, (_, i) => ({
          op: 'clip.add',
          clip: {
            id: newId('clip'),
            kind: 'motion',
            trackId: track.id,
            start: i * 90,
            length: 90,
            component: { type: 'builtin', id: 'title' },
            props: { text: `Scene ${i + 1}` },
            designDurationInFrames: 90,
          },
        })),
      },
      signal,
    );
    yield { kind: 'tool', name: 'edit_propose', ok: result.ok };
    if (!result.ok) {
      yield { kind: 'error', ...result.error };
      return;
    }
    yield { kind: 'proposal', id: result.proposal.id };
    yield { kind: 'text', delta: 'Your title sequence is ready to preview.' };
    yield { kind: 'done' };
  },
};
