# Motion Studio • Astra round 1

**Ship one local writer, one reversible edit language and one renderer.** The hard decision is M4.
Accept a documented subset of TSX and compile it to bounded, inert data.
An agent can design a new animated scene with editable props. It cannot install a React plugin.
I would cut arbitrary JavaScript and custom HTTP agents before compromising preview, split or undo.

## 1. Workspace and dependency direction

Use Node 24 LTS, pnpm workspaces (`apps/*`, `packages/*`), one lockfile, strict TypeScript,
ESM, `workspace:*`, Vitest and one Playwright smoke suite. Pin pnpm in `packageManager`.
Use React/React DOM 19 once, Zod 4 and exact **4.0.550** for `remotion` and every
`@remotion/*` dependency (checked npm together). Use pnpm overrides plus peers in UI libraries.
Build shared packages to ESM with explicit exports before starting the apps. Run watch builds in dev.
Avoid a task orchestrator until recursive pnpm scripts hurt.

| Path | Responsibility |
|---|---|
| `packages/core` | Pure JSON types, Zod, commands, invariants, time math, field specs, built-in manifests, IR schema and wire contracts. No React, Node, compiler or persistence. |
| `packages/motion-compiler` | Node-only TSX parser and lowering to core's scene format. |
| `packages/composition` | React, Remotion, `@remotion/media`, five built-ins, safe scene interpreter, common TimelineComposition and render entry. Depends only on core internally. |
| `packages/agents` | Server-side providers, CLI drivers, MCP handlers and tool definitions. Depends on core and injected capabilities. |
| `apps/server` | Fastify 5, local files, revisions, job queue, provider config, MCP HTTP transport and composition bundling. |
| `apps/web` | Vite, Zustand, `@remotion/player`, timeline, inspector and chat. Imports core and composition. |

Bind to `127.0.0.1` by default. Serve web and API on one origin (Vite proxy in dev).
Validate Host and browser Origin, use an authenticated session with SameSite cookies and CSRF protection.
Use HTTP for edits and SSE for invalidations, chat and job events. WebSockets buy little here.
Local-first means the local process works without a cloud service. Browser-only persistence would
force MCP and background renders to depend on an open tab.

## 2. Document and transactions

```ts
type Id = string // UUID v4, generated before dispatch, unique within the document
type F = number  // nonnegative safe integer frame, bounds checked
type Project = {
  schemaVersion: 1
  id: Id
  name: string
  revision: number
  fps: 30
  preset: '9:16' | '16:9' // 1080x1920 or 1920x1080
  assets: Record<Id, Asset>
  components: Record<Id, {source: string, fields: Fields, ir: SceneV1}>
  tracks: {id: Id, kind: 'video'|'overlay'|'audio'|'caption', name: string,
           locked: boolean, muted: boolean}[] // back to front
  clips: Record<Id, Clip>
  transitions: Record<Id, {left: Id, right: Id, frames: F, kind: 'dissolve'|'wipe'}>
  markers: Record<Id, {at: F, label: string}>
}
type Asset = {name: string, sha256: string, mime: string, kind: 'video'|'audio'|'image',
              length: F|null, width?: number, height?: number}
type Channel = 'x'|'y'|'scale'|'rotate'|'opacity'|'volume'
type Key = {at: F, value: number, ease: 'linear'|'hold'|'easeInOut'}
type Base = {trackId: Id, start: F, length: F, in: F,
             values: Partial<Record<Channel, number>>, keys: Partial<Record<Channel, Key[]>>}
type Props = Record<string, string|number|boolean>
type Clip = Base & (
  | {kind: 'video'|'audio'|'image', assetId: Id}
  | {kind: 'motion', componentId: Id|Builtin, props: Props, designDurationInFrames: F}
  | {kind: 'caption', text: string}
)
```

Record keys are IDs. Keep media bytes at `~/.motion-studio/projects/<id>/media/<sha256>`.
Trusted import copies bytes, verifies type and probes duration, rounding down to complete project
frames. Reject empty media. Images have null length. No paths, arbitrary URLs or blob URLs in JSON.
Seed one track of each kind. Video accepts video/image, overlay accepts those and motion,
audio accepts audio, caption accepts caption. Reject type mismatch, missing references and locked edits.
Length is positive. All spans are half-open. Duration is `max(1, ...clipEnds)` in concept,
computed by reduction. Cap at one hour for v1. Convert seconds only at UI and media boundaries.

**One source clock.** For timeline frame `t`, sample at `u = clip.in + t - clip.start`.
Video/audio use `trimBefore={clip.in}`. Motion interpolates against the original design duration.
Keys also use source coordinates, sorted uniquely per channel. The inspector displays `at - in`.
Hold endpoint values outside the keyed range, use the left key's easing between keys.
A split at local 40 on a 100-frame animation makes windows (in 0, length 40) and (40, 60).
Split the latter at local 15 and the third starts at 55. Keep design duration 100 and copy
the entire curves to both pieces so interpolation across the cut survives, even after a move.
A left trim advances start and in equally. Reject out-of-range windows. Extending animation beyond
its design would require an explicit retime operation. Do not silently stretch it.

### Closed command vocabulary

Each line below is a strict object with a literal `op` and the listed fields. Reuse the same
`CommandSchema` across HTTP, MCP, tests and UI. No arbitrary JSON patch from a client.

```ts
type Command =
  | {op:'track.add', id:Id, kind:Project['tracks'][number]['kind'], name:string}
  | {op:'motion.define', id:Id, source:string, fields:Fields}
  | {op:'clip.add', id:Id, clip:Clip}
  | {op:'clip.remove', id:Id}
  | {op:'clip.move', id:Id, trackId:Id, start:F}
  | {op:'clip.trim', id:Id, start:F, length:F}
  | {op:'clip.split', id:Id, at:F, rightId:Id} // absolute frame, strictly interior
  | {op:'clips.concat', ids:Id[], trackId:Id, start:F}
  | {op:'clip.component', id:Id, componentId:Id|Builtin, props:Props} // motion only
  | {op:'clip.props', id:Id, patch:Props}
  | {op:'clip.value', id:Id, channel:Channel, value:number}
  | {op:'key.set', id:Id, channel:Channel, key:Key}
  | {op:'key.remove', id:Id, channel:Channel, at:F}
  | {op:'transition.set', id:Id, transition:Project['transitions'][Id]}
  | {op:'transition.remove', id:Id}
  | {op:'marker.set', id:Id, at:F, label:string}
  | {op:'marker.remove', id:Id}
type Batch = {projectId:Id, expectedRevision:number, requestId:Id, commands:Command[]}
```

Trusted import has an internal `asset.register` command after staging bytes. It uses the same
transaction machinery. Keep it out of the agent union. Concat packs distinct IDs in supplied
order at start, preserving source windows. Never move unselected clips. Check occupancy on the
final result so swaps work. No implicit ripple. Deleting a clip removes incident transitions.
Splitting redirects the outgoing edge to the new right ID. Reject cuts inside a transition.

**Explicit overlap** for adjacent same-track visual clips only. Intersection must equal the
single declared transition's frames, strictly shorter than each clip. Reject nested and triple overlap.
To add an 8-frame dissolve at a butt cut, the UI batches moving the right clip (and selected
suffix) left by 8 with setting the edge. Removing it restores adjacency in the same batch.
Concat removes edges between packed clips and defaults to hard cuts. Require explicit fixes
for other broken edges. Composite the later clip over the earlier with progress 0→1 for
dissolve or a moving inset for wipe. Crossfade embedded audio. Minimum duration two frames.
Avoid a second scheduler such as TransitionSeries that subtracts the overlap again.

### The only writer

- `prepare(batch): Promise<PreparedBatch>` validates strict bounded Zod inputs and compiles
  definitions into immutable artifacts. Only the server supplies derived IR.
- `simulate(base: Project, batch: PreparedBatch): Result<Project, EditError>` in core runs a
  pure reducer, checks references and source limits per command, then global invariants.
  Return the failing command index, field path and code. No partially applied state.
- `POST /projects/:id/edits` calls `commit(batch): Promise<Receipt>`. Serialize by project
  inside a single server instance holding a data-directory lock. Check request ID and payload
  digest before revision on retries. Recheck revision under the lock after async prep.
  A changed payload with a reused ID fails. Increment revision **once per accepted batch**.
- Store `{project, past, future, receipts}` in one `state.json`. Use Immer
  `produceWithPatches` on content excluding revision, keep validated forward/inverse arrays,
  label and origin per history entry. Cap history at 100 entries and a byte budget. Keep
  blobs while referenced by history. Temp file, fsync, same-directory atomic rename, then
  publish the snapshot and SSE revision. Keep the previous state on write failure.
- UI-only undo/redo also take expected revision and request ID, apply one inverse/forward
  entry, move the history cursor and increment revision. A new edit clears future.
  Browser Zustand holds the confirmed mirror, selection, zoom and transient drafts. On SSE
  gaps or reconnect fetch the current snapshot. Never replace newer state with an older ack.

## 3. M4 is a small language, with a real boundary

Reject server eval, dynamic imports, `new Function`, Node `vm` and executing transpiled text in
the editor. esbuild and Sucrase remove types without restricting behavior. An opaque-origin iframe
with CSP helps isolate DOM access, but introduces a second clock, resource exhaustion, navigation
and per-frame readiness issues. A worker alone still has ambient capabilities. Neither solves
the problem of importing hostile code into a privileged export bundle.

**Compile once on the server.** Parse using `@babel/parser` with TypeScript and JSX only in a
short-lived, time/memory-limited child with minimal env. Parse strings only, no tsconfig,
Babel plugins from disk, import resolution, npm or module evaluation. The child contains parser
failures. The security boundary is positive construction of a finite scene tree.

```tsx
import {AbsoluteFill, interpolate} from 'remotion'
export default function Scene({frame, duration, props}: MotionInput) {
  const x = interpolate(frame, [0, duration - 1], [-120, 0])
  return <AbsoluteFill style={{backgroundColor: props.bg}}>
    <div style={{left: x, fontSize: 90}}>{props.title}</div>
  </AbsoluteFill>
}
```

- Require the signature shown, with optional destructuring of fps, width and height. Only named
  imports `AbsoluteFill` and `interpolate` from `remotion` resolve to trusted opcodes.
  Accept prior immutable local bindings, scalar literals, direct declared props, numeric
  arithmetic, literal tuples, bounded clamped interpolation and static JSX (div, span, AbsoluteFill).
  No loops, general calls, computed members, spread, functions in props, event handlers, HTML,
  URLs, raw CSS, refs, other globals or executable schemas. All other AST nodes fail closed
  with a source location and repair hint. Position divs absolutely in the trusted runtime.
- Lower to versioned `SceneV1` instructions, typed operands referencing earlier slots by index.
  Evaluate each slot once in order to avoid exponential expansion. Validate again after IPC and
  document load. Reject non-increasing interpolation ranges. Limit per definition to
  32 KiB source, depth 24, 128 elements, 512 ops and 32
  props. Cap total active elements/ops across clips and text output per frame. Reject nonfinite
  math, excessive dimensions and invalid CSS values. Construct styles from per-property validators
  (numeric position/size, unit opacity, hex color). Text is a React text child. No prop spreading.
- `Fields = Record<SafeName, Field>` where SafeName matches `^[a-zA-Z][a-zA-Z0-9_]{0,31}$`
  excluding prototype keys. Use strict tagged objects for Field.
  `{type:'text',default:string,maxLength:1..512}`, `{type:'color',default:'#rrggbb'}`,
  `{type:'number',min:number,max:number,default:number}`, `{type:'boolean',default:boolean}`
  or `{type:'enum',values:string[1..16],default:string}`. Validate defaults and field usage.
  `schemaFor(fields): z.ZodObject` builds a strict schema from trusted constructors. Materialize
  defaults on create, merge patches then revalidate. The inspector reads these same descriptors.
  Use the same system for `Builtin = 'title'|'lowerThird'|'counter'|'quote'|'endCard'`.
- `resolveMotion(id)` selects a trusted built-in or a trusted React component bound to compiled
  scene data. Its parent reads Sequence-local `useCurrentFrame()`, supplies source frame and
  design duration, and renders the component with validated props. Keep source and IR with the
  project, rebuild and compare on import. Pass only validated render data to Player/Chromium.
  Updating source pairs `motion.define` and `clip.component` in one batch with a new component ID.
  Split pieces can share the definition while
  keeping independent props. Fail a bad render visibly with clip ID and frame.

This deliberately limits what generated TSX can express. Include the grammar, example and diagnostics
in agent context. If full npm-capable TSX is a product requirement, budget a separate constrained
renderer process with OS-level network/filesystem limits and frame synchronization. Do not enable
an unsafe fallback tonight.

## 4. Proposals are immutable candidates

```ts
type Proposal = {id:Id, runId:Id, provider:string, rationale:string, batch:Batch,
                 status:'pending'|'superseded'|'rejected'|'applied'|'stale'}
```

Agent tools submit a complete batch. Server prepares and simulates against the exact base, stores
the prepared candidate separately and sends a proposal ID, changed IDs and before/after duration.
No revision, history or project write on preview. UI switches the same Player and timeline between
base and candidate and preserves the playhead where possible. Show rationale as plain text.

Apply is an authenticated UI action with proposal ID, expected revision and request ID. Commit the
stored candidate through the same writer, recording proposal ID on the receipt to prevent double
apply. Adjust with inspector edits by appending to the batch and re-simulating on its original
base, superseding the old proposal only upon success. Reject discards the draft. An intervening
edit, including undo, invalidates pending proposals. Return HTTP 409 or tool error
`{code:'STALE_REVISION', expected, actual}`. Offer re-read and regenerate, never automatic rebase.
One accepted three-scene proposal produces one undo entry. In-memory proposals may expire on
restart in v1. Show that limitation. Committed edits and history survive restart.

## 5. One adapter interface and a small tool surface

```ts
type Provider = 'codex'|'claude'|'openai-compatible'
type Turn = {runId:Id, projectId:Id, revision:number, prompt:string, context:PublicSnapshot}
type AgentEvent =
  | {kind:'text', delta:string}
  | {kind:'tool', name:ToolName}
  | {kind:'proposal', id:Id}
  | {kind:'error', code:string, message:string}
  | {kind:'done'}
interface AgentAdapter {
  readonly id: Provider
  probe(): Promise<{available:boolean, reason?:string}>
  run(turn:Turn, tools:ToolPort, signal:AbortSignal): AsyncIterable<AgentEvent>
}
interface ToolPort {
  call<N extends ToolName>(name:N, input:Inputs[N], signal:AbortSignal): Promise<Outputs[N]>
}
```

`packages/agents/src/tools.ts` exports strict Zod input objects used by
`@modelcontextprotocol/sdk` 1.x `McpServer.registerTool` and in-process tools. Expose Streamable
HTTP `/mcp` on loopback with separate project-scoped bearer tokens, Host and Origin validation.
Derive actor/run from the session. Do not accept a caller-provided role. `PublicSnapshot` is
Project minus IR and generated source, plus derived duration and built-in catalog.

| Exact tool | Entire input object | Result |
|---|---|---|
| `timeline_read` | `{projectId:Id}` | PublicSnapshot including revision and asset IDs |
| `motion_read` | `{projectId:Id, expectedRevision:Rev, componentId:Id}` | Source and fields for a generated definition |
| `edit_propose` | `{projectId:Id, expectedRevision:Rev, requestId:Id, commands:Command[1..100], rationale:string[1..2000]}` | Proposal ID and validated diff or structured error |
| `proposal_read` | `{projectId:Id, proposalId:Id}` | Status, base revision, rationale and diff |
| `frame_preview` | `{projectId:Id, expectedRevision:Rev, proposalId?:Id, frame:F, scale?:0.25\|0.5\|1}` | PNG image content and frame/revision metadata, default scale 0.5 |

Rev is a nonnegative safe integer. Reject extra properties, invalid IDs, mismatched scopes,
requests above 512 KiB and out-of-range frames. Check proposal ownership and base as applicable.
Advertise `frame_preview` only when M7 is available. No `edit_apply`, `edit_undo`, path import,
shell, export or individual mutating tools. A three-scene request sends one ordered list of
definitions, adds and optional concat. The agent cannot grant itself approval.

- Codex v1 can use `codex exec --json --sandbox read-only --ignore-user-config --ephemeral --skip-git-repo-check --output-schema <file> -`.
  Claude Code can use `claude -p --verbose --output-format stream-json --tools "" --strict-mcp-config --no-session-persistence --json-schema <schema>`.
  Pass prompt and current snapshot on stdin. Use a simple strict final envelope
  `{rationale:string, commandsJson:string}` for CLI schema compatibility. Parse only the
  CLI's final structured result, never tool chatter. Decode once, bind run revision and
  generated request ID, invoke `edit_propose` via ToolPort. Empty command list means text only.
  This avoids rewriting global MCP settings. External clients can use MCP directly.
  The embedded CLI mode trades away mid-turn tool calls, including stills, for simpler setup.
- Treat local CLIs as user-trusted installed executables. Read-only shell mode can still read
  local data. Explain this on selection. Use an empty temp cwd, restricted env with required
  provider auth only, `spawn` with argv, `shell:false`, `windowsHide:true`, bounded JSONL parsing,
  timeout, cancellation and process-tree cleanup. Redact secrets. Test with fake binaries.
- Endpoint adapter uses `ai` 7 and `@ai-sdk/openai-compatible` 3,
  `createOpenAICompatible({name,baseURL,apiKey}).chatModel(model)`, bounded tool iterations
  and abort signal. Fall back to the envelope for endpoints lacking function calls.
  Read `MOTION_OPENAI_BASE_URL`, `MOTION_OPENAI_API_KEY` and `MOTION_OPENAI_MODEL` or
  owner-only `~/.motion-studio/config.json` server-side. No key in Vite, project files,
  repository, SSE or CLI argv. Show the destination before sending data to a remote model.

## 6. Timeline and playback

Use DOM clips with accessible controls and keyboard equivalents. Use canvas only for the ruler,
thumbnail strips and waveform tiles. Cache low-resolution previews by asset hash and zoom bucket,
decode off the pointer path and bound the cache. Vertically virtualize tracks via
`@tanstack/react-virtual`. Horizontally, index each track by start and end. With no nested clips
and at most pairwise overlaps, binary-search the first end after the viewport start and walk
until past the viewport plus a screen of overscan. Reindex changed tracks on commit only.
Segment the scroll origin at extreme zoom to avoid browser layout limits.

Use pointer capture, freeze revision, zoom and selected clip models at drag start. Derive integer
delta from original pointer position plus scroll change. Snap against indexed nearby edges,
markers and playhead in a 6px threshold. A ref and one requestAnimationFrame update the ghost
transform and trim overlay. On release validate and send one batch. Escape, pointercancel or
a new base revision cancels the gesture. Keep selection handles and focus alive across virtualization.
Zustand selectors subscribe to IDs, individual clips and stable track slices. Reconcile HTTP
snapshots by changed IDs to preserve identity. No frame ticks or hover writes to the project.

Player is the sole clock. Subscribe once to PlayerRef `frameupdate`, update a narrow external
frame store and the CSS playhead transform. Use `timeupdate` for coarse labels. During scrubbing
pause, coalesce `seekTo(frame)` to once per animation frame and resume only if previously playing.
Measure on a seeded 5,000-clip fixture. Check visible DOM count, sibling render counts and
p95 drag frame time against 16.7 ms on the target Mac. Measure this before claiming 60 fps.

## 7. One frame path through export

`packages/composition/src/TimelineComposition.tsx` renders ordered tracks and one
`<Sequence from={start} durationInFrames={length}>` per active window. Index by frame for
long projects and include bounded preview premount for upcoming media. Clip children consume
local frames. Use `@remotion/media` Video/Audio, Remotion Img, bundled local fonts, deterministic
interpolation and the same transition wrappers everywhere. Memoize inputProps and keep
component identity stable across seeks. Set Player dimensions, fps and duration from core.

1. `packages/composition/src/render-entry.tsx` registers a single `Timeline` composition
   with `calculateMetadata` reading the same core settings. `apps/server/src/render/` calls
   `bundle({entryPoint})` once per trusted code/dependency hash. Generated definitions enter
   as **IR inputProps**, never webpack entries or file paths. No rebuild on a props edit.
2. `POST /projects/:id/exports` with `{expectedRevision,requestId,format:'mp4'}` freezes the
   validated project and pins asset bytes. Resolve assets to expiring read-only URLs on a
   loopback media handler supporting byte ranges and renderer-origin CORS. Keep credentials
   off the render page. No arbitrary URLs. Revoke access on completion. Limit to one job initially.
3. Call `selectComposition({serveUrl,id:'Timeline',inputProps})`, then
   `renderMedia({serveUrl,composition,inputProps,codec:'h264',audioCodec:'aac',outputLocation,onProgress,cancelSignal})`.
   Use `makeCancelSignal()`, temp output, atomic completion, and SSE
   `{jobId,revision,phase,progress,error?}`. Provide GET status for reconnect and DELETE for
   cancel. Preflight browser and encoder availability. Surface setup errors. Defer WebM.
4. `frame_preview` freezes either committed state or a pending simulation and calls
   `renderStill({serveUrl,composition,inputProps,frame,scale,imageFormat:'png'})` without
   output to get a buffer. Rate-limit and cache by snapshot digest, renderer build, frame
   and scale. A proposal shares a revision with its base, so revision alone is an invalid key.
5. Test frame 0, both sides of repeated splits, a keyed transition midpoint and last frame
   in both presets. Compare paused Player screenshots to stills with a pixel tolerance and
   decoded MP4 samples with a looser codec tolerance. Verify duration and audio separately.

## 8. Eight lanes with one integration owner

A owns all manifests, lockfile, root config and package export maps. Below, paths inside apps
and packages are relative to their respective `src/` unless otherwise stated. Each lane owns
its colocated tests and styles. Use named subpath imports instead of contested barrels.

| Lane | Exclusive files | First deliverable |
|---|---|---|
| A • integration | Workspace files, web entry, `web/{app,state,api}/`, root `e2e/` | Install once, typed client, app slots, smoke harness |
| B • domain | `packages/core/` except `scene/` and `catalog/` | Freeze document, commands, errors, receipts, fixtures and reducer |
| C • persistence | `server/main.ts`, `server/{projects,assets,http}/` | Writer, import/range routes, auth, history, SSE and proposal repository |
| D • timeline | `web/timeline/` | Gesture layer, tracks, shortcuts, concat, keys, transition and marker controls |
| E • playback | `composition/` except `motion/`, `web/player/`, `server/render/` | Player and media first, metadata, still and export after M2 |
| F • templates | `core/catalog/`, `composition/motion/builtins/`, `web/{inspector,library}/` | Fields, shared validators, five templates, asset bin and inspector |
| G • generation | `core/scene/`, `packages/motion-compiler/`, `composition/motion/generated/` | IR contract, compiler, evaluator, negative fixtures |
| H • BYOA | `packages/agents/`, `server/agents/`, `web/chat/` | ToolPort, fake driver, proposal UI, MCP, then real providers |

- Gate 0. A scaffolds manifests and integration slots. B, F and G agree on a sample project,
  SceneV1 and Fields. C and H freeze proposal endpoints with A. E publishes Player controls.
  Check in fixtures and typed stubs before parallel UI work. Keep core submodules acyclic.
- Gate 1. B+C pass atomicity, retries, concurrent stale writes, undo, redo and reopen. A+D+E+F
  import media, seek, trim, split and concat against fixtures, then against C. G and H can
  proceed independently with a known-good scene and a scripted CLI.
- Gate 2. A integrates built-ins and generated motion, inspector edits, keyframes, transitions
  and fake three-scene proposals. Require continuity, hostile-input rejection, stale-after-undo
  and single-undo tests. H verifies adapters and MCP against the same store. E tackles M7 if
  time remains. With seven builders merge F+G. With six also merge A+D and defer export.

## Evidence that changed the design

- [OpenChatCut split test](https://github.com/0xsline/OpenChatCut/blob/9e7b727e52ff4733926e4482f0b9675d18d14303/src/editor/split.verify.ts)
  asserts accumulated offsets **and** original duration. The blueprint mentions only half the invariant.
- [OpenMotion tools](https://github.com/nexu-io/openmotion/blob/056d8855a794922838407415eeeec470f2392a02/docs/mcp-phase1-tools.md)
  documents fresh revision/version IDs and different tool surfaces by environment. Nine tools
  is not a stable design constraint. [Concat's catalog](https://github.com/jub0t/Concat/blob/08b59d72020972f5a4b31b2aa9c2ca268c5fdb25/src/crates/concat-mcp/src/tools.rs)
  uses seconds for clip placement, direct edits and `preview_frame`. We differ intentionally.
- Remotion documents [relative frames](https://www.remotion.dev/docs/use-current-frame),
  [Player events](https://www.remotion.dev/docs/player/player), [media trim](https://www.remotion.dev/docs/media/video),
  [bundle](https://www.remotion.dev/docs/bundle), [composition selection](https://www.remotion.dev/docs/renderer/select-composition),
  [renderMedia](https://www.remotion.dev/docs/renderer/render-media) and [renderStill](https://www.remotion.dev/docs/renderer/render-still).
  CLI flags checked locally against Codex 0.179.0 and Claude Code 2.1.353 help. No live provider or rendering run in this design round.
