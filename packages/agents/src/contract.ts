// The AgentAdapter contract. Every provider (Codex CLI, Claude Code, an OpenAI-compatible endpoint, the mock) is
// one implementation. Adapters never write the project: they reach it only through the ToolPort, whose only
// mutating tool creates a proposal. Owner: lane H.
import type { Id } from '@motion-studio/core';
import type { ToolInputs, ToolName, ToolOutputs } from './tools';

export type ProviderId = 'codex' | 'claude' | 'openai-compatible' | 'mock';

export type AgentTurn = {
  runId: Id;
  projectId: Id;
  /** Project revision when the turn started. Proposals are made against the revision the agent reads. */
  revision: number;
  prompt: string;
  /** Reference images the user attached to this message (read them with the `attachment_read` tool). */
  attachments?: { name: string; size: number }[];
  /** How long this turn may run, in milliseconds (setting `agentTurnMinutes`). Adapters use it for their own limits. */
  deadlineMs?: number;
  /** Earlier messages of this chat, oldest first. */
  history: { role: 'user' | 'assistant'; text: string }[];
};

export type AgentEvent =
  | { kind: 'text'; delta: string }
  | { kind: 'tool'; name: ToolName | string; ok?: boolean }
  | { kind: 'proposal'; id: Id }
  | { kind: 'error'; code: string; message: string }
  | { kind: 'done' };

/** How an adapter calls tools. In-process for the endpoint adapter; the MCP server routes to the same port. */
export interface ToolPort {
  call<N extends ToolName>(name: N, input: ToolInputs[N], signal: AbortSignal): Promise<ToolOutputs[N]>;
}

/** Where a CLI adapter finds the editor's MCP server for this run (per invocation, never global config). */
export type McpEndpoint = {
  /** Streamable HTTP URL on loopback, e.g. http://127.0.0.1:4317/mcp */
  url: string;
  /** Name of the env var that holds the run-scoped bearer token (the token itself never goes in argv). */
  tokenEnvVar: string;
  token: string;
};

export interface AgentAdapter {
  readonly id: ProviderId;
  readonly label: string;
  /** Whether the provider can run here (CLI on PATH and logged in, or endpoint configured). Never throws. */
  probe(): Promise<{ available: boolean; reason?: string; destination?: string }>;
  /** Run one chat turn. Must stop and clean up child processes when `signal` aborts. */
  run(
    turn: AgentTurn,
    ctx: { tools: ToolPort; mcp: McpEndpoint },
    signal: AbortSignal,
  ): AsyncIterable<AgentEvent>;
}
