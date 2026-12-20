import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentTurn } from '../contract';
import {
  AgentFailure,
  classifyCliFailure,
  partialFailureMessage,
  sanitizeCliDetail,
  sanitizeSubtype,
  TURN_DEADLINE_MESSAGE,
} from '../failures';
import { argsFor, cli, parseLine } from './cli';

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function makeFakeCli(script: string) {
  const dir = await mkdtemp(join(tmpdir(), 'ms-fake-cli-'));
  tempDirs.push(dir);
  const bin = join(dir, 'fake-cli.mjs');
  await writeFile(bin, `#!/usr/bin/env node\n${script}\n`, 'utf8');
  await chmod(bin, 0o755);
  return bin;
}

const dummyTurn: AgentTurn = {
  runId: 'run_0123456789abcdef',
  projectId: 'prj_0123456789abcdef',
  revision: 1,
  prompt: 'Make a promo clip',
  history: [],
};

const dummyMcp = {
  url: 'http://127.0.0.1:4317/mcp',
  tokenEnvVar: 'MOTION_STUDIO_MCP_TOKEN',
  token: 'mcp-secret-token-value',
};

async function collectError(adapter: ReturnType<typeof cli>, turn = dummyTurn) {
  try {
    for await (const _ of adapter.run(
      turn,
      { tools: {} as never, mcp: dummyMcp },
      new AbortController().signal,
    )) {
      /* drain */
    }
    throw new Error('Expected run() to throw');
  } catch (error) {
    return error;
  }
}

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

it('grants noninteractive approval only to the editor MCP server and keeps host tools disabled', async () => {
  const args = await argsFor('codex', 'empty', {
    url: 'http://127.0.0.1:4317/mcp',
    tokenEnvVar: 'MOTION_STUDIO_MCP_TOKEN',
    token: 'test-value',
  });
  const overrides = args.flatMap((arg, i) => (arg === '-c' ? [args[i + 1]] : []));
  expect(overrides.filter((arg) => arg?.includes('approval'))).toEqual([
    'mcp_servers.motion_studio.default_tools_approval_mode="approve"',
  ]);
  expect(overrides).toContain('web_search="disabled"');
  const disabled = args.flatMap((arg, i) => (arg === '--disable' ? [args[i + 1]] : []));
  expect(disabled).toEqual(
    expect.arrayContaining([
      'goals',
      'shell_tool',
      'unified_exec',
      'apps',
      'plugins',
      'browser_use',
      'computer_use',
      'multi_agent',
    ]),
  );
  expect(disabled).not.toContain('code_mode_host');
  expect(args.join(' ')).not.toContain('test-value');
});

describe('Claude Code stream-json failure classification', () => {
  it.each([
    [
      {
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: "You've hit your limit · resets 3pm (Asia/Manila)",
      },
      'USAGE_LIMIT',
      'success',
      '3pm (Asia/Manila)',
    ],
    [
      {
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Claude AI usage limit reached|1734567890',
      },
      'USAGE_LIMIT',
      'success',
      '2024-12-19 00:24 UTC',
    ],
    [
      {
        type: 'result',
        subtype: 'error_max_budget_usd',
        is_error: true,
        result: 'Max budget reached',
      },
      'USAGE_LIMIT',
      'error_max_budget_usd',
      'usage or rate limit',
    ],
    [
      {
        type: 'result',
        subtype: 'error_max_turns',
        is_error: true,
        result: 'Reached max turns',
      },
      'MAX_TURNS',
      'error_max_turns',
      'maximum number of turns',
    ],
    [
      {
        type: 'assistant',
        error: 'rate_limit',
        message: { content: [{ type: 'text', text: "You've hit your limit · resets in 2 hours" }] },
      },
      'USAGE_LIMIT',
      'rate_limit',
      'in 2 hours',
    ],
    [
      {
        type: 'assistant',
        error: 'billing_error',
        message: { content: [{ type: 'text', text: 'Credit balance is too low' }] },
      },
      'USAGE_LIMIT',
      'billing_error',
      'usage or rate limit',
    ],
    [
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['Prompt is too long: 210000 tokens > 200000 maximum'],
      },
      'CONTEXT_TOO_LONG',
      'error_during_execution',
      'too long',
    ],
    [
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        result: 'Network error: fetch failed',
      },
      'NETWORK_ERROR',
      'error_during_execution',
      'network error',
    ],
    [
      {
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Please run claude login to continue',
      },
      'NOT_SIGNED_IN',
      'success',
      'not signed in',
    ],
  ] as const)('maps %j to %s (%s)', (event, code, subtype, expectedText) => {
    expect(() => [...parseLine(JSON.stringify(event))]).toThrow(
      expect.objectContaining({
        code,
        subtype,
        message: expect.stringContaining(expectedText),
      }),
    );
  });

  it('sanitizes other CLI errors to a safe first line trimmed to 200 characters', () => {
    const longSuffix = 'x'.repeat(240);
    const macHome = `${'/'}Users${'/'}alice`;
    const fakeKey = ['sk', 'ant', 'api03', 'secretvalue123456'].join('-');
    const event = {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      result: `Could not open ${macHome}/work/config.json with ${fakeKey} and Bearer jwt-secret-value ${longSuffix}\nSecond line with secret=topsecret`,
    };
    let caught: AgentFailure | undefined;
    try {
      [...parseLine(JSON.stringify(event))];
    } catch (error) {
      caught = error as AgentFailure;
    }
    expect(caught).toBeInstanceOf(AgentFailure);
    expect(caught?.code).toBe('CLI_ERROR');
    expect(caught?.subtype).toBe('error_during_execution');
    expect(caught?.detail?.length).toBeLessThanOrEqual(200);
    expect(caught?.detail).toContain('~/work/config.json');
    expect(caught?.detail).not.toContain('alice');
    expect(caught?.detail).not.toContain(fakeKey);
    expect(caught?.detail).not.toContain('jwt-secret-value');
    expect(caught?.detail).not.toContain('topsecret');
    expect(caught?.detail).not.toContain('Second line');
    expect(caught?.message).toContain('The agent CLI failed: Could not open ~/work/config.json');
  });

  it('ignores malformed assistant content and handles normal success results', () => {
    expect([...parseLine(JSON.stringify({ type: 'assistant', message: {} }))]).toEqual([]);
    expect([
      ...parseLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done' })),
    ]).toEqual([{ kind: 'done' }]);
  });
});

describe('Codex exec --json failure classification', () => {
  it.each([
    [
      { type: 'turn.failed', error: { message: "You've hit your usage limit. Try again at 3:45 PM." } },
      'USAGE_LIMIT',
      'turn.failed',
      'at 3:45 PM',
    ],
    [
      {
        type: 'turn.failed',
        error: { message: 'Your input exceeds the context window of this model.' },
      },
      'CONTEXT_TOO_LONG',
      'turn.failed',
      'too long',
    ],
    [
      { type: 'turn.failed', error: { message: 'error sending request: connection refused' } },
      'NETWORK_ERROR',
      'turn.failed',
      'network error',
    ],
    [
      { type: 'error', message: 'You exceeded your current quota, please check your plan.' },
      'USAGE_LIMIT',
      'error',
      'usage or rate limit',
    ],
    [
      {
        type: 'item.completed',
        item: { type: 'error', severity: 'error', message: `Bad state at ${'/'}home${'/'}bob/project` },
      },
      'CLI_ERROR',
      'item.error',
      '~/project',
    ],
  ] as const)('maps %j to %s (%s)', (event, code, subtype, expectedText) => {
    expect(() => [...parseLine(JSON.stringify(event))]).toThrow(
      expect.objectContaining({
        code,
        subtype,
        message: expect.stringContaining(expectedText),
      }),
    );
  });

  it('ignores warning error items', () => {
    const line = JSON.stringify({
      type: 'item.completed',
      item: { type: 'error', severity: 'warning', message: 'non-fatal warning' },
    });
    expect([...parseLine(line)]).toEqual([]);
  });
});

describe('sanitizeCliDetail and helpers', () => {
  it('strips ANSI escapes, credentials, home paths, and caps length at 200', () => {
    const fakeGh = ['ghp', 'abcdefghijklmnopqrstuv'].join('_');
    const fakeSlack = ['xoxb', '123456', '789012', 'abcdef'].join('-');
    const fakeJwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig'].join('.');
    const winHome = ['C:', 'Users', 'carol'].join('\\');
    const raw = `\u001b[31mFailed\u001b[0m https://user:pass@example.com api_key: "mykey123" ${fakeGh} ${fakeSlack} ${fakeJwt} ${winHome}\\file.txt\nNext line`;
    const sanitized = sanitizeCliDetail(raw, 200, ['extra-runtime-secret']);
    expect(sanitized).not.toContain('\u001b');
    expect(sanitized).not.toContain('pass');
    expect(sanitized).not.toContain('mykey123');
    expect(sanitized).not.toContain(fakeGh);
    expect(sanitized).not.toContain(fakeSlack);
    expect(sanitized).not.toContain(fakeJwt);
    expect(sanitized).not.toContain('carol');
    expect(sanitized).not.toContain('Next line');
    expect(sanitized).toContain('~\\file.txt');
    expect(sanitizeCliDetail('a'.repeat(300)).length).toBe(200);
  });

  it('rejects unsafe subtype values', () => {
    expect(sanitizeSubtype('error_max_turns')).toBe('error_max_turns');
    expect(sanitizeSubtype('bad subtype with spaces')).toBeUndefined();
    expect(sanitizeSubtype('a'.repeat(80))).toBeUndefined();
  });

  it('formats partial proposal failure messages clearly', () => {
    const usage = classifyCliFailure({
      subtype: 'success',
      text: "You've hit your limit · resets 3pm (UTC)",
    });
    expect(partialFailureMessage(6, usage)).toBe(
      'The agent stopped after making 6 proposals: usage or rate limit reached (resets 3pm (UTC)). Wait for the limit to reset, then retry.',
    );
    const maxTurns = classifyCliFailure({ subtype: 'error_max_turns' });
    expect(partialFailureMessage(1, maxTurns)).toBe(
      'The agent stopped after making 1 proposal: maximum number of turns reached. Retry to continue from where it stopped.',
    );
    const deadline = new AgentFailure('TIMEOUT', 'deadline', undefined, {
      subtype: 'turn_deadline',
      message: TURN_DEADLINE_MESSAGE,
    });
    expect(partialFailureMessage(2, deadline)).toBe(
      'The agent stopped after making 2 proposals: timed out at the turn deadline. Retry with a shorter request or raise the turn limit in Settings.',
    );
    const other = classifyCliFailure({ subtype: 'exit_1', text: 'Unexpected crash' });
    expect(partialFailureMessage(3, other)).toBe(
      'The agent stopped after making 3 proposals: Unexpected crash.',
    );
  });
});

describe('cli() end-to-end process failure handling', () => {
  it('captures resetsAt from a prior rate_limit_event when assistant fails without reset text', async () => {
    const bin = await makeFakeCli(
      [
        `console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1734567890 } }));`,
        `console.log(JSON.stringify({ type: 'assistant', error: 'rate_limit' }));`,
        `process.exit(1);`,
      ].join('\n'),
    );
    const error = await collectError(cli('claude', bin));
    expect(error).toMatchObject({
      code: 'USAGE_LIMIT',
      subtype: 'rate_limit',
      message: expect.stringContaining('2024-12-19 00:24 UTC'),
    });
  });

  it('reports turn deadline clearly when the CLI exceeds deadlineMs', async () => {
    const bin = await makeFakeCli(`setTimeout(() => {}, 5000);`);
    const error = await collectError(cli('claude', bin), { ...dummyTurn, deadlineMs: 120 });
    expect(error).toMatchObject({
      code: 'TIMEOUT',
      reason: 'deadline',
      subtype: 'turn_deadline',
      message: TURN_DEADLINE_MESSAGE,
    });
  });

  it('classifies chunked stderr auth failure across stream chunks', async () => {
    const bin = await makeFakeCli(
      [
        `process.stderr.write('Not log');`,
        `setTimeout(() => { process.stderr.write('ged in\\n'); process.exit(1); }, 20);`,
      ].join('\n'),
    );
    const error = await collectError(cli('codex', bin));
    expect(error).toMatchObject({
      code: 'NOT_SIGNED_IN',
      reason: 'process exit',
    });
  });

  it('redacts tokens and home paths from stderr on non-zero exit', async () => {
    const macHome = `${'/'}Users${'/'}alice`;
    const fakeKey = ['sk', 'ant', 'api03', 'secretvalue1234'].join('-');
    const bin = await makeFakeCli(
      `process.stderr.write(${JSON.stringify(`Config error at ${macHome}/app with ${fakeKey} and ${dummyMcp.token}\n`)}); process.exit(2);`,
    );
    const error = (await collectError(cli('claude', bin))) as AgentFailure;
    expect(error.code).toBe('CLI_ERROR');
    expect(error.subtype).toBe('exit_2');
    expect(error.detail).toContain('~/app');
    expect(error.detail).not.toContain('alice');
    expect(error.detail).not.toContain(fakeKey);
    expect(error.detail).not.toContain(dummyMcp.token);
    expect(error.message).not.toContain(dummyMcp.token);
  });

  it('reports exit code when stderr is empty and missing_result when exit is 0 without result', async () => {
    const exitBin = await makeFakeCli(`process.exit(3);`);
    expect(await collectError(cli('codex', exitBin))).toMatchObject({
      code: 'CLI_ERROR',
      subtype: 'exit_3',
      message: expect.stringContaining('exited with code 3'),
    });
    const noResultBin = await makeFakeCli(
      `console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'partial' } }));`,
    );
    expect(await collectError(cli('codex', noResultBin))).toMatchObject({
      code: 'CLI_ERROR',
      subtype: 'missing_result',
      message: expect.stringContaining('before returning a result'),
    });
  });

  it('reports ENOENT when the CLI executable does not exist', async () => {
    const error = await collectError(cli('claude', '/nonexistent/path/to/missing-cli-binary'));
    expect(error).toMatchObject({
      code: 'CLI_ERROR',
      subtype: 'ENOENT',
      message: expect.stringContaining('not found'),
    });
  });
});
