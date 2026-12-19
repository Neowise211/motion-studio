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

## Blocked on usage limits (since 07:52)
The Codex login shared by all Astra lanes hit its usage limit again. The reported reset is **12:42 (04:42Z)**. Orca continues the workers by itself after the reset. Groky was told.

| Lane | Dispatch | In flight |
|---|---|---|
| A | ctx_74d9065ae441 follow-up | Export button and progress UI |
| E | ctx_5dbd23d74660 | render follow-ups (real-runner integration test, equal-power crossfade, digest cache) |
| G | ctx_831dbec77da2 follow-up | root fix for QuickJS aborts from deep non-JSX trees (stack limit, iterative flatten) |
| H | ctx_b922b03e6557 follow-up | advertise `frame_preview` over MCP and the endpoint adapter |

Merged after M7: #22 (e2e chat flow), #23 (inspector keyframes), #24 (timeline follow-ups), #25 (M6 hardening and Codex fix), #26 (sandbox depth cap and export hold), #27 (docs), #28 (keyed field commits once).

## Lanes (all GPT-6.3-Astra at medium)
| Lane | Latest dispatch | State |
|---|---|---|
| A integration | ctx_74d9065ae441 | export UI |
| B domain | ctx_5911a72f53a2 | idle after #21 |
| C server | ctx_138fa7a7719b | idle after #15 |
| D timeline | ctx_a10cc2826107 | idle after #24 |
| E playback/render | ctx_70abcad893e8 | render follow-ups |
| F templates/inspector | ctx_d5c0dd0d250a | idle after #28 |
| G sandbox | ctx_831dbec77da2 | abort root fix |
| H BYOA | ctx_b922b03e6557 | frame_preview tool |

## Log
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
