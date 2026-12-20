import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { AgentAdapter, AgentEvent, McpEndpoint } from '../contract';
import { AgentFailure, classifyCliFailure, sanitizeCliDetail, TURN_DEADLINE_MESSAGE } from '../failures';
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
/** Used when the host passes no deadline (3 minutes, the default of `agentTurnMinutes`). */
const DEFAULT_DEADLINE_MS = 180_000;
type Cli = 'claude' | 'codex';
// Codex 0.179 dispatches MCP calls through its code-mode exec cell.
// Disabling code_mode_host breaks MCP. Only Motion Studio's proposal-level
// tools may run without an interactive approval in non-interactive exec.
export async function argsFor(id: Cli, dir: string, mcp: McpEndpoint) {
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
      'mcp_servers.motion_studio.default_tools_approval_mode="approve"',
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

export type ParseContext = {
  resetsAt?: number;
  extraSecrets?: readonly string[];
};

const MAX_STDERR_CHARS = 2048;

function extractJsonEvent(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readErrorText(event: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof event.result === 'string' && event.result.trim()) parts.push(event.result);
  if (Array.isArray(event.errors)) {
    for (const item of event.errors) {
      if (typeof item === 'string' && item.trim()) parts.push(item);
      else if (item && typeof item === 'object' && 'message' in item && typeof item.message === 'string')
        parts.push(item.message);
    }
  }
  const message = event.message;
  if (typeof message === 'string' && message.trim()) parts.push(message);
  if (message && typeof message === 'object' && 'content' in message && Array.isArray(message.content)) {
    for (const block of message.content) {
      if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
        parts.push(block.text);
    }
  }
  const err = event.error;
  if (typeof err === 'string' && err.trim()) parts.push(err);
  else if (err && typeof err === 'object') {
    if ('message' in err && typeof err.message === 'string' && err.message.trim()) parts.push(err.message);
    else if ('type' in err && typeof err.type === 'string' && err.type.trim()) parts.push(err.type);
  }
  return parts.join('\n');
}

function readRateLimitReset(event: Record<string, unknown>): number | undefined {
  if (event.type !== 'rate_limit_event') return undefined;
  const info = event.rate_limit_info;
  if (!info || typeof info !== 'object') return undefined;
  const status = 'status' in info ? info.status : undefined;
  const resetsAt = 'resetsAt' in info ? info.resetsAt : undefined;
  return status === 'rejected' && typeof resetsAt === 'number' ? resetsAt : undefined;
}

export function* parseLine(line: string, context?: ParseContext): Generator<AgentEvent> {
  // CLI launchers sometimes print a banner before the JSONL stream.
  const event = extractJsonEvent(line);
  if (!event) return;
  if (event.type === 'rate_limit_event') return;
  const err =
    event.error && typeof event.error === 'object' ? (event.error as Record<string, unknown>) : null;
  if (
    event.type === 'turn.failed' ||
    event.type === 'error' ||
    event.is_error ||
    (event.type === 'assistant' && event.error) ||
    (event.type === 'result' && event.subtype !== 'success')
  ) {
    const subtype =
      event.type === 'result'
        ? typeof event.subtype === 'string'
          ? event.subtype
          : event.is_error
            ? 'result_error'
            : undefined
        : event.type === 'assistant'
          ? typeof event.error === 'string'
            ? event.error
            : typeof err?.type === 'string'
              ? err.type
              : 'assistant_error'
          : event.type === 'turn.failed'
            ? typeof err?.code === 'string'
              ? err.code
              : 'turn.failed'
            : typeof event.code === 'string'
              ? event.code
              : typeof err?.code === 'string'
                ? err.code
                : 'error';
    const errorCode =
      typeof event.error === 'string'
        ? event.error
        : typeof err?.code === 'string'
          ? err.code
          : typeof err?.type === 'string'
            ? err.type
            : typeof event.code === 'string'
              ? event.code
              : undefined;
    throw classifyCliFailure({
      text: readErrorText(event),
      subtype,
      errorCode,
      resetsAt: context?.resetsAt,
      extraSecrets: context?.extraSecrets,
    });
  }
  if (event.type === 'turn.completed' || event.type === 'result') yield { kind: 'done' };
  if (event.type === 'item.completed') {
    const item =
      event.item && typeof event.item === 'object' ? (event.item as Record<string, unknown>) : null;
    if (!item) return;
    if (item.type === 'error' && item.severity !== 'warning') {
      throw classifyCliFailure({
        text: readErrorText(item),
        subtype: typeof item.code === 'string' ? item.code : 'item.error',
        errorCode: typeof item.code === 'string' ? item.code : undefined,
        resetsAt: context?.resetsAt,
        extraSecrets: context?.extraSecrets,
      });
    }
    if (item.type === 'agent_message' && typeof item.text === 'string')
      yield { kind: 'text', delta: item.text };
    if (item.type === 'mcp_tool_call') {
      const result =
        item.result && typeof item.result === 'object' ? (item.result as Record<string, unknown>) : null;
      const structured =
        result?.structuredContent && typeof result.structuredContent === 'object'
          ? (result.structuredContent as Record<string, unknown>)
          : null;
      yield {
        kind: 'tool',
        name: String(item.tool ?? 'MCP'),
        ok: item.status === 'completed' && !result?.isError && structured?.ok !== false,
      };
    }
  }
  const message =
    event.message && typeof event.message === 'object' ? (event.message as Record<string, unknown>) : null;
  if (event.type === 'user' && Array.isArray(message?.content)) {
    for (const block of message.content) {
      if (block?.type === 'tool_result' && block.is_error) yield { kind: 'tool', name: 'MCP', ok: false };
    }
  }
  if (event.type === 'assistant' && Array.isArray(message?.content)) {
    for (const block of message.content) {
      if (block?.type === 'text' && typeof block.text === 'string') yield { kind: 'text', delta: block.text };
      if (block?.type === 'tool_use' && typeof block.name === 'string')
        yield { kind: 'tool', name: block.name.replace(/^mcp__motion_studio__/, '') };
    }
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
        const deadline = AbortSignal.timeout(turn.deadlineMs ?? DEFAULT_DEADLINE_MS);
        const stop = AbortSignal.any([signal, deadline]);
        stop.throwIfAborted();
        const child = spawn(executable, args, {
          cwd: dir,
          env: { ...environment(id), [mcp.tokenEnvVar]: mcp.token },
          shell: false,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stderrBuffer = '';
        let firstStderrLine = '';
        let diagnostic: AgentFailure | undefined;
        let lastResetsAt: number | undefined;
        const extraSecrets = mcp.token ? [mcp.token] : [];
        // Keep only a small, redacted stderr window so failures can be classified without retaining sensitive output.
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
          const safeChunk = mcp.token ? chunk.replaceAll(mcp.token, '[redacted]') : chunk;
          if (stderrBuffer.length < MAX_STDERR_CHARS) {
            stderrBuffer += safeChunk.slice(0, MAX_STDERR_CHARS - stderrBuffer.length);
          }
          if (!firstStderrLine) firstStderrLine = sanitizeCliDetail(stderrBuffer, 200, extraSecrets);
          const failure = classifyCliFailure({
            text: stderrBuffer,
            subtype: 'stderr',
            reason: 'process exit',
            extraSecrets,
          });
          if (failure.code !== 'CLI_ERROR') diagnostic = failure;
        });
        type ExitInfo = { code: number | null; signal: NodeJS.Signals | null; spawnErrorCode?: string };
        const exit = new Promise<ExitInfo>((finish) => {
          let settled = false;
          const resolveOnce = (info: ExitInfo) => {
            if (settled) return;
            settled = true;
            finish(info);
          };
          child.once('error', (err: NodeJS.ErrnoException) =>
            resolveOnce({ code: null, signal: null, spawnErrorCode: err?.code }),
          );
          child.once('close', (code, exitSignal) => resolveOnce({ code, signal: exitSignal }));
        });
        const kill = () => killTree(child.pid);
        stop.addEventListener('abort', kill, { once: true });
        try {
          child.stdin.on('error', () => {});
          child.stdin.end(promptFor(turn));
          let done = false;
          for await (const line of createInterface({ input: child.stdout })) {
            if (!line.trim()) continue;
            const redacted = mcp.token ? line.replaceAll(mcp.token, '[redacted]') : line;
            const rawEvent = extractJsonEvent(redacted);
            const resetEpoch = rawEvent ? readRateLimitReset(rawEvent) : undefined;
            if (resetEpoch !== undefined) lastResetsAt = resetEpoch;
            for (const event of parseLine(redacted, { resetsAt: lastResetsAt, extraSecrets })) {
              if (event.kind === 'done') done = true;
              else yield event;
            }
          }
          const exitInfo = await exit;
          signal.throwIfAborted();
          if (deadline.aborted) {
            throw new AgentFailure('TIMEOUT', 'deadline', undefined, {
              subtype: 'turn_deadline',
              message: TURN_DEADLINE_MESSAGE,
            });
          }
          if (exitInfo.spawnErrorCode === 'ENOENT') {
            throw new AgentFailure('CLI_ERROR', 'process exit', undefined, {
              subtype: 'ENOENT',
              message: 'The agent CLI was not found. Check the installation and retry.',
            });
          }
          const success = exitInfo.code === 0 && exitInfo.signal === null && !exitInfo.spawnErrorCode;
          if (!success || !done) {
            if (diagnostic) throw diagnostic;
            const exitSubtype =
              exitInfo.code !== null
                ? `exit_${exitInfo.code}`
                : exitInfo.signal
                  ? `signal_${exitInfo.signal}`
                  : (exitInfo.spawnErrorCode ?? 'process_exit');
            if (lastResetsAt !== undefined && !done) {
              throw classifyCliFailure({
                text: firstStderrLine || 'usage limit reached',
                subtype: exitSubtype,
                reason: 'process exit',
                resetsAt: lastResetsAt,
                extraSecrets,
              });
            }
            if (success && !done) {
              throw new AgentFailure('CLI_ERROR', 'process exit', undefined, {
                subtype: 'missing_result',
                detail: firstStderrLine || undefined,
                message: firstStderrLine
                  ? `The agent CLI failed: ${firstStderrLine}`
                  : 'The agent CLI exited before returning a result. Check the installation and retry.',
              });
            }
            throw classifyCliFailure({
              text: firstStderrLine,
              subtype: exitSubtype,
              reason: 'process exit',
              exitCode: exitInfo.code,
              exitSignal: exitInfo.signal,
              extraSecrets,
            });
          }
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
