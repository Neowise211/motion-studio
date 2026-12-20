// Only these fixed diagnostics (or a sanitized, capped CLI first line) may leave an adapter.
// Raw SDK errors can include request headers, tool arguments, response bodies and local paths.
const messages = {
  NOT_SIGNED_IN: 'The agent is not signed in. Sign in or check the endpoint credentials, then retry.',
  USAGE_LIMIT: 'The agent reached its usage or rate limit. Wait for the limit to reset, then retry.',
  MAX_TURNS: 'The agent reached its maximum number of turns. Retry to continue from where it stopped.',
  CONTEXT_TOO_LONG:
    'The conversation or prompt is too long for the agent. Start a new conversation or shorten the request.',
  NETWORK_ERROR:
    'The agent could not reach its service due to a network error. Check your connection and retry.',
  TIMEOUT: 'The agent timed out. Retry with a shorter request.',
  ENDPOINT_ERROR: 'The model endpoint failed. Check the destination and model, then retry.',
  TOOL_FAILURE: 'An agent tool failed. Re-read the timeline and retry the edit.',
  CLI_ERROR: 'The agent CLI failed. Check the installation and retry.',
} as const;
export const TURN_DEADLINE_MESSAGE =
  'The agent timed out after reaching the turn deadline. Retry with a shorter request or raise the turn limit in Settings.';

const shortReasons: Record<FailureCode, string> = {
  NOT_SIGNED_IN: 'not signed in',
  USAGE_LIMIT: 'usage or rate limit reached',
  MAX_TURNS: 'maximum number of turns reached',
  CONTEXT_TOO_LONG: 'conversation or prompt too long',
  NETWORK_ERROR: 'network error',
  TIMEOUT: 'timed out',
  ENDPOINT_ERROR: 'model endpoint failed',
  TOOL_FAILURE: 'an agent tool failed',
  CLI_ERROR: 'the agent CLI failed',
};

const MAX_DETAIL_CHARS = 200;
const MAX_RESET_CHARS = 80;
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, 'g');

export type FailureCode = keyof typeof messages;
export type FailureReason =
  'request' | 'configuration' | 'process exit' | 'tool result' | 'deadline' | 'agent response';
export type FailureMeta = {
  /** Overrides the default fixed user message when a more specific safe message is available. */
  message?: string;
  /** Structured CLI subtype or exit marker (e.g. `error_max_turns`, `turn.failed`, `exit_1`). */
  subtype?: string;
  /** Sanitized first line of CLI error output, trimmed to 200 characters. */
  detail?: string;
  /** Parsed reset time for usage or rate limits, when provided by the CLI. */
  reset?: string;
};

export class AgentFailure extends Error {
  readonly subtype?: string;
  readonly detail?: string;
  readonly reset?: string;
  constructor(
    readonly code: FailureCode,
    readonly reason: FailureReason,
    readonly httpStatus?: number,
    meta?: FailureMeta,
  ) {
    super(meta?.message ?? messages[code]);
    this.subtype = sanitizeSubtype(meta?.subtype);
    this.detail = meta?.detail ? sanitizeCliDetail(meta.detail) || undefined : undefined;
    this.reset = meta?.reset ? sanitizeCliDetail(meta.reset, MAX_RESET_CHARS) || undefined : undefined;
  }
}

export function sanitizeSubtype(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^[a-zA-Z0-9._:-]{1,64}$/.test(raw) ? raw : undefined;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strip ANSI codes, secret-like tokens, URL credentials and home folder paths,
 * then return the first non-empty line trimmed to `maxChars`.
 */
export function sanitizeCliDetail(
  raw: string,
  maxChars = MAX_DETAIL_CHARS,
  extraSecrets: readonly string[] = [],
): string {
  const first = raw
    .replace(ANSI_ESCAPE, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!first) return '';
  let text = first;
  const envSecrets = [
    process.env.ANTHROPIC_API_KEY,
    process.env.OPENAI_API_KEY,
    process.env.CLAUDE_CODE_OAUTH_TOKEN,
    ...extraSecrets,
  ];
  for (const secret of envSecrets) {
    if (secret && secret.length >= 8) text = text.replaceAll(secret, '[redacted]');
  }
  const homeDirs = [process.env.HOME, process.env.USERPROFILE].filter(
    (dir): dir is string => typeof dir === 'string' && dir.length > 1,
  );
  for (const dir of homeDirs) {
    text = text.replace(new RegExp(escapeRegExp(dir), 'gi'), '~');
  }
  text = text
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/gi, 'https://[redacted]@')
    .replace(/\bauthorization\s*:\s*[^\n,;]+/gi, 'Authorization: [redacted]')
    .replace(/\bbearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\bbasic\s+[A-Za-z0-9+/=]{12,}/gi, 'Basic [redacted]')
    .replace(
      /\b((?:api[-_]?key|access[-_]?token|refresh[-_]?token|auth[-_]?token|id[-_]?token|session[-_]?token|oauth[-_]?token|token|secret|password)\s*[:=]\s*["']?)[^\s"'&,;)]+/gi,
      '$1[redacted]',
    )
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{12,}\b/g, '[redacted]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted]')
    .replace(/\bAKIA[0-9A-Z]{12,}\b/g, '[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '[redacted]')
    .replace(/(?:\/Users|\/home)\/[^/\s"'`,;:)]+/g, '~')
    .replace(/[A-Za-z]:[\\/]Users[\\/][^\\/\s"'`,;:)]+/g, '~')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > maxChars) return `${text.slice(0, maxChars - 1).trimEnd()}…`;
  return text;
}

function formatUtcTimestamp(epoch: number): string | undefined {
  if (!Number.isFinite(epoch) || epoch <= 0) return undefined;
  const ms = epoch > 1e12 ? epoch : epoch * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return undefined;
  return `${date.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

/** Extract a human-readable reset time from CLI rate/usage limit output or epoch seconds. */
export function extractResetTime(text: string, resetsAt?: number): string | undefined {
  const pipeEpoch = text.match(/usage limit reached\|(\d{10,13})/i);
  if (pipeEpoch) {
    const formatted = formatUtcTimestamp(Number(pipeEpoch[1]));
    if (formatted) return formatted;
  }
  const resets = text.match(
    /\bresets?\s+(?:(?:at|on)\s+)?(?!your\b|the\b)([A-Za-z0-9:,./+ -]+?(?:\s*\([^)\n]+\))?)(?=\s*(?:\.\s|\.$|[|;\n]|$))/i,
  );
  if (resets?.[1]) {
    const cleaned = sanitizeCliDetail(resets[1], MAX_RESET_CHARS);
    if (cleaned) return cleaned;
  }
  const tryAgain = text.match(/\btry again\s+(at|in)\s+([^;\n|]+?)(?=\s*(?:\.\s|\.$|[|;\n]|$))/i);
  if (tryAgain?.[1] && tryAgain?.[2]) {
    const cleaned = sanitizeCliDetail(`${tryAgain[1]} ${tryAgain[2]}`, MAX_RESET_CHARS);
    if (cleaned) return cleaned;
  }
  const retryAfter = text.match(
    /\bretry[- ]after[:\s]+(\d+\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?)?)/i,
  );
  if (retryAfter?.[1]) {
    const cleaned = sanitizeCliDetail(`in ${retryAfter[1]}`, MAX_RESET_CHARS);
    if (cleaned) return cleaned;
  }
  if (typeof resetsAt === 'number') return formatUtcTimestamp(resetsAt);
  return undefined;
}

function usageLimitMessage(reset?: string) {
  return reset
    ? `The agent reached its usage or rate limit (resets ${reset}). Wait for the limit to reset, then retry.`
    : messages.USAGE_LIMIT;
}

/** Build the user-facing error message when proposals were already created before the turn failed. */
export function partialFailureMessage(proposalCount: number, failure: AgentFailure): string {
  const proposals = `${proposalCount} ${proposalCount === 1 ? 'proposal' : 'proposals'}`;
  let reason: string;
  if (failure.code === 'USAGE_LIMIT') {
    reason = failure.reset
      ? `usage or rate limit reached (resets ${failure.reset}). Wait for the limit to reset, then retry.`
      : 'usage or rate limit reached. Wait for the limit to reset, then retry.';
  } else if (failure.code === 'MAX_TURNS') {
    reason = 'maximum number of turns reached. Retry to continue from where it stopped.';
  } else if (failure.code === 'TIMEOUT' && failure.subtype === 'turn_deadline') {
    reason =
      'timed out at the turn deadline. Retry with a shorter request or raise the turn limit in Settings.';
  } else if (failure.code === 'CLI_ERROR' && failure.detail) {
    reason = /[.!?…]$/.test(failure.detail) ? failure.detail : `${failure.detail}.`;
  } else {
    reason = `${shortReasons[failure.code]}.`;
  }
  return `The agent stopped after making ${proposals}: ${reason}`;
}

export type CliFailureInput = {
  text?: string;
  subtype?: string;
  errorCode?: string;
  reason?: FailureReason;
  resetsAt?: number;
  exitCode?: number | null;
  exitSignal?: string | null;
  extraSecrets?: readonly string[];
};

const AUTH_PATTERN =
  /not (?:signed|logged) in|unauthorized|authentication[_ ](?:failed|required|error)|please (?:log|sign) in|invalid (?:api key|token|credentials)|login required|oauth token.*(?:expired|revoked|invalid)|auth(?:entication)? (?:expired|missing|token)|run [`'"]?(?:claude|codex) (?:auth )?login|\b401\b|\b403\b/i;
const USAGE_PATTERN =
  /\bhit your (?:usage |rate )?limit\b|usage limit|rate[ _-]?limit|quota exceeded|exceeded (?:your |the )?(?:current )?quota|out of quota|insufficient[_ ]quota|too many requests|\b429\b|billing[_ ]error|credit balance (?:is )?too low|max[_ ]budget|spending limit/i;
const MAX_TURNS_PATTERN =
  /error_max_turns|reached (?:the )?max(?:imum)? (?:number of )?turns|max(?:imum)? turns (?:reached|exceeded)|turn limit reached/i;
const CONTEXT_PATTERN =
  /prompt is too long|context (?:length|window) exceeded|maximum context length|too many tokens|input (?:is )?too long|input exceeds the context window|token limit exceeded|request too large|context_length_exceeded|prompt_too_long/i;
const TIMEOUT_PATTERN = /timeout|timed out|\b408\b|\b504\b/i;
const NETWORK_PATTERN =
  /network error|fetch failed|connection (?:refused|reset|closed|dropped|lost|error)|socket hang up|econnrefused|econnreset|enotfound|etimedout|ehostunreach|eai_again|\bdns\b|unable to connect|could not connect|service unavailable|\b502\b|\b503\b|bad gateway|\btls\b|ssl error|certificate/i;
const TOOL_PATTERN = /tool (?:call )?failed|tool[_ ]error/i;

/** Classify a parsed CLI error event or process exit into an AgentFailure with safe metadata. */
export function classifyCliFailure(input: CliFailureInput): AgentFailure {
  const reason: FailureReason = input.reason ?? 'agent response';
  const subtype = sanitizeSubtype(input.subtype ?? input.errorCode);
  const rawText = input.text ?? '';
  const detail = rawText ? sanitizeCliDetail(rawText, MAX_DETAIL_CHARS, input.extraSecrets) : '';
  const probe = `${input.subtype ?? ''} ${input.errorCode ?? ''} ${rawText}`;
  const baseMeta: FailureMeta = {
    ...(subtype ? { subtype } : {}),
    ...(detail ? { detail } : {}),
  };

  if (input.subtype === 'error_max_turns') return new AgentFailure('MAX_TURNS', reason, undefined, baseMeta);
  if (
    input.subtype === 'error_max_budget_usd' ||
    input.errorCode === 'billing_error' ||
    input.errorCode === 'rate_limit'
  ) {
    const reset = extractResetTime(rawText, input.resetsAt);
    return new AgentFailure('USAGE_LIMIT', reason, undefined, {
      ...baseMeta,
      reset,
      message: usageLimitMessage(reset),
    });
  }
  if (input.errorCode === 'authentication_failed') {
    return new AgentFailure('NOT_SIGNED_IN', reason, undefined, baseMeta);
  }

  if (AUTH_PATTERN.test(probe)) return new AgentFailure('NOT_SIGNED_IN', reason, undefined, baseMeta);
  if (USAGE_PATTERN.test(probe)) {
    const reset = extractResetTime(rawText, input.resetsAt);
    return new AgentFailure('USAGE_LIMIT', reason, undefined, {
      ...baseMeta,
      reset,
      message: usageLimitMessage(reset),
    });
  }
  if (MAX_TURNS_PATTERN.test(probe)) return new AgentFailure('MAX_TURNS', reason, undefined, baseMeta);
  if (CONTEXT_PATTERN.test(probe)) return new AgentFailure('CONTEXT_TOO_LONG', reason, undefined, baseMeta);
  if (TIMEOUT_PATTERN.test(probe)) return new AgentFailure('TIMEOUT', 'deadline', undefined, baseMeta);
  if (NETWORK_PATTERN.test(probe)) return new AgentFailure('NETWORK_ERROR', reason, undefined, baseMeta);
  if (TOOL_PATTERN.test(probe)) return new AgentFailure('TOOL_FAILURE', 'tool result', undefined, baseMeta);

  let message: string = messages.CLI_ERROR;
  if (detail) {
    message = `The agent CLI failed: ${detail}`;
  } else if (typeof input.exitCode === 'number' && input.exitCode !== 0) {
    message = `The agent CLI exited with code ${input.exitCode}. Check the installation and retry.`;
  } else if (input.exitSignal) {
    message = `The agent CLI was stopped by signal ${input.exitSignal}. Retry the request.`;
  }
  return new AgentFailure('CLI_ERROR', reason, undefined, { ...baseMeta, message });
}

export function classifyFailure(error: unknown, endpoint: boolean) {
  if (error instanceof AgentFailure) return error;
  const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
  const httpStatus =
    typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 600
      ? status
      : undefined;
  const detail =
    error instanceof Error ? `${error.name} ${error.message}` : typeof error === 'string' ? error : '';
  if (httpStatus === 401 || httpStatus === 403 || AUTH_PATTERN.test(detail))
    return new AgentFailure('NOT_SIGNED_IN', 'request', httpStatus);
  if (httpStatus === 429 || USAGE_PATTERN.test(detail))
    return new AgentFailure('USAGE_LIMIT', 'request', httpStatus);
  if (MAX_TURNS_PATTERN.test(detail)) return new AgentFailure('MAX_TURNS', 'agent response', httpStatus);
  if (CONTEXT_PATTERN.test(detail)) return new AgentFailure('CONTEXT_TOO_LONG', 'request', httpStatus);
  if (httpStatus === 408 || httpStatus === 504 || /timeout|timed out/i.test(detail))
    return new AgentFailure('TIMEOUT', 'deadline', httpStatus);
  if (httpStatus === 502 || httpStatus === 503 || NETWORK_PATTERN.test(detail))
    return new AgentFailure('NETWORK_ERROR', 'request', httpStatus);
  if (TOOL_PATTERN.test(detail)) return new AgentFailure('TOOL_FAILURE', 'tool result');
  return new AgentFailure(
    endpoint ? 'ENDPOINT_ERROR' : 'CLI_ERROR',
    endpoint ? 'request' : 'agent response',
    httpStatus,
  );
}
