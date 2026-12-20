// Only these fixed diagnostics may leave an adapter. Raw SDK errors can
// include request headers, tool arguments, response bodies and local paths.
const messages = {
  NOT_SIGNED_IN: 'The agent is not signed in. Sign in or check the endpoint credentials, then retry.',
  TIMEOUT: 'The agent timed out. Retry with a shorter request.',
  ENDPOINT_ERROR: 'The model endpoint failed. Check the destination and model, then retry.',
  TOOL_FAILURE: 'An agent tool failed. Re-read the timeline and retry the edit.',
  CLI_ERROR: 'The agent CLI failed. Check the installation and retry.',
} as const;
export type FailureCode = keyof typeof messages;
export class AgentFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly reason:
      | 'request'
      | 'configuration'
      | 'process exit'
      | 'tool result'
      | 'deadline'
      | 'agent response',
    readonly httpStatus?: number,
    readonly limitMinutes?: number,
  ) {
    super(
      code === 'TIMEOUT' && limitMinutes !== undefined
        ? `The agent reached the turn time limit of ${limitMinutes} ${limitMinutes === 1 ? 'minute' : 'minutes'}.`
        : messages[code],
    );
  }
}

export function turnTimeoutFailure(deadlineMs?: number) {
  if (deadlineMs === undefined || !Number.isFinite(deadlineMs) || deadlineMs <= 0)
    return new AgentFailure('TIMEOUT', 'deadline');
  const limitMinutes = Math.max(1, Math.round(deadlineMs / 60_000));
  return new AgentFailure('TIMEOUT', 'deadline', undefined, limitMinutes);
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
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    /not (?:signed|logged) in|unauthorized|authentication[_ ](?:failed|required|error)|please (?:log|sign) in|invalid (?:api key|token)|\b401\b/i.test(
      detail,
    )
  )
    return new AgentFailure('NOT_SIGNED_IN', 'request', httpStatus);
  if (httpStatus === 408 || httpStatus === 504 || /timeout|timed out/i.test(detail))
    return new AgentFailure('TIMEOUT', 'deadline', httpStatus);
  if (/tool (?:call )?failed|tool[_ ]error/i.test(detail))
    return new AgentFailure('TOOL_FAILURE', 'tool result');
  return new AgentFailure(
    endpoint ? 'ENDPOINT_ERROR' : 'CLI_ERROR',
    endpoint ? 'request' : 'agent response',
    httpStatus,
  );
}
