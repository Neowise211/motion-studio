// Server-side preparation of a batch before the writer sees it: compiles every `motion.define` with the sandbox
// compiler. Owner: lane G (generation). Called by the edits and proposals routes (lanes C and H) as:
//   const prepared = prepareBatch(batch.commands); if (!prepared.ok) -> 422 with prepared.error
//   commit(state, batch, origin, prepared.value)
import type { AnyCommand, EditError, PreparedDefinitions, Result } from '@motion-studio/core';

export function prepareBatch(commands: readonly AnyCommand[]): Result<PreparedDefinitions, EditError> {
  const defines = commands.filter((c) => c.op === 'motion.define');
  if (defines.length === 0) return { ok: true, value: {} };
  return {
    ok: false,
    error: {
      code: 'COMPILE_ERROR',
      message: 'Generated components are not available yet (M4).',
      commandIndex: commands.findIndex((c) => c.op === 'motion.define'),
    },
  };
}
