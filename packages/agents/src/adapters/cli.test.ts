import { expect, it } from 'vitest';
import { parseLine } from './cli';

it('skips non-JSON banners and malformed lines while preserving valid events', () => {
  const lines = [
    'Launching agent…',
    '{truncated',
    'null',
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Ready' } }),
    'warning',
    JSON.stringify({ type: 'turn.completed' }),
  ];
  expect(lines.flatMap((line) => [...parseLine(line)])).toEqual([
    { kind: 'text', delta: 'Ready' },
    { kind: 'done' },
  ]);
});
it.each([
  [{ type: 'turn.failed', error: { message: 'Not logged in' } }, 'NOT_SIGNED_IN'],
  [{ type: 'assistant', error: 'authentication_failed' }, 'NOT_SIGNED_IN'],
  [{ type: 'error', message: 'request timed out' }, 'TIMEOUT'],
  [{ type: 'result', is_error: true, result: 'Tool call failed' }, 'TOOL_FAILURE'],
] as const)('classifies a structured failure without passing through raw CLI output', (event, code) => {
  const line = JSON.stringify({ ...event, details: 'private input' });
  expect(() => [...parseLine(line)]).toThrow(
    expect.objectContaining({ code, message: expect.not.stringContaining('private input') }),
  );
});
it('recognizes failed MCP calls even when the CLI command completed', () => {
  const item = {
    type: 'mcp_tool_call',
    tool: 'edit_propose',
    status: 'completed',
    result: { structuredContent: { ok: false } },
  };
  expect([...parseLine(JSON.stringify({ type: 'item.completed', item }))]).toEqual([
    { kind: 'tool', name: 'edit_propose', ok: false },
  ]);
});
