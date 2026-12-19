import { SCENE_LIMITS as limits, type Result, type SceneInput, type SceneNode } from '@motion-studio/core';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule, Scope } from 'quickjs-emscripten-core';
import variant from '#variant';
import { prelude } from './prelude.generated';
import { inspectTree, reject } from './validate';

export type RenderBudget = { deadlineMs?: number };
export interface SceneRunner {
  render(compiled: string, input: SceneInput, budget?: RenderBudget): Result<SceneNode, { message: string }>;
  beginFrame(): void;
}

let modulePromise: Promise<QuickJSWASMModule> | undefined;
const encoder = new TextEncoder();
// Capture serialization before module evaluation. A guest exception may itself
// be a proxy or contain throwing accessors. Never inspect or dump it.
const invoke = `((parse, stringify) => input => {
 const output = stringify(exports.default(parse(input)));
 return typeof output === "string" && output.length <= ${limits.maxOutputBytesPerClip} ? output : "";
})(JSON.parse, JSON.stringify)`;
function evaluate(module: QuickJSWASMModule, compiled: string, input: string, end: number) {
  return Scope.withScope((scope) => {
    const runtime = scope.manage(module.newRuntime());
    runtime.setMemoryLimit(limits.memoryBytes);
    runtime.setMaxStackSize(limits.stackBytes);
    runtime.setInterruptHandler(() => performance.now() >= end);
    const ctx = scope.manage(runtime.newContext());
    function checked(result: ReturnType<typeof ctx.evalCode>) {
      if (result.error) {
        scope.manage(result.error);
        throw new Error('Guest exception');
      }
      return scope.manage(result.value);
    }
    checked(ctx.evalCode(prelude, 'helpers.js', { type: 'global' }));
    const fn = checked(ctx.evalCode(invoke, 'invoke.js', { type: 'global' }));
    checked(ctx.evalCode(compiled, 'scene.js', { type: 'global' }));
    const output = checked(ctx.callFunction(fn, ctx.undefined, scope.manage(ctx.newString(input))));
    return ctx.getString(output);
  });
}

type Sample = { value: SceneNode; bytes: number; nodes: number };
export async function createSceneRunner(): Promise<SceneRunner> {
  return makeRunner();
}

// The renderer owns a bounded cache. Direct sandbox callers always evaluate
// afresh. Cache hits still consume frame node and byte budgets.
export async function createCachedSceneRunner(): Promise<SceneRunner> {
  return makeRunner(new Map());
}
async function makeRunner(cache?: Map<string, Sample>): Promise<SceneRunner> {
  modulePromise ??= newQuickJSWASMModuleFromVariant(variant);
  const module = await modulePromise;
  let nodes = 0,
    bytes = 0,
    spent = 0;
  const exhausted = () => reject('Generated clips exceeded the frame budget.');
  return {
    beginFrame() {
      nodes = bytes = spent = 0;
    },
    render(compiled, input, budget) {
      if (
        nodes >= limits.maxNodesPerFrame ||
        bytes >= limits.maxOutputBytesPerFrame ||
        spent >= limits.frameBudgetMs
      )
        return exhausted();
      const start = performance.now();
      const remaining = limits.frameBudgetMs - spent;
      const deadline = budget?.deadlineMs ?? limits.sampleDeadlineMs;
      if (!Number.isFinite(deadline) || deadline <= 0) return reject('Invalid scene deadline.');
      const end = start + Math.min(remaining, deadline, limits.sampleDeadlineMs);
      try {
        const json = JSON.stringify(input);
        // Full content identity avoids hash collisions. Cache lifetime is scoped to this prelude/module.
        const key = cache ? JSON.stringify([compiled, json]) : '';
        let sample = cache?.get(key);
        if (!sample) {
          const raw = evaluate(module, compiled, json, end);
          const size = encoder.encode(raw).length;
          if (!raw || size > limits.maxOutputBytesPerClip)
            return reject('Invalid or oversized scene output.');
          const tree = inspectTree(JSON.parse(raw));
          if (!tree.ok) return tree;
          sample = { value: tree.value, bytes: size, nodes: tree.nodes };
          if (cache) {
            if (cache.size >= 96) cache.delete(cache.keys().next().value ?? '');
            cache.set(key, sample);
          }
        }
        nodes += sample.nodes;
        bytes += sample.bytes;
        if (
          nodes > limits.maxNodesPerFrame ||
          bytes > limits.maxOutputBytesPerFrame ||
          performance.now() - start >= remaining
        )
          return exhausted();
        if (performance.now() >= end) return reject('Scene timed out.');
        return { ok: true, value: sample.value };
      } catch {
        return reject(performance.now() >= end ? 'Scene timed out.' : 'Scene failed in the sandbox.');
      } finally {
        spent += performance.now() - start;
      }
    },
  };
}
