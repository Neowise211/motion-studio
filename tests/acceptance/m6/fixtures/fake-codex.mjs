#!/usr/bin/env node
// Fake `codex exec --json` for the M6 acceptance tests. LOCKED test fixture.
// Reads the MCP url and bearer env var from the per-invocation `-c mcp_servers.motion_studio.*` flags (ADR-007),
// the prompt from stdin (`-`), proposes one title through the real MCP server, and prints Codex-style JSONL.
import { createMcpClient, projectIdFrom, proposeTitle, readStdin } from './mcp-client.mjs';

const args = process.argv.slice(2);
if (args[0] !== 'exec' || !args.includes('--json')) {
  console.error('fake-codex: expected `exec --json`');
  process.exit(2);
}
// Tool isolation (ADR-007): no user config or rules, and every non-MCP tool family disabled.
for (const flag of ['--ignore-user-config', '--ignore-rules', '--ephemeral']) {
  if (!args.includes(flag)) {
    console.error(`fake-codex: missing ${flag}`);
    process.exit(2);
  }
}
const disabled = args.flatMap((a, i) => (a === '--disable' ? [args[i + 1]] : []));
for (const feature of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use']) {
  if (!disabled.includes(feature)) {
    console.error(`fake-codex: feature ${feature} must be disabled`);
    process.exit(2);
  }
}
const sandbox = args[args.indexOf('--sandbox') + 1];
if (sandbox !== 'read-only') {
  console.error('fake-codex: --sandbox read-only is required');
  process.exit(2);
}
const config = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '-c' || args[i] === '--config') {
    const [k, ...v] = args[i + 1].split('=');
    config[k] = v.join('=').replace(/^"|"$/g, '');
  }
}
const url = config['mcp_servers.motion_studio.url'];
const envVar = config['mcp_servers.motion_studio.bearer_token_env_var'];
if (!url || !envVar || !process.env[envVar]) {
  console.error('fake-codex: missing per-invocation MCP url or bearer token env var');
  process.exit(2);
}
if (args.some((a) => a.includes(process.env[envVar]))) {
  console.error('fake-codex: the token must not appear in argv');
  process.exit(3);
}

const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const prompt = await readStdin();
emit({ type: 'thread.started', thread_id: 'fake-thread' });
emit({ type: 'turn.started' });
const client = createMcpClient(url, `Bearer ${process.env[envVar]}`);
await client.initialize();
const res = await proposeTitle(client, projectIdFrom(prompt), 'From Codex');
emit({
  type: 'item.completed',
  item: {
    id: 'item_1',
    type: 'mcp_tool_call',
    server: 'motion_studio',
    tool: 'edit_propose',
    status: 'completed',
  },
});
emit({
  type: 'item.completed',
  item: { id: 'item_2', type: 'agent_message', text: `Proposed ${res.proposal?.id ?? 'nothing'}.` },
});
emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
