# Build status

Updated by the lead (Claude Opus 5.5). Newest first. Times are local (UTC+8), 2026-12-20.

## Effects round (evening 2026-12-20 to night 2026-12-21)
Goal: every technique a 45-second product promo needs exists as a reusable, documented feature, so a fresh agent can build such a video through the agent chat with zero hand edits. Audit and runs: `docs/effects-audit.md`.

Merged: #35 interface and image templates, #49 propose-time budget, #51 rebase stale proposals, #53 transitions, #56 beat markers, #57 numeric spacing, #58 field descriptions and examples, #59 pointer paths, pen, waveform styles, easings, #60 avatars, #61 image generation, #62 agent catalog, guide, attachments, #63 failed export state, #64 text choreography, #65 poster art, crop marks, shapes, #66 word effects, #67 readable inspector labels, #68 UI kit, #69 keyframable props, #70 transition options, #71 neutral fixtures, #72 docs, #73 long agent sessions, #74 3D flips, #75 centred interface templates, #76 portable tool schemas, #77 agent-run fixes.

Open for review (tomorrow: lead and GPT-6.3-Astra both review; merge only when both accept): #78 agent preamble (Codex run fix), #79 these docs, and the Gemini Helium PRs #80 adapter turn timeout, #81 vertical flip, pill overflow and elapsed label, #82 image URL and attachment hardening, #83 clear CLI failure messages, #84 flip direction in the transition panel (after #81), #85 measuring guides in frame_preview, #86 textMorph template, #87 timing hints and layout recipes. #85, #86 and #87 all regenerate the embedded agent guide, so later ones need a mechanical rebase.

Agent runs so far (videos outside the repo): Claude Code run 1 complete with 0 hand edits; Grok run 1 complete with 0 hand edits; Codex run 1 ended after planning (fixed in #78); Claude run 2 stopped at the usage limit; Grok run 2 complete with 0 hand edits (quality gaps: small text, late typing, sparse layouts; addressed by #85 and #87).

Model notes: Codex hit its usage limit at 18:08 and again after the 20:03 reset; re-reviews of #61, #62, #73, #76 and #77 were done by a Gemini reviewer at Julian's request. From 22:40 Julian asked for Gemini Helium builders only, no merges until tomorrow.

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

## Real-world test: a 45-second 16:9 promo remake (afternoon, 2026-12-20)
The lead is rebuilding a 45-second 1920x1080 promo shot for shot inside the app (private practice; the reference, its audio, the artwork and the exports stay outside the repo). Gaps found while building become generic features.

Merged for it: #31 template library (ADR-013) with `background`, #34 `scribble`, `pointer`, `checkbox`, #39 `typeText`, `waveform` and bundled open fonts, #38 audio import with volume and fades, #41 ElevenLabs speech, sound and music, #40 precise scene errors, more sandbox CSS and a render check at propose time. Also merged: #32 frame_preview, #33 equal-power audio crossfade, #36 Export button, #37 QuickJS abort fix (the paused lanes H, E, A and G).

Gaps found in real use and where they went:
| Gap | PR |
|---|---|
| Agent scenes failed with "Invalid scene element or property." and no detail; `border`, `inset`, `boxSizing` rejected | #40 (merged) |
| An agent parameter named `h` shadowed the JSX factory; frame route 500s were not logged | #43 |
| A server restart dropped a pending 3-minute agent proposal | #44 |
| No way to move an agent-added track above others | #45 |
| Several layers must zoom together (window, pointer, circle); no wavy wipe | #42 |
| Circles and underlines drift from the words they mark; highlight terms ending in punctuation never matched; one colour per line | #47 |
| Halftone image reveal | #35 |
| Music needs a visible waveform to cut on the beat | #46 |
| Export time for long projects with many generated clips | lane E3 (in progress) |

## Codex usage limit (third time today)
At about 12:15 all 8 Astra builders stopped with "usage limit reached", reset 16:47 (08:47Z). Groky was told. The lanes continue with Claude Sonnet 5.5 builders at medium in the same worktrees. **Claude-written PRs (#35 fix round 2, #42 fix round, #43, #44, #45, #46, #47 and E3) are held for a GPT-6.3-Astra review after the reset**; none is merged before that.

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
- 12:25 Status: 10 PRs merged since the morning (#31 to #34, #36 to #41). Claude-written PRs wait for an Astra review after 16:47.
- 12:15 Codex usage limit, reset 16:47. Lanes moved to Claude Sonnet 5.5 builders; Groky told.
- 11:50-12:00 Codex 429 for 10 minutes (stale proxy cooldown, fixed by Groky); Astra builders restarted.
- 11:30 Paused lanes A, E, G and H reopened; new lanes T, N, U, S, V, then G2, E2, G3, B2, H2, T2, S2, E3.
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
