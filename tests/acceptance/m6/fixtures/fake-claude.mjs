#!/usr/bin/env node
// Fake `claude -p --output-format stream-json` for the M6 acceptance tests. LOCKED test fixture.
// Reads the MCP server from `--mcp-config <file>` (ADR-007), the prompt from stdin, proposes one title through
// the real MCP server, and prints Claude Code stream-json lines.
import { readFileSync } from 'node:fs';
import { createMcpClient, projectIdFrom, proposeTitle, readStdin } from './mcp-client.mjs';

const args = process.argv.slice(2);
const need = ['-p', '--output-format', 'stream-json', '--mcp-config', '--strict-mcp-config'];
for (const flag of need) {
  if (!args.includes(flag)) {
    console.error(`fake-claude: missing ${flag}`);
    process.exit(2);
  }
}
const cfg = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8'));
const server = cfg.mcpServers?.motion_studio;
if (!server?.url) {
  console.error('fake-claude: no motion_studio server in --mcp-config');
  process.exit(2);
}
const expand = (v) => String(v).replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name] ?? '');
const authorization = expand(server.headers?.Authorization ?? server.headers?.authorization ?? '');

const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const prompt = await readStdin();
emit({
  type: 'system',
  subtype: 'init',
  session_id: 'fake-session',
  tools: ['mcp__motion_studio__edit_propose'],
});
const client = createMcpClient(server.url, authorization);
await client.initialize();
const res = await proposeTitle(client, projectIdFrom(prompt), 'From Claude');
emit({
  type: 'assistant',
  message: { content: [{ type: 'text', text: `Proposed ${res.proposal?.id ?? 'nothing'}.` }] },
  session_id: 'fake-session',
});
emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'fake-session' });
