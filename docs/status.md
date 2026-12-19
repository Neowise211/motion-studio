# Build status

Updated by the lead (Claude Opus 5.5). Newest first. Times are local (UTC+8), 2026-12-20.

## Milestones
| M | State |
|---|---|
| M1 scaffold, contracts, locked tests, CI, rules | merged (#2), ruleset on main active (`checks`, `privacy`, PR + squash, no bypass) |
| M2 writer | PR #7 accepted, waiting for main to be green (hotfix #9) |
| M2 server | lane C, local commit 748bf81, blocked on usage limit |
| M2 timeline | PR #6 accepted |
| M2 player | PR #8 accepted |
| M3 templates + inspector | PR #4 accepted, needs rebase for enabled.json |
| M4 sandbox | merged (#5); main went red on runner timing, hotfix #9 in review |
| M5 | lane B branch `Neowise211/lane-b-m5`, lane D branch `Neowise211/lane-d-m5`, not yet PRs |
| M6 | lane H in progress (branch `Neowise211/lane-h-byoa`) |
| M7 | not started |

## Blocked on usage limits (since about 02:40-02:55)
All Astra workers share the Codex login on this Mac. Lane C reported a hard usage limit that resets at **07:29 (23:29Z)**; Orca resumes it automatically. The others are failing with `429 Too Many Requests` and retrying.

| Lane | Dispatch | Branch | What is left |
|---|---|---|---|
| A integration | ctx_694921865a48 | `Neowise211/lane-a-integration` | rebase onto main, open PR after B and C merge |
| B domain | ctx_8b984c6825be | `Neowise211/lane-b-domain` (PR #7), `Neowise211/lane-b-m5` | M5 PR after #7 merges |
| C server | ctx_e617a041aeed | `Neowise211/lane-c-server` (local 748bf81) | rebase, enable m2/server.test.ts, open PR |
| D timeline | ctx_0eaac753dc89 | PR #6, `Neowise211/lane-d-m5` | M5 PR after #6 merges |
| E playback | ctx_c7f7b880fffc | PR #8 | GeneratedClip wiring PR, then M7 |
| F templates | ctx_52ca3d96065d | PR #4 | rebase, enable m3/builtins.test.tsx |
| G sandbox | ctx_3cee3cd3da7b | merged | follow-ups: QuickJS abort on failure path, prelude cost |
| H BYOA | ctx_db1beeb0c3a9 | `Neowise211/lane-h-byoa` | finish M6, PR after B, C and G |
| Reviewer (Astra high) | ctx_0272886685c2 | astra-debate | review of hotfix #9 |

## Log
- 02:58 Codex 429 / usage limit across all Astra workers. Status written here, Groky told.
- 02:45 main red after #5 (M4 test exceeded the 50 ms sample deadline on the GitHub runner). Lead hotfix #9.
- 02:35 #5 (M4 sandbox) merged after lead review with hostile probes.
- 02:31 #2 (M1) merged after Astra review round 2 accepted. Ruleset on main created.
- 02:20 #1 rejected by Astra (8 blockers), fixed, replaced by #2.
- 02:05 Debate done (2 rounds), decisions in `docs/decisions.md`. 8 Astra lanes started at medium effort.
