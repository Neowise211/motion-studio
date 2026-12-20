import { SCENE_LIMITS as limits, type Result, type SceneInput, type SceneNode } from '@motion-studio/core';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule, Scope } from 'quickjs-emscripten-core';
import variant from '#variant';
import { basicPrelude, fullPrelude, motionPrelude } from './prelude.generated';
import { inspectTree, reject } from './validate';

// `preparation` lets propose-time checks raise the per-sample deadline above `sampleDeadlineMs` (still capped by the
// frame budget). Playback never sets it.
export type RenderBudget = { deadlineMs?: number; preparation?: boolean };
export interface SceneRunner {
  /** Wait for replacement WASM instances after consecutive aborts. */
  ready(): Promise<void>;
  render(
    compiled: string,
    input: SceneInput,
    budget?: RenderBudget,
  ): Result<SceneNode, { message: string; recovering?: boolean }>;
  beginFrame(): void;
}

// render() is synchronous. Keep one clean standby so even the very next
// sibling can render after an Emscripten abort. All runners see the swap.
let active: QuickJSWASMModule | undefined;
let spare: QuickJSWASMModule | undefined;
let loading: Promise<void> | undefined;
function replenish() {
  if (spare) return;
  loading ??= (async () => {
    try {
      while (!spare) {
        const instance = await newQuickJSWASMModuleFromVariant(variant);
        if (active) spare = instance;
        else active = instance;
      }
    } finally {
      loading = undefined;
    }
  })();
  return loading;
}
function recover() {
  void replenish()?.catch(() => {
    // Retry initialization on the next render.
  });
}

const encoder = new TextEncoder();
// Capture serialization before module evaluation. A guest exception may itself
// be a proxy or contain throwing accessors. Never inspect or dump it.
const invoke = `((parse, stringify, checkDepth) => {
 delete globalThis.checkOutputDepth;
 return input => {
  try {
   const scene = exports.default(parse(input));
   checkDepth(scene);
   const output = stringify(scene);
   return typeof output === "string" && output.length <= ${limits.maxOutputBytesPerClip} ? output : "";
  } catch (error) {
   let message = "Scene failed in the sandbox.";
   let stack = "";
   try { if (error && typeof error.message === "string") message = error.message.slice(0, 180); } catch {}
   try { if (error && typeof error.stack === "string") stack = error.stack.split("\\n").find((line) => line.includes("scene.js"))?.slice(0, 100) ?? ""; } catch {}
   return stringify({__guestError: [message, stack]});
  }
 };
})(JSON.parse, JSON.stringify, globalThis.checkOutputDepth)`;
class GuestException extends Error {}
class MissingHelper extends Error {}
class NestingError extends Error {
  constructor(readonly limit: number) {
    super();
  }
}
type Budget = { end: number; guestMs: number; deadline: number };

// Only a hint. Computed helper access triggers one fresh run with all
// helpers, charging both attempts to the same guest and frame budgets.
function selectPrelude(compiled: string) {
  if (compiled.includes('interpolateColors')) return fullPrelude;
  return /interpolate|spring|Easing/.test(compiled) ? motionPrelude : basicPrelude;
}
function evaluate(
  module: QuickJSWASMModule,
  compiled: string,
  input: string,
  budget: Budget,
  prelude: string,
): string {
  return Scope.withScope((scope) => {
    const runtime = scope.manage(module.newRuntime());
    runtime.setMemoryLimit(limits.memoryBytes);
    // Limit is below both the 5 MiB WASM shadow stack and the host call stack that WASM recursion consumes (see PR).
    runtime.setMaxStackSize(limits.stackBytes);
    runtime.setInterruptHandler(() => performance.now() >= budget.deadline);
    const ctx = scope.manage(runtime.newContext());
    function checked(result: ReturnType<typeof ctx.evalCode>) {
      if (result.error) {
        scope.manage(result.error);
        throw new GuestException();
      }
      return scope.manage(result.value);
    }
    const probe = checked(ctx.evalCode(prelude, 'helpers.js', { type: 'global' }));
    const fn = checked(ctx.evalCode(invoke, 'invoke.js', { type: 'global' }));
    // Arm the guest deadline only after trusted setup.
    const start = performance.now();
    budget.deadline = Math.min(budget.end, start + budget.guestMs);
    let result: string | undefined;
    try {
      checked(ctx.evalCode(compiled, 'scene.js', { type: 'global' }));
      const output = checked(ctx.callFunction(fn, ctx.undefined, scope.manage(ctx.newString(input))));
      result = ctx.getString(output);
    } catch (error) {
      if (!(error instanceof GuestException)) throw error;
    }
    // Only this private closure can report the guard failure. Never format
    // an exception or read any properties supplied by the scene.
    const status = checked(ctx.callFunction(probe, ctx.undefined));
    if (ctx.typeof(status) === 'number') throw new NestingError(ctx.getNumber(status));
    if (prelude !== fullPrelude && ctx.eq(status, ctx.true)) {
      const now = performance.now();
      if (now < budget.deadline) {
        budget.guestMs -= now - start;
        throw new MissingHelper();
      }
    }
    if (result === undefined) throw new GuestException();
    return result;
  });
}

// FNV-1a over UTF-16 code units. Verify both strings on hits so a
// collision can only cause a cache miss, never return a different tree.
function hash(text: string) {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return value;
}

type Sample = { compiled: string; json: string; value: SceneNode; bytes: number; nodes: number };
export async function createSceneRunner(): Promise<SceneRunner> {
  return makeRunner();
}

// The renderer owns a bounded cache. Direct sandbox callers always evaluate
// afresh. Cache hits still consume frame node and byte budgets.
export async function createCachedSceneRunner(): Promise<SceneRunner> {
  return makeRunner(new Map());
}
async function makeRunner(cache?: Map<string, Sample>): Promise<SceneRunner> {
  await replenish();
  let nodes = 0,
    bytes = 0,
    spent = 0;
  const exhausted = () => reject('Generated clips exceeded the frame budget.');
  return {
    async ready() {
      await replenish();
    },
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
      const guestMs = Math.min(
        deadline,
        budget?.preparation ? limits.frameBudgetMs : limits.sampleDeadlineMs,
      );
      const end = start + remaining;
      const clock = { end, guestMs, deadline: end };
      try {
        const json = JSON.stringify(input);
        const key = cache ? `${hash(compiled)}:${hash(json)}` : '';
        let sample = cache?.get(key);
        if (!sample || sample.compiled !== compiled || sample.json !== json) {
          if (!active) {
            recover();
            return { ok: false, error: { message: 'Scene sandbox is recovering.', recovering: true } };
          }
          let raw: string;
          try {
            raw = evaluate(active, compiled, json, clock, selectPrelude(compiled));
          } catch (error) {
            if (!(error instanceof MissingHelper) || 'disposeError' in error) throw error;
            clock.deadline = end;
            raw = evaluate(active, compiled, json, clock, fullPrelude);
          }
          if (performance.now() >= clock.deadline) return reject('Scene timed out.');
          const size = encoder.encode(raw).length;
          if (!raw || size > limits.maxOutputBytesPerClip)
            return reject('Invalid or oversized scene output.');
          const decoded = JSON.parse(raw) as { __guestError?: unknown };
          if (Array.isArray(decoded?.__guestError)) {
            const [message, stack] = decoded.__guestError;
            const detail = [
              typeof message === 'string' ? message : 'Scene failed in the sandbox.',
              typeof stack === 'string' ? stack : '',
            ]
              .filter(Boolean)
              .join(' ');
            return reject(detail.slice(0, 300));
          }
          const tree = inspectTree(decoded);
          if (!tree.ok) return tree;
          sample = { compiled, json, value: tree.value, bytes: size, nodes: tree.nodes };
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
        return { ok: true, value: sample.value };
      } catch (error) {
        // Scope appends teardown errors to the original exception. Never
        // inspect guest handles, only the host error emitted by Emscripten.
        if (
          error instanceof WebAssembly.RuntimeError ||
          (error instanceof Error && error.message.includes('Aborted('))
        ) {
          active = spare;
          spare = undefined;
          recover();
          return reject('Scene sandbox aborted.');
        }
        if (error instanceof NestingError)
          return reject(`Scene element nesting exceeds ${error.limit} levels.`);
        return reject(
          performance.now() >= clock.deadline ? 'Scene timed out.' : 'Scene failed in the sandbox.',
        );
      } finally {
        spent += performance.now() - start;
      }
    },
  };
}
