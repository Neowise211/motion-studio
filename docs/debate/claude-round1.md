# Round 1: Claude (lead) positions

Written before reading Astra's round 1, so the two are independent. Versions were checked on npm on 2026-12-20:
remotion 4.0.550, zod 4.6.7, react 19.3.1, vite 8.4.4, zustand 5.1.0, fastify 5.12.10,
@modelcontextprotocol/sdk 1.32.3, ai 7.1.15, @ai-sdk/openai-compatible 3.0.109, sucrase 3.35.1, typescript 7.1.2,
vitest 5.1.2, @biomejs/biome 2.6.11. typescript-eslint 8.76 supports only TypeScript below 6.1, so ESLint plus
TypeScript 7 does not work today.

## 1. Monorepo
- pnpm workspaces (pnpm is installed and strict, so phantom dependencies are caught). Node 22 or later.
- `packages/core`: the Zod project model, commands, history, and pure functions. No React or Node APIs, so the browser, the server and the tests share it.
- `packages/motion`: `TimelineComposition`, the built-in component registry, keyframe and easing helpers, and the generated-module loader. The web Player and the server render bundle both use it.
- `packages/sandbox`: compiles generated TSX (sucrase), checks it against a policy, derives the schema, and defines the iframe host protocol.
- `packages/agents`: the `AgentAdapter` contract, the tool registry (one implementation shared by MCP and the in-process AI SDK agent), and the adapters for Codex CLI, Claude Code, OpenAI-compatible endpoints and a mock.
- `apps/server`: Fastify with WebSocket. Owns persistence, the command endpoint, proposals, assets, the stdio and HTTP MCP entries, and render.
- `apps/web`: Vite, React 19 and Zustand.
- Tooling: Biome for lint and format (fast, and it needs no TypeScript peer), `tsc -b` for typecheck, vitest everywhere, Playwright locally for evidence only.

## 2. Data model and commands
- **The server is the source of truth.** MCP clients such as Codex must be able to edit while the browser is closed. The project lives at `~/.motion-studio/projects/<id>/project.json` and is written atomically.
- Time is in **integer frames** at the project fps (30 by default). There are no floats in the model.
- `Project { id, schemaVersion, name, fps, width, height, preset: '9:16'|'16:9', revision, assets[], tracks[], clips{}, transitions[], markers[], components{} }`
- `Track { id, kind: 'video'|'overlay'|'audio'|'caption', name, muted, locked, hidden }`, in render order.
- `Clip` is a discriminated union on `kind`:
  - `media` adds `assetId` and `sourceStartFrame`.
  - `motion` adds `componentRef: {type:'builtin', id} | {type:'generated', id, version}`, `props`, `designDurationInFrames` and `designOffsetFrames`.
  - `text` is sugar over the built-in title component, so the two are the same: `motion`.
  - Every clip has `id, trackId, startFrame, durationInFrames, transform{x,y,scale,rotation,opacity}, keyframes{[prop]: Keyframe[]}`.
- Split-safe animation: a split sets `designOffsetFrames` on the right half to `left.designOffsetFrames + splitPoint`. Both halves keep `designDurationInFrames`, and the component sees `frame + designOffsetFrames`.
- ids are `nanoid`-style strings with a prefix (`clip_`, `trk_`).
- `Command` is a Zod discriminated union: `clip.add`, `clip.remove`, `clip.trim`, `clip.split`, `clip.move`, `clips.concat`, `clip.setProps`, `clip.setTransform`, `keyframe.set`, `keyframe.remove`, `transition.add`, `transition.remove`, `marker.add`, `track.add`, `component.register`, `project.setMeta`.
- `applyCommands(doc, cmds) -> Result<{doc, inverse patches}>` is pure and uses immer `produceWithPatches`. A batch is all or nothing.
- **History** is a server-side stack of `{revision, actor:'user'|'agent:<id>', label, patches, inversePatches}`. Undo applies the inverse patches as a **new revision**, because the revision never goes backwards. This keeps stale-agent detection sound after an undo.
- The web client applies the same commands optimistically through the shared core and reconciles with the server response. While a drag is in progress, nothing is committed: the drag state is local, and pointer-up sends one `clip.move`.

## 3. Generated TSX: compile and sandbox (it is untrusted)
- **Compile on the server** with sucrase (`transforms: ['typescript','jsx','imports']`, automatic JSX runtime off, so the output calls `React.createElement`). sucrase is pure JS, about 1 ms per component, and needs no native binary.
- **A static policy check runs before anything executes.** Imports are allow-listed: `remotion`, `react`, `zod` and `@motion-studio/kit`. These are rejected: `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`, `Function`, `import()`, `require` of anything else, `globalThis`, `window`, `document.cookie`, `localStorage`, `indexedDB`, `navigator`, `postMessage` and `parent`. This is **not** the security boundary. It gives the agent a fast, clear error to fix.
- **The security boundary is a sandboxed iframe** that holds the whole preview: the Remotion Player, `TimelineComposition` and the generated modules. It uses `sandbox="allow-scripts"` **without** `allow-same-origin`, so its origin is opaque. It is served with CSP `default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'none'`. Generated code therefore cannot read the editor DOM, storage or cookies, cannot call the server API, and cannot exfiltrate data. The editor drives it over a typed `postMessage` protocol (`load(doc, modules)`, `seek`, `play`, `pause`, and back: `frame`, `ready`, `error`).
- The server API requires a per-launch bearer token held in editor memory. Cookies are never used, so even a same-origin escape would not gain authority.
- A module exports `default` (the component) and `schema` (a Zod object). The sandbox evaluates it with `new Function('React','remotion','zod','kit', code)` against the injected modules only. The **server** derives the schema without running it in Node: it runs the module in a `node:vm` context with no `require` and a timeout, calls `z.toJSONSchema(schema)`, and stores the JSON Schema with the component. vm is not a security boundary either, so a fallback is listed in open questions. The inspector is generated from JSON Schema plus `.meta({ui:'color'|'slider'|...})`, never from a live Zod object, because the Zod object lives in another realm.
- Errors: a generated module that throws while rendering is caught by an error boundary for each clip in the composition. The clip shows a red placeholder, and the error is reported to the agent through `preview_frame` and the proposal status.
- Export: the same loader runs inside Remotion's headless Chromium. The page has no token, and the render server binds to 127.0.0.1.

## 4. Proposals and revisions
- Every agent mutation becomes a **proposal**: `{id, agentId, baseRevision, commands[], rationale, status: pending|applied|rejected|stale, createdAt}`.
- On creation the server dry-runs the commands on the current doc. If they are invalid, the tool returns the validation error at once, so the agent can fix it. A valid proposal is stored as pending.
- The UI previews a proposal by loading the dry-run doc into the sandboxed Player, with ghost clips on the timeline. Apply, Reject and "Apply and edit" are the actions.
- Apply checks `proposal.baseRevision === project.revision`. If they differ, the proposal fails with `STALE_REVISION: proposal was made against revision 12, project is at revision 14; re-read the timeline and propose again`. Apply creates **one** history entry, `actor:'agent:<id>'`, so a single undo removes the whole agent edit.
- An auto-apply setting, off by default, lets MCP users apply without the UI. Stale checks still apply.

## 5. AgentAdapter and MCP tools
```ts
interface AgentAdapter {
  id: string; label: string;
  detect(): Promise<{ available: boolean; version?: string; reason?: string }>;
  run(req: AgentRunRequest, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
type AgentRunRequest = { projectId: string; sessionId: string; prompt: string; history: ChatMessage[]; mcp: { stdioCommand: string[]; httpUrl: string; token: string } };
type AgentEvent =
  | { type: 'status'; text: string } | { type: 'text'; delta: string }
  | { type: 'tool_call'; name: string; args: unknown } | { type: 'tool_result'; name: string; ok: boolean; summary: string }
  | { type: 'proposal'; proposalId: string } | { type: 'error'; message: string } | { type: 'done' };
```
- Codex: `codex exec --json --skip-git-repo-check -C <projectDir> -c mcp_servers.motion_studio.command=... <prompt>`. The CLI marks `-c` as deprecated, so a generated `CODEX_HOME` profile is the fallback.
- Claude Code: `claude -p --output-format stream-json --verbose --mcp-config <tmp.json> --strict-mcp-config --allowedTools 'mcp__motion_studio__*' --permission-mode dontAsk`.
- OpenAI-compatible: AI SDK `streamText` with `@ai-sdk/openai-compatible`, using `MOTION_STUDIO_OPENAI_BASE_URL`, `MOTION_STUDIO_OPENAI_API_KEY` and `MOTION_STUDIO_OPENAI_MODEL`. The tools are the same registry, called in-process.
- MCP tools, granular in Concat style but all routed into proposals: `project_get`, `timeline_read`, `components_list`, `component_create` (TSX in, then compile, policy check and schema; returns diagnostics), `clip_add`, `clips_add_sequence`, `clip_trim`, `clips_split`, `clips_move`, `clips_concat`, `clip_set_props`, `keyframe_set`, `transition_add`, `edit_propose` (raw batch), `proposal_status`, `edit_undo`, `preview_frame`, `export_start`. Every mutating tool takes `baseRevision` and an optional `rationale`, and returns `{proposalId, status, revision}`.

## 6. Timeline performance
- DOM, not canvas, for clips: absolutely positioned divs with `transform: translateX`, one memoized `ClipView` per clip id, and Zustand selectors by id. Structural sharing in immer keeps unchanged clips referentially equal.
- Clips outside the visible frame window plus a margin are not rendered.
- The playhead and the timecode never go through React state. A ref subscribes to the Player `frameupdate` event, and the bridge from the iframe posts frames. They update the DOM in `requestAnimationFrame`.
- Drag and trim use pointer capture and a local transient state. One command is sent on pointer-up. Snapping is computed against a sorted edge index.
- Ruler and waveforms use canvas.
- Budget: 300 clips, smooth zoom and scroll, at 60 fps on an M-series laptop.

## 7. Render and export
- The server bundles `packages/motion/src/render-entry.tsx` once with `@remotion/bundler` and caches it by content hash. `renderMedia` takes `inputProps = {project, modules: {id: compiledCode}}`. Progress goes out over WebSocket. Output goes to `projects/<id>/exports/<ts>.mp4`.
- `preview_frame` uses `renderStill` on the same bundle and returns a PNG as MCP image content. It shares the warm browser through `openBrowser`.
- Assets are served to the render page from the local asset route.

## 8. Lanes (after the M1 scaffold PR lands with every contract)
| Lane | Owns | Milestone |
|---|---|---|
| A core | `packages/core/src/**` (commands, history, concat, keyframes, transitions, markers) | M2, M5 |
| B server | `apps/server/src/{projects,assets,api,ws}/**` | M2 |
| C timeline UI | `apps/web/src/timeline/**` | M2, M5 |
| D preview and motion | `packages/motion/**`, `apps/web/src/preview/**`, `apps/web/public/sandbox/**` | M2, M3 |
| E inspector and shell | `apps/web/src/{inspector,shell,state}/**` | M3 |
| F sandbox | `packages/sandbox/**` | M4 |
| G agents and MCP | `packages/agents/**`, `apps/server/src/mcp/**` | M6 |
| H chat and proposals UI | `apps/web/src/{chat,proposals}/**`, `apps/server/src/proposals/**` | M6 |
| I render | `apps/server/src/render/**` | M7 |

Shared files (`package.json`, `pnpm-lock.yaml`, `apps/web/src/App.tsx`, `packages/core/src/index.ts`) belong to the lead. A lane that needs a dependency or an export asks in its PR, and the lead merges it.

## Open questions I want challenged
1. Is a server-held source of truth worth the round trip, or should the browser own the doc and the server only mirror it?
2. Is `node:vm` acceptable for deriving schemas on the server, or should derivation also happen in the sandbox iframe and be posted back?
3. Should mutation tools be granular (as above), or should there be one `edit_propose` with the command union?
4. Is the whole Player inside the iframe too costly for timeline scrubbing latency?
