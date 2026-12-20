# Build status

Updated by the lead (Claude Opus 5.5). Newest first. Times are local (UTC+8), 2026-12-20.

## Milestones
| M | State |
|---|---|
| M1 scaffold, contracts, locked tests, CI, rules | merged (#2), ruleset on main (`checks`, `privacy`, PR + squash, no bypass) |
| M2 writer, server, timeline, player, editor shell | merged (#7, #11, #6, #8, #16), server hardening (#15) |
| M3 templates, inspector, library | merged (#4), placement follow-up (#13) |
| M4 sandbox | merged (#5), deadline hotfix (#9), abort recovery and prelude cost (#19) |
| M5 keys, transitions, markers | merged (#10 domain, #17 timeline), transition reconcile (#21) |
| M6 BYOA chat, proposals, MCP | merged (#18), hardening and the Codex approval fix (#25), e2e flow evidence (#22) |
| M7 generated playback and export | merged (#14, #20) |

Locked acceptance enabled on main: m2/commands, m2/server, m3/inspector, m3/builtins, m4/sandbox, m5, m6, m7 (m7 runs
only with `MOTION_RENDER_TESTS=1`; lane E ran it locally, 55/55).

## Live agent checks (lead, on main, temporary data dir)
| Agent | Result |
|---|---|
| Claude Code 2.1.353 | Works. The chat run proposed 3 title clips through MCP; apply landed as revision 1 with the clips at 0, 90 and 180. |
| Codex CLI 0.179.0 | Failed before #25 (exec mode cancelled every MCP call). After #25: proposed the same 3 clips, apply at revision 1, one undo removed all 3. |
| OpenAI-compatible | Not checked live: no endpoint configured on this machine. Covered by the locked fake-SSE test only. |

## Paused until the Codex reset (04:42Z, 12:42 local)
The shared Codex login hit its usage limit at 07:52. At 08:25, as Groky decided, the lead stopped the four in-flight lanes. Their worktrees under `~/orca/workspaces/motion-studio/` are kept, and **none of the work below is pushed yet**. Groky's wake at 04:45Z reopens the lanes and starts a new lead review. Reopen each lane with a follow-up send to its last dispatch (`send` reopens a stopped worker in its worktree).

| Lane | Last dispatch | Worktree, branch | State on disk | What is left |
|---|---|---|---|---|
| A export UI | ctx_5ad10cdc86a3 | `lane-a-integration`, `Neowise211/lane-a-export-ui` | 2 local commits (bb67ba3, ff0890b): export tracked through SSE with a polling fallback, and the shell Export button with a real Reel render. Clean tree. 12 files, +427/-90. | Rebase onto origin/main, run the full checks, publish desktop and 9:16 evidence (button, progress, done path, 409 busy), push, open the PR. |
| E render follow-ups | ctx_5dbd23d74660 | `lane-e-generated`, `Neowise211/lane-e-transition` | Uncommitted: `render/engine.ts`, `TimelineComposition.tsx`, `TimelineComposition.test.tsx` modified; new `render/engine.test.ts` and `player/GeneratedTimeline.test.tsx`. +36/-6 plus the new tests. | Finish (1) a real-runner integration test with two generated clips across a transition and a failing clip, (2) an equal-power crossfade, (3) a codeDigest computed once per process unless MOTION_STUDIO_DEV=1, (4) a transition-midpoint still in both presets as evidence. Commit, check, push, open the PR. |
| G QuickJS abort root fix | ctx_8a365808592f | `lane-g-followups`, `Neowise211/lane-g-stack` | Uncommitted: `guest.js`, `prelude.generated.ts`, `runner.ts`, `security.test.ts`, `GeneratedClip.tsx`. +96/-16. | Finish (1) a QuickJS stack size below the real WASM stack (`SCENE_LIMITS.stackBytes` is a lead-owned contract, so ask the lead for the value), (2) iterative flatten and output-depth check, (3) `useCallback` for retry, (4) aborts reported separately from timeouts, (5) tests for the deep array, plain-object, children and `JSON.parse` probes that expect a clean error and no module reload. Then `build-prelude.mjs --check`, push, open the PR. |
| H frame_preview | ctx_1a33e7ca2452 | `lane-h-byoa`, `Neowise211/lane-h-frame-preview` | Uncommitted: `agents/index.ts`, `mcp/index.ts`, `mcp/access.test.ts`, `proposals/index.ts`, `adapters/openai.ts`, `adapters/prompt.ts`, `tools.ts` modified; new `proposals/preview.ts` and `preview.test.ts`. +58/-13 plus the new files. | Finish ToolStore.preview through the render route (project scope, proposal candidate, scale cap at 0.5 by default, PNG size cap), advertise `frame_preview` in MCP tools/list and the endpoint adapter, prompt one self-check, tests with the renderer mocked. Push, open the PR. |

Idle (no work queued): B (ctx_5911a72f53a2), C (ctx_138fa7a7719b), D (ctx_a10cc2826107), F (ctx_43b799d0439f).

Merged after M7: #22 (e2e chat flow), #23 (inspector keyframes), #24 (timeline follow-ups), #25 (M6 hardening and Codex fix), #26 (sandbox depth cap and export hold), #27 (docs), #28 (keyed field commits once), #29 (status).

## Lanes (all GPT-6.3-Astra at medium)
| Lane | Latest dispatch | State |
|---|---|---|
| A integration | ctx_5ad10cdc86a3 | paused (export UI) |
| B domain | ctx_5911a72f53a2 | idle after #21 |
| C server | ctx_138fa7a7719b | idle after #15 |
| D timeline | ctx_a10cc2826107 | idle after #24 |
| E playback/render | ctx_5dbd23d74660 | paused (render follow-ups) |
| F templates/inspector | ctx_43b799d0439f | idle after #28 |
| G sandbox | ctx_8a365808592f | paused (abort root fix) |
| H BYOA | ctx_1a33e7ca2452 | paused (frame_preview) |

## Log
- 08:25 Lanes A, E, G and H stopped by the lead, as Groky decided, until the 04:42Z reset. What each has left is recorded above. Morning summary sent; lead worker_done.
- 07:52 Codex usage limit again, reset 12:42 (04:42Z). Groky told. #28 merged.
- 07:55 Merged #24, #23, #26. Lanes A, E, F, G, H on follow-ups; B, C, D idle.
- 07:50 Live Codex check passes after #25. Docs: ADR-012 (transition reconcile), ADR-005 and ADR-007 amendments, README run notes.
- 07:47 M7 merged (#20). M1 to M7 all on main, main green at 404248b. Report sent to Groky.
- 07:45 Live check: Claude Code works; Codex CLI MCP calls cancelled in exec mode. Fix found and sent to lane H.
- 07:37-07:47 Merged #10, #11, #13, #15, #12, #16, #18, #14, #17, #19, #21.
- 07:35 Codex limit reset. Lanes A, B, C, F, H reopened; D, E, G started fresh. 8 builders at medium.
- 03:30-04:10 #9 hotfix, #7, #8, #6, #4 merged by the lead (mechanical rebases, enabled.json conflicts resolved).
- 02:58 Codex 429 / usage limit across all Astra workers. Status written here, Groky told.
- 02:45 main red after #5 (M4 test exceeded the 50 ms sample deadline on the GitHub runner). Lead hotfix #9.
- 02:35 #5 (M4 sandbox) merged after lead review with hostile probes.
- 02:31 #2 (M1) merged after Astra review round 2 accepted. Ruleset on main created.
- 02:20 #1 rejected by Astra (8 blockers), fixed, replaced by #2.
- 02:05 Debate done (2 rounds), decisions in `docs/decisions.md`. 8 Astra lanes started at medium effort.
