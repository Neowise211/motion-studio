import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { AgentAdapter, AgentEvent, McpEndpoint } from '../contract';
import { promptFor } from './prompt';

const disabled = [
  'shell_tool',
  'unified_exec',
  'apps',
  'plugins',
  'browser_use',
  'browser_use_external',
  'in_app_browser',
  'computer_use',
  'image_generation',
  'view_image',
  'multi_agent',
  'goals',
];
type Cli = 'claude' | 'codex';
async function argsFor(id: Cli, dir: string, mcp: McpEndpoint) {
  if (id === 'codex')
    return [
      'exec',
      '--json',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--no-subagents',
      '-c',
      'web_search="disabled"',
      ...disabled.flatMap((flag) => ['--disable', flag]),
      '-C',
      dir,
      '-c',
      `mcp_servers.motion_studio.url=${JSON.stringify(mcp.url)}`,
      '-c',
      `mcp_servers.motion_studio.bearer_token_env_var=${JSON.stringify(mcp.tokenEnvVar)}`,
      '-',
    ];
  const config = join(dir, 'mcp.json');
  await writeFile(
    config,
    JSON.stringify({
      mcpServers: {
        motion_studio: {
          type: 'http',
          url: mcp.url,
          headers: { Authorization: `Bearer \${${mcp.tokenEnvVar}}` },
        },
      },
    }),
    { mode: 0o600 },
  );
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--mcp-config',
    config,
    '--strict-mcp-config',
    '--tools',
    '',
    '--allowedTools',
    'mcp__motion_studio__*',
    '--no-session-persistence',
  ];
}

function environment(id: Cli) {
  const keys = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'SystemRoot',
    'TEMP',
    'TMP',
    ...(id === 'codex'
      ? ['CODEX_HOME', 'OPENAI_API_KEY']
      : ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY']),
  ];
  return Object.fromEntries(keys.map((k) => [k, process.env[k]]));
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      shell: false,
      stdio: 'ignore',
      env: environment('claude'),
    }).on('error', () => {});
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* already exited */
    }
  }
}

function* parseLine(line: string): Generator<AgentEvent> {
  const event = JSON.parse(line);
  if (
    event.type === 'turn.failed' ||
    event.type === 'error' ||
    event.is_error ||
    (event.type === 'result' && event.subtype !== 'success')
  )
    throw new Error('CLI turn failed.');
  if (event.type === 'turn.completed' || event.type === 'result') yield { kind: 'done' };
  if (event.type === 'item.completed') {
    const item = event.item;
    if (item.type === 'agent_message' && typeof item.text === 'string')
      yield { kind: 'text', delta: item.text };
    if (item.type === 'mcp_tool_call')
      yield { kind: 'tool', name: item.tool, ok: item.status === 'completed' };
  }
  if (event.type === 'assistant')
    for (const block of event.message.content) {
      if (block.type === 'text' && typeof block.text === 'string') yield { kind: 'text', delta: block.text };
      if (block.type === 'tool_use')
        yield { kind: 'tool', name: block.name.replace(/^mcp__motion_studio__/, '') };
    }
}

export function cli(id: Cli, bin = id as string): AgentAdapter {
  const executable = bin.includes('/') || bin.includes('\\') ? resolve(bin) : bin;
  return {
    id,
    label: id === 'claude' ? 'Claude Code' : 'Codex CLI',
    async probe() {
      const available = await new Promise<boolean>((finish) => {
        const child = spawn(executable, id === 'codex' ? ['login', 'status'] : ['auth', 'status'], {
          cwd: tmpdir(),
          env: environment(id),
          stdio: 'ignore',
          shell: false,
          windowsHide: true,
          detached: process.platform !== 'win32',
        });
        const timer = setTimeout(() => killTree(child.pid), 5000);
        child.once('error', () => finish(false));
        child.once('close', (code) => {
          clearTimeout(timer);
          finish(code === 0);
        });
      }).catch(() => false);
      return {
        available,
        destination: 'Local CLI',
        reason: available ? undefined : 'Install the CLI and sign in.',
      };
    },
    async *run(turn, { mcp }, signal) {
      signal.throwIfAborted();
      const dir = await mkdtemp(join(tmpdir(), 'motion-run-'));
      try {
        const args = await argsFor(id, dir, mcp);
        const stop = AbortSignal.any([signal, AbortSignal.timeout(180000)]);
        stop.throwIfAborted();
        const child = spawn(executable, args, {
          cwd: dir,
          env: { ...environment(id), [mcp.tokenEnvVar]: mcp.token },
          shell: false,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'ignore'],
        });
        const exit = new Promise<boolean>((finish) => {
          child.once('error', () => finish(false));
          child.once('close', (code) => finish(code === 0));
        });
        const kill = () => killTree(child.pid);
        stop.addEventListener('abort', kill, { once: true });
        try {
          child.stdin.on('error', () => {});
          child.stdin.end(promptFor(turn));
          let done = false;
          for await (const line of createInterface({ input: child.stdout })) {
            if (!line.trim()) continue;
            for (const event of parseLine(line.replaceAll(mcp.token, '[redacted]'))) {
              if (event.kind === 'done') done = true;
              else yield event;
            }
          }
          if (!(await exit) || !done) throw new Error('CLI did not finish.');
          stop.throwIfAborted();
          yield { kind: 'done' };
        } finally {
          stop.removeEventListener('abort', kill);
          if (child.exitCode === null && child.signalCode === null) kill();
          await exit;
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
