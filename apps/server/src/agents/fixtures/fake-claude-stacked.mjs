#!/usr/bin/env node
// Fake `claude -p --output-format stream-json` for the long-session tests (not a locked fixture). It reads the
// MCP server from --mcp-config, makes three stacked proposals in one turn (each with baseProposalId of the
// previous one) and reports how many earlier chat messages the prompt carried.
import { readFileSync } from 'node:fs';
import {
  createMcpClient,
  projectIdFrom,
  readStdin,
} from '../../../../../tests/acceptance/m6/fixtures/mcp-client.mjs';

const args = process.argv.slice(2);
if (args[0] === 'auth') process.exit(0);
const cfg = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8'));
const server = cfg.mcpServers.motion_studio;
const expand = (v) => String(v).replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name] ?? '');
const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const prompt = await readStdin();
const earlier = prompt
  .split('\n')
  .filter((l) => l.startsWith('user: ') || l.startsWith('assistant: ')).length;
emit({ type: 'system', subtype: 'init', session_id: 'fake-session' });
const client = createMcpClient(server.url, expand(server.headers.Authorization));
await client.initialize();
const projectId = projectIdFrom(prompt);
const { data: snap } = await client.call('timeline_read', { projectId });
const overlay = snap.tracks.find((t) => t.kind === 'overlay');
const end = Object.values(snap.clips)
  .filter((c) => c.trackId === overlay.id)
  .reduce((max, c) => Math.max(max, c.start + c.length), 0);
const ids = [];
let base;
for (let i = 0; i < 3; i++) {
  const clipId = `clip_scene${i}${Math.random().toString(36).slice(2, 8)}`;
  const commands = [
    {
      op: 'clip.add',
      clip: {
        id: clipId,
        kind: 'motion',
        trackId: overlay.id,
        start: end + i * 90,
        length: 90,
        component: { type: 'builtin', id: 'title' },
        props: { text: `Scene ${i + 1}` },
        designDurationInFrames: 90,
      },
    },
  ];
  // Scenes after the first also touch the clip of the previous proposal: only valid on top of it.
  if (i > 0) commands.push({ op: 'clip.props', id: ids[i - 1].clip, patch: { text: `Scene ${i} (done)` } });
  const { data: res } = await client.call('edit_propose', {
    projectId,
    expectedRevision: snap.revision,
    requestId: `req_${Math.random().toString(36).slice(2)}`,
    rationale: `Scene ${i + 1}`,
    commands,
    ...(base ? { baseProposalId: base } : {}),
  });
  if (!res.ok) {
    emit({
      type: 'assistant',
      message: { content: [{ type: 'text', text: `FAILED ${res.error.message}` }] },
    });
    break;
  }
  base = res.proposal.id;
  ids.push({ proposal: base, clip: clipId });
}
emit({
  type: 'assistant',
  message: {
    content: [
      {
        type: 'text',
        text: `Made ${ids.length} proposals: ${ids.map((i) => i.proposal).join(' ')}. earlier=${earlier}`,
      },
    ],
  },
});
emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'fake-session' });
