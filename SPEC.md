# Motion Studio: specification

Design decisions and their reasons are in `docs/decisions.md` (ADR-001 to ADR-011). This file says what we build,
what "done" means, and who owns which files. It is a contract: lanes build against it, and only the lead changes it.

## What

A local-first web app for short motion videos, with three parts:

- Remotion motion graphics.
- A CapCut-style multi-track timeline: trim, split, move, concat, keyframes, transitions and markers.
- A bring-your-own-agent (BYOA) chat: Codex CLI, Claude Code, or any OpenAI-compatible endpoint, plus an MCP server that any client can use.

Whatever an agent makes lands on the timeline as **normal, editable clips**. A motion clip is a component reference plus props validated by field descriptors, never a flattened MP4. Two format presets: **9:16** (1080x1920, Reels/TikTok) and **16:9** (1920x1080, product/launch), at 30 fps.

## Why

Agent-generated video today is either a black-box MP4 (not editable) or code that only a developer can change.
Motion Studio keeps the agent's work as editable clips:

- The user can change a title's text and colour in the inspector without another prompt.
- The user can split a title and keep its animation continuous.
- The user can undo the agent's whole edit in one step.

## Done means

Milestones 1 to 6 are merged with green CI and an accepted cross-model review, and their locked acceptance tests are enabled and passing. Julian can run `pnpm install && pnpm dev` and:

1. Create a 9:16 or 16:9 project, import media, and place, move, trim, split and concat clips, with undo and redo. The project survives a restart.
2. Add any of the 5 built-in motion templates and edit their props in an inspector generated from their fields. The preview updates at once.
3. Ask an agent (Codex CLI, Claude Code or the OpenAI-compatible endpoint) for a 3-scene intro. Preview its proposal, apply it, and get three motion clips in order. Edit them by hand, and undo the agent edit in one step.
4. See generated components (agent TSX) run only in the QuickJS sandbox, behave like footage (trim, split, move, concat), and keep animating across a split.
5. Add keyframes, transitions and markers, with keyboard shortcuts.
6. (M7, if time allows) Export an MP4 that matches the preview, with progress. Agents get a `frame_preview` self-check.

## Out of scope for v1

- Cloud sync, accounts, collaboration, mobile layout beyond a usable 9:16 preview.
- Arbitrary npm imports in generated code, or any "trusted mode" that skips the sandbox.
- Agents applying, undoing or exporting on their own (they only propose).
- "Adjust" on a pending proposal, auto-rebase of stale proposals, persisting pending proposals across restart.
- WebM export, SRT captions, audio waveform editing, color grading, 60 fps, custom resolutions.
- Follow-ups F-1 to F-6 in `docs/decisions.md`.

## Invariants (checked by `simulate` on the final result of every batch)

- Every frame field is an integer in [0, MAX_FRAMES]. `length >= 1`. Spans are half-open.
- Ids are unique across the record they live in, and record keys equal the object's `id`.
- A clip's kind is accepted by its track's kind (`TRACK_ACCEPTS`). Locked tracks reject edits to their clips.
- Media: `in + length <= asset.length` (images have no limit). Motion: `in + length <= designDurationInFrames`.
- Motion props validate strictly against the component's fields. Missing props are filled with defaults on `clip.add` and `clip.component`.
- Keys per channel are sorted by `at`, with unique `at`.
- M2: no two clips overlap on a track. M5: two adjacent clips may overlap only when a transition between them declares exactly that overlap. The overlap is shorter than both clips, with no triple overlaps or nested windows, and no cut inside a transition.
- References resolve: clips to tracks, assets and components; transitions to clips.

## Contracts (owned by the lead; a lane asks before changing them)

| Contract                                                               | File                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| Project model, ids, presets, channels                                  | `packages/core/src/model.ts`                             |
| Field descriptors, `schemaFor`, `materializeProps`                     | `packages/core/src/fields.ts`                            |
| Command vocabulary, `Batch`                                            | `packages/core/src/commands.ts`                          |
| Errors and codes                                                       | `packages/core/src/errors.ts`                            |
| Writer: `simulate`, `commit`, `undo`, `redo`, `createProject`          | `packages/core/src/writer.ts` (signatures), `history.ts` |
| Built-in catalog (fields of the 5 templates)                           | `packages/core/src/catalog.ts`                           |
| Template library: `TemplateManifest`, `TEMPLATE_CATALOG`, `TEMPLATES` (ADR-013) | `packages/core/src/templates/{index,types}.ts`, `packages/motion/src/templates/index.ts` |
| Scene tree, limits                                                     | `packages/core/src/scene.ts`                             |
| Proposals                                                              | `packages/core/src/proposals.ts`                         |
| HTTP routes, SSE events                                                | `packages/core/src/api.ts`                               |
| Server factory: `createApp({dataDir, mcpToken?, agents?})`             | `apps/server/src/app.ts`                                 |
| Sandbox: `compileDefinition`, `createSceneRunner`, `validateSceneTree` | `packages/sandbox/src/index.ts`                          |
| Motion rendering types, `BUILTINS`                                     | `packages/motion/src/index.ts`, `src/builtins/index.ts`  |
| AgentAdapter, ToolPort, tools                                          | `packages/agents/src/{contract,tools}.ts`                |
| Inspector form: `FieldsForm({fields, values, onChange})`               | `apps/web/src/inspector/FieldsForm.tsx`                  |
| Server batch preparation: `prepareBatch(commands)` | `apps/server/src/prepare.ts` |
| Server context: `ProjectStore`, `ServerContext`, `RouteModule`; route modules `register{Proposals,Agents,Mcp,Render}` | `apps/server/src/context.ts`, `apps/server/src/{proposals,agents,mcp,render}/index.ts` |
| Web store: `useEditor` (dispatch, undo, redo, selection, zoom, preview proposal), `playhead` | `apps/web/src/state/store.ts` |

Agent prompt contract: the server's preamble for every agent run includes the project id (`prj_...`), the current revision, the tool list and a short guide to the command vocabulary and generated TSX. CLI adapters get the MCP endpoint per invocation, and the token only through an env var or a mode-600 temp file, never argv.

## Milestones and locked acceptance tests

Locked tests live in `tests/acceptance/m<N>/`. CI runs them once they are listed in `tests/acceptance/enabled.json`, either as a milestone directory (`"m3"`) or as one file (`"m2/commands.test.ts"`). The lane that makes a file pass appends that file in its PR. **No lane may modify or delete a locked test** (CI check `tools/check-locked-tests.mjs`; only the lead can lift it, with the `locked-tests-change` label). A lane that edits a locked test to make it pass is reverted.

| M   | Scope                                                                                                                                       | Locked tests                                                                  | Evidence besides tests                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Monorepo, contracts, CI, privacy guard, rules, this spec                                                                                    | `packages/core/src/scaffold.test.ts`                                          | CI green                                                                                          |
| 2   | Writer (trim, split, move, concat, undo/redo, stale, idempotency), server persistence, HTTP, assets, timeline UI and Player for media clips | `m2/commands.test.ts`, `m2/server.test.ts`                                    | Screenshots: a sample project with clips on the timeline, desktop and 9:16                        |
| 3   | 5 built-ins, motion clips on overlay tracks, inspector generated from fields                                                                | `m3/builtins.test.tsx`, `m3/inspector.test.tsx`                               | Screenshots: inspector edit before and after, same frame                                          |
| 4   | Generated components: sucrase compile, QuickJS evaluation, tree validation, split-safe                                                      | `m4/sandbox.test.ts`, `m4/generated-clips.test.ts`                            | Screenshot of a generated clip in the Player; a hostile-input test list                           |
| 5   | Keyframes, transitions, markers, shortcuts                                                                                                  | `m5/keys-transitions-markers.test.ts`                                         | Screenshots: keyframes and a transition on the timeline; shortcut list                            |
| 6   | Proposals, MCP server, adapters (Codex CLI, Claude Code, OpenAI-compatible, mock), chat and proposal UI                                     | `m6/byoa.test.ts` (fake CLIs and a fake endpoint against the real MCP server) | Screenshots: chat, proposal preview, applied; one live run per real agent, logged without secrets |
| 7   | Export with progress, `frame_preview`                                                                                                       | `m7/export.test.ts` (runs with `MOTION_RENDER_TESTS=1`, locally)              | MP4 plus a frame comparison                                                                       |
| 8   | Polish, README                                                                                                                              | none                                                                          | Screenshots                                                                                       |

The acceptance tests from the research doc map to these: 3-scene intro → M6 (mock), inspector edit → M3, generated clips like footage → M4, undo/redo for manual and agent edits → M2 and M6, switching agents → M6, export → M7, stale proposal → M6.

## Lanes and file ownership

Paths are exclusive. A lane owns its colocated `*.test.ts(x)` and CSS. Shared files (root `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `.github/**`, `tools/**`, `rules/**`, `SPEC.md`, `docs/decisions.md`, `tests/acceptance/**`) belong to the lead. A lane may add a dependency to **its own** package's `package.json` and update `pnpm-lock.yaml` (on conflict: rebase, then `pnpm install`). It must say so in the PR.

| Lane          | Owns                                                                                                                                                  | Milestones                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A integration | `apps/web/src/{app,state,api}/**`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/e2e/**`, `apps/web/playwright.config.ts`, `samples/**` | M2 to M6: app shell, store, API client and SSE, sample projects, Playwright evidence harness     |
| B domain      | `packages/core/src/{writer,history,time,occupancy}.ts` plus new internal files under `packages/core/src/reducer/**`                                   | M2 writer, M5 keys, transitions, markers                                                         |
| C server | `apps/server/src/{app,main,index}.ts`, `apps/server/src/{projects,assets,http}/**` | M2 persistence, routes, Host and Origin guard, SSE, assets (calls `prepareBatch` from `prepare.ts` before `commit`) |
| D timeline    | `apps/web/src/timeline/**`                                                                                                                            | M2 timeline UI (gestures, snapping, concat); M5 keyframe, transition and marker UI, shortcuts    |
| E playback    | `packages/motion/src/**` except `builtins/` and `generated/`, `apps/web/src/player/**`, `apps/server/src/render/**`                                   | M2 Player and `TimelineComposition`; M7 export and still                                         |
| F templates   | `packages/core/src/catalog.ts`, `packages/core/src/templates/**`, `packages/motion/src/{builtins,templates}/**`, `apps/web/src/{inspector,library}/**` | M3; template library (ADR-013)                                                                   |
| G generation | `packages/sandbox/**`, `packages/motion/src/generated/**`, `packages/core/src/scene.ts`, `apps/server/src/prepare.ts` | M4 |
| H BYOA        | `packages/agents/**`, `apps/server/src/{agents,mcp,proposals}/**`, `apps/web/src/chat/**`                                                             | M6                                                                                               |

Dependencies:

- B first. C, D, E and H can stub `commit` with fixtures until B merges.
- C's M2 routes come before H's server routes. H builds adapters and tools against a fake ToolPort meanwhile.
- E needs F's `BUILTINS` for motion clips (it renders a placeholder until then) and G's `createSceneRunner` for generated clips.
- A integrates the slots as they land.

## Rules for every PR

`rules/AGENTS.md` (commands only, frame-driven animation only, generated code is untrusted, never commit keys or personal data). Every PR follows `.github/PULL_REQUEST_TEMPLATE.md`, with `Writer: <model>` and Evidence. UI PRs attach Playwright screenshots from `samples/` at desktop (1440x900) and 9:16 (430x932). Merging needs green CI (`checks`, `privacy`) **and** an accepted cross-model review. Review findings are given as rule / location / symptom / fix. Only correctness, privacy and safety findings block; everything else becomes a follow-up issue. A fix gets at most 2 rounds.
