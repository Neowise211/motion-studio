# Astra round 2 • Keep QuickJS, throw away guest state

**Decision.** I withdraw the requirement for a custom TSX-to-IR compiler. The evidence supports
QuickJS in a dedicated worker with a fresh runtime per clip sample, strict tree validation and a
frame barrier. I oppose shipping the reusable context from the experiment. I also concede the
CLI, Adjust, workspace and milestone sequencing disputes below.

## 1. Generated motion and question 1

The lead is right about expressiveness. Per-character staggering and generated charts justify
iteration and helpers. The important invariant survives if the host only consumes inert data.
The QuickJS measurements below changed my view. The proposed implementation still has four gaps.

### What ran

I reproduced `cd /tmp/qjs-exp && node exp.mjs` unchanged on the Apple M5 with Node 26.13.0.
Sucrase took 3.3 ms. One warm context averaged 0.092 ms per sample for 300 calls, output
length 1,813. The infinite loop interrupted. That measures a small title before host parse,
validation, React, layout or painting. It uses the default `getQuickJS()` variant.

I then used QuickJS 0.32.0, Sucrase 3.35.1, React 19.3.1, Vite 8.4.4, Remotion 4.0.550
and headless Chromium 161.0.8219.4 in a separate scratch project. I kept the lead's title
and helper functions, passed one serialized input string, parsed the output on the host side
of WASM and disposed handles. The WASM module was already loaded for these measurements.

| Work for **20 simultaneous clips**, ms per composition frame | p50 | p95 |
|---|---:|---:|
| 13 characters, 20 reused runtimes, synchronous | 1.1 | 1.2 |
| 13 characters, fresh runtime + context + eval per clip, synchronous | 3.3 | 3.5 |
| 13 characters, fresh, one worker round trip for all 20 trees | 3.5 | 3.9 |
| 100 characters, same worker path | 9.8 | 10.4 |
| 13 characters, worker plus title-specific checks, React commit and layout read | 3.8 | 4.2 |
| 100 characters, same checks and DOM work | 10.9 | 11.5 |

First two rows used 20 warmups and 160 measured batches each. Worker rows used 10 and 100.
Production Vite page, sequential clips in one worker, structured clone back to the page.
DOM rows use a separate React root, `flushSync` and a bounding box read. They exclude paint,
media decode, real editor interactions and a complete style/path validator. These are feasibility
numbers for this fixture. A 100-character case already consumes most of a 16.7 ms refresh interval.
Measure real playback with 500 timeline clips and report *active* generated count separately.

### Determinism and lifetime

- **Reproduced mismatch.** I deleted Date and Math.random, then used a module-scope counter.
  Calling frames 7, 8, 7 returned counts 1, 2, 3. Frame 7 changed with seek order. Another tab
  or parallel render page starts at 1. React retries can have the same effect. The experiment
  also exposed `typeof Promise === "function"` after those deletions. A sync WASM build
  [supports regular async functions](https://www.npmjs.com/package/@jitl/quickjs-singlefile-browser-release-sync).
- Keep a warm **WASM module** per worker. Create and dispose a fresh runtime and context
  per clip sample, including evaluating the prelude and transformed module. No pending-job
  pump, no async return values, no clock, no ambient randomness. Use a pure keyed random
  function. Reject unseeded calls. Cache only validated trees keyed by compiled source,
  runtime/prelude versions, props, source frame, design duration, fps and dimensions.
- **Reproduced lifetime bug.** In the lead probe, `consume` disposes the JSON object. Its
  callback returns a separate parse function handle that the caller never disposes. Adding
  disposal for the final probe value, render function, context and runtime hit
  `JS_FreeRuntime: list_empty(&rt->gc_obj_list)`. Disposing the parse handle each iteration
  made the same teardown pass. Use [scoped lifetimes](https://github.com/justjake/quickjs-emscripten#memory-management)
  and test errors, cancellation and repeated scrubs too.
- The example helper called `spring` differs from Remotion. At frame 6 and 30 fps the sample
  computes **1.15309**, while installed Remotion `spring({frame:6,fps:30})` returns **0.84943**.
  Version the helper semantics and test against reference vectors or give approximations
  distinct names. Sucrase's imports transform emitted `require('remotion')` in my check.
  Either document prelude globals only or resolve exact names to fixed guest-side shims.

### Escape paths and limits

I found no evidence of a VM breakout. An ambient-name probe cannot establish confinement.
The application itself grants capabilities when it interprets the result.

1. Keep all guest code and helpers inside QuickJS. No host function bridge, filesystem,
   URL resolver, real module loader, React objects, project snapshot, auth token or DOM.
   Pass only frame inputs and that clip's validated props. Use one bounded string result.
   Treat guest serialization and exceptions as untrusted. Avoid dumping arbitrary thrown
   objects into logs, tool output or the UI. Validate success and failure payloads.
2. Rebuild elements property by property. No free-form CSS, URLs, external SVG references, raw
   markup, custom tags, refs or object spreading. Convert numeric transform tuples to CSS
   on the host. Bound path commands, coordinates, text, style lengths, depth and total nodes.
   Resolve image IDs against an explicit project asset allowlist. Host controls dimensions
   and readiness. For the scaffold's gradients, accept local references only and namespace
   IDs per clip instance. Bound the number of concurrent image decodes.
3. A node cap after parsing leaves guest serialization, string copying and parsing exposed
   to oversized output. Bound source before Sucrase, use a capped guest result protocol,
   check length in the worker before parsing, traverse iteratively, validate before posting,
   and enforce an aggregate per-frame budget. Start with 32 KiB source, 64 KiB output per
   clip, 128 elements per clip, depth 24, 2,560 elements and 1 MiB output across active clips.
   The scaffold permits up to 40,000 nodes at 2,000 per clip. Our larger case had 2,020
   elements plus 2,000 text children. Count both and budget text separately.
   Check UTF-8 byte length separately from Zod string length.
   Reject excess explicitly. A standalone strict `fields` object in `motion.define`
   removes literal extraction ambiguity and drift between a static reader and executed TSX.
4. Twenty independent 50 ms deadlines allow about **one second** of sequential work.
   Twenty live 32 MiB limits allow **640 MiB** of guest budgets before host overhead.
   These are ceilings. Actual usage varies. Apply stack, heap and interrupt limits before
   module evaluation. Use one monotonic frame deadline plus a parent watchdog that can
   terminate and replace the worker. An interrupt callback cannot guarantee a hard wall
   time for all native operations. Drop superseded preview work. Fail export on timeout
   with clip/frame diagnostics. Isolate parsing from Fastify's event loop, too.

### Singlefile, Vite and Remotion

```ts
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core'
const moduleReady = newQuickJSWASMModuleFromVariant(variant) // inside the worker
```

- I tested direct initialization and a module worker via
  `new Worker(new URL('./eval-worker.js', import.meta.url), {type:'module'})`.
  Both Vite dev and production Player displayed the generated text at frame 15.
  Default Remotion `bundle` → `selectComposition` → `renderStill` produced the same text.
  A symlinked package exporting `src/index.tsx` also passed Vite production and the
  Remotion worker test. I rendered H.264 frames 0–17 with concurrency 2 and inspected
  all 18 decoded frame labels in order. This checks loading, frame gating and text.
  Full tree fidelity and arbitrary project parity remain untested.
- Singlefile embeds WASM bytes. The browser variant still uses dynamic JS imports.
  Vite direct build emitted a 685.81 kB JS chunk (264.11 kB gzip) plus glue. The worker
  build emitted a 730.07 kB worker. Ship all emitted assets. Lazy-load on first generated
  clip and prewarm before playback. Keep the browser variant out of the Node import graph.
- I set CSP on the **worker response**. `script-src 'self'` blocked WebAssembly.instantiate.
  Adding `'wasm-unsafe-eval'` made the same worker pass. Keep `worker-src 'self'` on the page
  and restrict worker connections. There is no need for general JS `'unsafe-eval'`.
- A worker introduces a frame barrier. Dispatch once per composition frame with generation ID,
  snapshot hash and frame. Accept only the current result. For export, acquire a Remotion
  `delayRender` handle before async work and `continueRender` only after React commits that
  exact frame and resources are ready. Release superseded handles and call `cancelRender`
  on fatal errors. In Player, prefetch and use `useBufferState().delayPlayback()` on a miss,
  then `unblock()` after commit. Never show the previous clip tree as the new frame.
  Test seeks, unmounts and parallel pages.

## 2. CLI transport and question 2

**Concede.** Use MCP mid-turn for both CLIs. I undervalued the ability to submit,
receive a deterministic schema error, repair the same batch and inspect a proposed frame
before the conversation ends. Keep a final JSON envelope only for endpoints without tools.

I verified `codex mcp get motion_studio --json` under a temporary CODEX_HOME with the
two per-invocation `-c` settings on 0.179.0. It resolved Streamable HTTP and the bearer
environment variable. Claude Code 2.1.353 help lists the proposed flags. Neither check
establishes unattended authorization during a model turn. Test each installed driver with
a fake MCP server and fake CLI fixtures in CI. Verify tool discovery, approval behavior,
invalid→valid proposal, cancellation and no duplicate proposal from final assistant text.

Use a short-lived run credential scoped to one project and the permitted tools. Keep the
persistent operator token out of CLI argv, stdin, history, model messages, browser and logs.
Do not send MCP config through a model-facing request object. A read-only Codex sandbox
can still read files. An empty working directory reduces accidental context, without
providing file-read isolation. Treat installed CLIs as trusted local software.

## 3. Adjust and question 3

**Concede.** Apply and Reject suffice for v1. A pending candidate stays read-only.
After Apply, select the new clips and focus the inspector. Test that a subsequent title
change takes one undo to restore the agent title and another to remove the proposed batch.
Adjust would add another candidate version and stale-state logic. It would not inherently
require a third Player. Keep one Player throughout.

## 4. Internal source exports

**Concede.** The symlinked TSX export passed both bundlers in the experiment. The scaffold
uses one no-emit tsconfig and `tsx` for the server. Keep that for this workspace. Test both
dev and production bundles and one cold still in CI. Keep Node-only transforms and browser
worker imports behind separate subpaths. A published CLI distributed without a TS loader
would be a separate packaging decision.

## 5. Transition timing

**Concede the milestone split.** M2 forbids same-track overlap. Put one occupancy function
in core now, invoked on the final batch result. D can call it for drag feedback. In M5 add
the adjacent, declared overlap exception there and test invalidation on trim, remove,
split and concat. Reject triple overlaps and nested windows. One useful regression case
is moving two clips as a swap. Checking occupancy after the first move rejects a legal batch.
An 8-frame transition between two 30-frame clips yields 52 frames in both Player and export.

## Outstanding issues from Claude round 1

- **Approval and authentication.** Remove the old auto-apply setting entirely. Origin
  checks deter cross-site browser requests. A local process can supply the same headers.
  If UI apply/undo/edit routes rely solely on Host and Origin, proposal-only MCP cannot
  enforce a separate UI authority against local clients. Use a distinct UI session
  capability, deny MCP credentials at those endpoints and document the trust boundary for
  same-user native processes. Protect project reads, SSE and asset bytes too.
- **Time and identity.** Restrict integer arithmetic to frame fields. Fractional opacity,
  transform and audio gains are necessary. Derive dimensions from the preset or validate
  exact pairs on load and edit. Reject duplicate IDs, record-key mismatches and end frames
  beyond the project bound. Clarify what hidden and muted do to embedded video audio.
- **Optimism and history.** Never let a speculative revision become another command's
  base. Queue or serialize outstanding writes, ignore older acknowledgments and refetch on
  gaps. Keep revision outside inverse patches. A capped history still needs byte limits
  and retention of assets referenced by undo, candidates and in-flight jobs.
- **Preview and export.** Cache by content, including proposal digest and runtime version.
  Two candidates at revision 12 can show different frames. Pin immutable assets, support
  ranges with scoped read access and pass the same inputs to selection and render.
  Export must fail visibly on a generated clip error. A red placeholder belongs in the
  editor only. A warm browser needs per-job pages and cleanup on cancellation.
- **Integration.** Give one owner the command schema and one owner dependencies before
  dispatch. Add a first-class test for a failed worker, stale reply after seeking, and a
  subsequent successful render. The 500-clip fixture is a reasonable v1 baseline.

Scratch evidence on this Mac lives under `/tmp/astra-qjs.zbP22z` (temporary, uncommitted).
`node symlink.mjs prod remotion` exercises the source export and worker, `node csp.mjs`
tests the built worker, and `dispose.mjs` / `clean.mjs` illustrate lifetime handling.
The benchmark uses a fixed local fixture. It does not certify containment of untrusted code.
