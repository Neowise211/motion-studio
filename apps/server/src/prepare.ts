// Server-side preparation of a batch before the writer sees it: compiles every `motion.define` with the sandbox
// compiler. Owner: lane G (generation). Called by the edits and proposals routes (lanes C and H) as:
//   const prepared = prepareBatch(batch.commands); if (!prepared.ok) -> 422 with prepared.error
//   commit(state, batch, origin, prepared.value)
import type { AnyCommand, EditError, PreparedDefinitions, Result } from '@motion-studio/core';

import { compileDefinition } from '@motion-studio/sandbox';

export function prepareBatch(commands: readonly AnyCommand[]): Result<PreparedDefinitions, EditError> {
  const prepared: Record<string, { compiled: string }> = Object.create(null);
  for (const [commandIndex, command] of commands.entries()) {
    if (command.op !== 'motion.define') continue;
    const result = compileDefinition(command.source);
    if (!result.ok) return { ok: false, error: { ...result.error, commandIndex, path: ['source'] } };
    prepared[command.id] = result.value;
  }
  return { ok: true, value: prepared };
}
