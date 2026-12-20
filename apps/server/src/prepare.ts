// Server-side preparation of a batch before the writer sees it: compiles every `motion.define` with the sandbox
// compiler. Owner: lane G (generation). Called by the edits and proposals routes (lanes C and H) as:
//   const prepared = prepareBatch(batch.commands); if (!prepared.ok) -> 422 with prepared.error
//   commit(state, batch, origin, prepared.value)
import { setImmediate } from 'node:timers/promises';
import {
  type AnyCommand,
  type EditError,
  type PreparedDefinitions,
  type Result,
  SCENE_LIMITS,
} from '@motion-studio/core';

import { compileDefinition, createSceneRunner, type SceneRunner } from '@motion-studio/sandbox';

// Playback keeps the strict per-sample deadline. Preparation runs once per proposal, often on a loaded machine, so
// each sample gets a wider wall-time budget and one retry before the scene is rejected.
export const PREPARE_SAMPLE_MS = Math.max(4 * SCENE_LIMITS.sampleDeadlineMs, 250);
export const PREPARE_DEFINITION_MS = 2000;
const TIMEOUT_MESSAGE = 'Scene timed out.';

let runnerPromise: Promise<SceneRunner> | undefined;
function getRunner() {
  runnerPromise ??= createSceneRunner();
  return runnerPromise;
}

export type PrepareOptions = { runner?: SceneRunner; now?: () => number };

export async function prepareBatch(
  commands: readonly AnyCommand[],
  options: PrepareOptions = {},
): Promise<Result<PreparedDefinitions, EditError>> {
  const prepared: Record<string, { compiled: string }> = Object.create(null);
  if (!commands.some((command) => command.op === 'motion.define')) return { ok: true, value: prepared };
  const runner = options.runner ?? (await getRunner());
  const now = options.now ?? (() => performance.now());
  await runner.ready();
  // Warm the runner (WASM instance, prelude parsing) so the first sample does not pay for it.
  runner.beginFrame();
  const warm = compileDefinition('export default () => <div />;');
  if (warm.ok) runner.render(warm.value.compiled, sampleInput(0), { preparation: true });
  let firstDefinition = true;
  for (const [commandIndex, command] of commands.entries()) {
    if (command.op !== 'motion.define') continue;
    // Let pending I/O run between synchronous groups of sandbox samples.
    if (!firstDefinition) await setImmediate();
    firstDefinition = false;
    const result = compileDefinition(command.source);
    if (!result.ok) return { ok: false, error: { ...result.error, commandIndex, path: ['source'] } };
    const started = now();
    const fail = (message: string) => ({
      ok: false as const,
      error: { code: 'COMPILE_ERROR' as const, message, commandIndex, path: ['source'] },
    });
    for (const frame of [0, 30, 59]) {
      let measured = 0;
      let attempts = 0;
      let failed = false;
      let message = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        const remaining = PREPARE_DEFINITION_MS - (now() - started);
        if (remaining <= 0) {
          if (attempts === 0) return fail(overBudget(frame, now() - started, attempts));
          break;
        }
        runner.beginFrame();
        const t0 = now();
        attempts++;
        const sample = runner.render(result.value.compiled, sampleInput(frame), {
          deadlineMs: Math.min(PREPARE_SAMPLE_MS, remaining),
          preparation: true,
        });
        measured = now() - t0;
        if (sample.ok) {
          failed = false;
          message = '';
          break;
        }
        failed = true;
        message = sample.error.message || 'Scene failed to render.';
        if (message !== TIMEOUT_MESSAGE) break;
      }
      if (failed) {
        if (message === TIMEOUT_MESSAGE)
          message = `${message} Frame ${frame} took ${Math.round(measured)} ms (limit ${PREPARE_SAMPLE_MS} ms per sample, ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}).`;
        return fail(message);
      }
      if (now() - started > PREPARE_DEFINITION_MS) return fail(overBudget(frame, now() - started, attempts));
    }
    prepared[command.id] = result.value;
  }
  return { ok: true, value: prepared };
}

function sampleInput(frame: number) {
  return { frame, duration: 60, fps: 30, width: 1080, height: 1920, props: {} };
}

function overBudget(frame: number, elapsed: number, attempts: number) {
  return `Scene timed out. Preparation exceeded ${PREPARE_DEFINITION_MS} ms per definition at frame ${frame} (${Math.round(elapsed)} ms, ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}).`;
}
