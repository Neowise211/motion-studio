# Build status

Updated by the lead (Claude Opus 5.5). Newest first. Times are local (UTC+8), 2026-12-20.

## Milestones
| M | State |
|---|---|
| M1 scaffold, contracts, locked tests, CI, rules | merged (#2), ruleset on main active (`checks`, `privacy`, PR + squash, no bypass) |
| M2 writer | merged (#7) |
| M2 server | lane C, PR opening |
| M2 timeline | merged (#6) |
| M2 player | merged (#8) |
| M2 integration shell | lane A, PR after the server merges |
| M3 templates + inspector + library | merged (#4) |
| M4 sandbox | merged (#5), runner deadline hotfix merged (#9) |
| M5 | lane B (domain) and lane D (timeline) opening PRs |
| M6 | lane H finishing, PR after the server merges |
| M7 | lane E, after the generated-clip wiring PR |

Locked acceptance enabled on main: m2/commands, m3/inspector, m3/builtins, m4/sandbox.

## Lanes (restarted 07:35 after the Codex reset, all GPT-6.3-Astra at medium)
| Lane | Dispatch | Branch | Work |
|---|---|---|---|
| A integration | ctx_ed0f1d9e0137 | `Neowise211/lane-a-integration` | rebase, PR after C |
| B domain | ctx_de731957cdd1 | `Neowise211/lane-b-m5` | M5 PR, props materialization in apply |
| C server | ctx_61abe2465d98 | `Neowise211/lane-c-server` | rebase, enable m2/server, open PR |
| D timeline | ctx_a6f81e914929 | `Neowise211/lane-d-m5` | M5 timeline PR, use core checkOccupancy |
| E playback | ctx_70abcad893e8 | `Neowise211/lane-e-generated`, then `lane-e-m7` | GeneratedClip wiring, then M7 export |
| F templates | ctx_e125ea95592c | new branch off main | Segmenter memo, Library free-slot placement |
| G sandbox | ctx_5b9155302420 | `Neowise211/lane-g-followups` | QuickJS abort recovery, prelude cost, timeout message, hash keys |
| H BYOA | ctx_03c27ad873b9 | `Neowise211/lane-h-byoa` | M6, Codex web_search/goals flags, PR after C |
| Reviewer (Astra high) | ctx_0272886685c2 | astra-debate | reopened on demand for second reviews |

## Log
- 07:35 Codex limit reset. Lanes A, B, C, F, H reopened; D, E, G started fresh (old worktrees removed). 8 builders at medium.
- 03:30-04:10 #9 hotfix, #7, #8, #6, #4 merged by the lead (mechanical rebases, enabled.json conflicts resolved).
- 02:58 Codex 429 / usage limit across all Astra workers. Status written here, Groky told.
- 02:45 main red after #5 (M4 test exceeded the 50 ms sample deadline on the GitHub runner). Lead hotfix #9.
- 02:35 #5 (M4 sandbox) merged after lead review with hostile probes.
- 02:31 #2 (M1) merged after Astra review round 2 accepted. Ruleset on main created.
- 02:20 #1 rejected by Astra (8 blockers), fixed, replaced by #2.
- 02:05 Debate done (2 rounds), decisions in `docs/decisions.md`. 8 Astra lanes started at medium effort.
