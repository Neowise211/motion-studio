// Generated motion components: compile agent TSX, evaluate it per frame in a capability-free QuickJS-wasm
// context, and validate the returned element tree. Owner: lane G (generation). Design: docs/decisions.md ADR-005.
//
// Security model: agent code never runs in the editor realm, the server realm or the export page realm. It runs
// only inside QuickJS, in a FRESH runtime and context per clip sample (no state survives between frames), with no
// host function bridge, no async, no Date, no ambient Math.random, memory and stack limits applied before
// evaluation, a per-sample deadline and an aggregate per-frame budget. Its output is a capped JSON string,
// validated by `validateSceneTree` before any React element is built.
//
// Guest API: Remotion's own helpers bundled into the prelude (interpolate and random from `remotion/no-react`;
// spring, Easing, interpolateColors from `remotion` with React stubbed), plus
// `random(seed)`, `h`/`Fragment` for JSX, and `AbsoluteFill` as a tag. `import ... from 'remotion'` resolves to
// that helper object; any other import fails compilation.
import type { EditError, Result, SceneInput, SceneNode } from '@motion-studio/core';

export type Diagnostic = { message: string; line?: number; column?: number };

/**
 * Compile and check generated TSX on the server. Fails with COMPILE_ERROR and diagnostics when the source does not
 * parse, imports anything other than `remotion`, has no default export function, or exceeds SCENE_LIMITS.
 * Returns sandbox-ready JS (stored as MotionDefinition.compiled). Never evaluates the code.
 */
export function compileDefinition(_source: string): Result<{ compiled: string }, EditError> {
  throw new Error('compileDefinition: not implemented (lane G, M4)');
}

export type RenderBudget = {
  /** Deadline for this sample in ms (default SCENE_LIMITS.sampleDeadlineMs). */
  deadlineMs?: number;
};

/**
 * Evaluates compiled scenes. Create one per page with `createSceneRunner()` (async: loads the wasm module once);
 * after that `render` is synchronous, so it can run inside a React render in the Player and in Remotion export.
 */
export interface SceneRunner {
  /** Evaluate `compiled` for one frame in a fresh QuickJS runtime and return the validated tree. */
  render(compiled: string, input: SceneInput, budget?: RenderBudget): Result<SceneNode, { message: string }>;
  /** Start a new composition frame: resets the aggregate per-frame budget. */
  beginFrame(): void;
}

export async function createSceneRunner(): Promise<SceneRunner> {
  throw new Error('createSceneRunner: not implemented (lane G, M4)');
}

/** Validate an untrusted tree: allowed tags, attributes and style properties only; limits from SCENE_LIMITS. */
export function validateSceneTree(_tree: unknown): Result<SceneNode, { message: string }> {
  throw new Error('validateSceneTree: not implemented (lane G, M4)');
}

export type { SceneInput, SceneNode };
