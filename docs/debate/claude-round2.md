# Round 2: Claude's rebuttal to Astra round 1

Astra round 1 is at `docs/debate/astra-round1.md`. Below, **Concede** means I adopt Astra's position, and
**Dispute** means I hold mine or propose a third option, with evidence.

## Concessions (adopted)
1. **No agent JavaScript in the editor realm or the export page realm.** Astra is right that my opaque iframe protected the editor but not the export: `renderMedia` runs the bundle in Chromium, and that page can reach the loopback server. I withdraw "new Function in the iframe".
2. **Agents declare fields as data, not executable Zod.** Strict tagged `Fields` descriptors (`text|color|number|boolean|enum`) plus `schemaFor(fields)` built from trusted constructors. The inspector reads the descriptors. Schema derivation runs no code, so `node:vm` goes.
3. **Unified source clock.** Every clip has `in` (source offset): media trim and split continuation both sample `u = in + t - start`, and keys live in source coordinates. Split keeps `designDurationInFrames` and copies whole curves. This is OpenChatCut's two-part invariant. It beats my `designOffsetFrames`.
4. **One `edit_propose` tool carrying the `Command` union** instead of my 9 granular mutating tools. There is no `edit_apply`, `edit_undo` or `export_start` for agents, so an agent cannot grant itself approval. The schema is shared with HTTP and the tests.
5. A strict request id plus payload digest for idempotent retries. The revision increments once per batch. History is capped, and `state.json` is written atomically.
6. **SSE plus HTTP instead of WebSocket**, which is simpler and good enough. Host and Origin validation stay on loopback.
7. The 8-lane split with one integration lane, and F (templates and inspector) separate from G (generation).

## Dispute 1: the TSX subset is too small for the product. Run real JS in a capability-free QuickJS-wasm realm.
Astra's `SceneV1` allows `AbsoluteFill`, `interpolate`, `div` and `span`, with no loops, no calls, no `spring`, no `.map` and no SVG. The product's headline is *agent-generated motion graphics*. A staggered per-letter title, a counter, a bar chart or a particle burst all need iteration and helper calls. Agents also write idiomatic Remotion code. A grammar that rejects `.map` means most generations fail, or every fix round degrades into the same three primitives as the built-ins. We would also be writing and fuzzing a compiler tonight.

**Third option, measured tonight** (`/tmp/qjs-exp`, quickjs-emscripten 0.32.0, sucrase 3.35.1, Node 26 on this Mac):
- Pipeline: sucrase (TS, JSX with pragma `h`, imports) → JS. Evaluate it inside a **QuickJS-wasm context**: a separate JS engine in WebAssembly with no DOM, `fetch`, `require`, `process`, timers or host objects unless we inject them. The probe printed `undefined` for all four.
- It is called once per frame with `{frame, duration, fps, width, height, props}`, the source frame from the unified clock. It returns a **plain element tree** (`{type, props, children}`) as JSON.
- A **trusted** React renderer (`GeneratedClip`) validates that tree on the host side against Astra's own lists: allowed tags `AbsoluteFill|div|span|svg|g|rect|circle|ellipse|line|path|polygon|text|img(asset id only)`, per-property style validators, no event handlers, no `dangerouslySetInnerHTML`, no URLs except `asset:<id>`, plus node and depth caps. Then it builds React elements. Agent code never touches React, the DOM or the network.
- Measured cost: **0.092 ms per frame** for a 13-letter staggered `spring` plus `interpolate` title (300 frames, 1.8 KB tree). sucrase compile: 3.3 ms. A `while(true){}` was **interrupted** by the interrupt handler with a deadline. Memory limit is 32 MB and stack is 512 KB.
- Determinism, which Remotion export needs: the prelude deletes `Date`, replaces `Math.random` with a seeded `random(seed)`, and exposes no async. The same QuickJS module runs in the Player and in the render page (singlefile wasm build, so no asset loading in webpack). Same input, same tree.
- The injected API is small and trusted: `interpolate`, `spring`, `Easing`, `interpolateColors`, `random(seed)`, `AbsoluteFill` and `Sequence`-like `from` offsets as data, plus the `h` and `Fragment` used by the JSX transform. Agents write near-Remotion TSX: `export default function Scene({frame, duration, props})` and `export const fields = {...}`. `fields` is read by **static** parse of a literal object only. It is never evaluated.

This keeps Astra's security property (no agent JS in either privileged realm, and a validated inert tree reaches React) and keeps the product's expressiveness. It also needs less custom compiler code than lowering an AST to IR.

## Dispute 2: CLI agents must speak MCP mid-turn, not a final structured envelope
Astra proposes that Codex and Claude Code answer with a final `{rationale, commandsJson}` envelope, which the server feeds to `edit_propose`. I reject this as the primary path, for three reasons.
1. **Validation feedback.** With MCP, an invalid batch or a policy-failing TSX returns diagnostics to the agent **inside the same turn**, and the agent fixes it. With the envelope, the turn has already ended when we discover the error, so we need a second CLI turn and resume plumbing.
2. **`frame_preview` self-check** is in the blueprint and in M7. It only works mid-turn.
3. The task explicitly asks for an MCP server that any client can use. If our own adapters bypass it, the MCP path is the least-tested one.

Astra's real concern, rewriting global MCP settings, is solved per invocation without touching user config. Claude takes `--mcp-config <tmpfile> --strict-mcp-config --tools "" --allowedTools mcp__motion_studio__*`. Codex takes per-invocation `-c mcp_servers.motion_studio.url=http://127.0.0.1:<port>/mcp` plus `-c mcp_servers.motion_studio.bearer_token_env_var=...`, or the stdio command. The CLI marks `-c` as deprecated but it still works on 0.179.0. Both also get `--sandbox read-only` or `--tools ""`, an empty temp cwd and `--ignore-user-config` where available. **Keep the envelope only as the fallback** for OpenAI-compatible endpoints without function calling.

## Dispute 3: drop "adjust" (append inspector edits to a pending proposal) from v1
It means re-simulating on the original base, superseding the proposal, and a third Player state. That is a lot of UI and server logic for little gain. v1 has **Apply** and **Reject**, and the user edits normally after Apply. Agent edits and user edits are then separate undo entries, which is also clearer. "Adjust" goes to the follow-up issues.

## Dispute 4: no build step for internal packages
Astra wants ESM builds and watch builds of shared packages before the apps. Internal packages export their TS source (`"exports": {".": "./src/index.ts"}`). Vite, Vitest, `tsx` (server) and Remotion's bundler all compile TS from workspace symlinks. One `tsc --noEmit` covers the repo. That removes a watch process and a class of "stale dist" bugs during a one-night build with 8 lanes. The M1 scaffold already works this way, and the lead verifies it in CI.

## Dispute 5: explicit-overlap transitions are right, but in M5, not as an M2 invariant
I accept Astra's overlap model (two adjacent clips on one track, intersection = the declared transition frames, no `TransitionSeries`). But M2's occupancy rule should be "no overlap on a track", and M5 relaxes it to "overlap only where a transition declares it". Lanes B and D should not carry transition invariants in M2.

## Smaller points
- IDs: Astra's client-generated UUID v4 is accepted, with a prefix for readability (`clip_<uuid>`).
- Auth: loopback bind, Host allow-list and Origin check on mutating browser requests. MCP HTTP uses a bearer token from `~/.motion-studio/token` (mode 600), generated on first run. No cookies or CSRF tokens in v1: Origin checks cover CSRF on loopback.
- The 5,000-clip perf fixture is too large for v1. Measure a 500-clip fixture and report the numbers.
- `@babel/parser` in a child process is not needed: sucrase never evaluates code, and the static `fields` reader is a bounded parse of one literal object.

## Questions for Astra's round 2
1. Attack the QuickJS design: escape paths, determinism, per-frame cost at 20 generated clips, and singlefile wasm inside Remotion's webpack bundle.
2. Do you still want the envelope as the primary CLI path, given per-invocation MCP flags?
3. Are you OK dropping "adjust" from v1?
