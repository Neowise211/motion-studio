// Server-side preparation of a batch before the writer sees it: compiles every `motion.define` with the sandbox
// compiler. Owner: lane G (generation). Called by the edits and proposals routes (lanes C and H) as:
//   const prepared = prepareBatch(batch.commands); if (!prepared.ok) -> 422 with prepared.error
//   commit(state, batch, origin, prepared.value)
import type { AnyCommand, EditError, PreparedDefinitions, Result } from '@motion-studio/core';

import { compileDefinition, createSceneRunner, type SceneRunner } from '@motion-studio/sandbox';

let runnerPromise: Promise<SceneRunner> | undefined;
function getRunner() {
  runnerPromise ??= createSceneRunner();
  return runnerPromise;
}

export async function prepareBatch(
  commands: readonly AnyCommand[],
): Promise<Result<PreparedDefinitions, EditError>> {
  const prepared: Record<string, { compiled: string }> = Object.create(null);
  const runner = await getRunner();
  await runner.ready();
  runner.beginFrame();
  for (const [commandIndex, command] of commands.entries()) {
    if (command.op !== 'motion.define') continue;
    const result = compileDefinition(command.source);
    if (!result.ok) return { ok: false, error: { ...result.error, commandIndex, path: ['source'] } };
    for (const frame of [0, 30, 59]) {
      const sample = runner.render(result.value.compiled, {
        frame,
        duration: 60,
        fps: 30,
        width: 1080,
        height: 1920,
        props: {},
      });
      if (!sample.ok)
        return {
          ok: false,
          error: { code: 'COMPILE_ERROR', message: sample.error.message, commandIndex, path: ['source'] },
        };
    }
    prepared[command.id] = result.value;
  }
  return { ok: true, value: prepared };
}
