# motion-studio

Remotion motion graphics, a CapCut-style multi-track timeline, and a bring-your-own-agent chat. Whatever the agent
makes lands on the timeline as normal, editable clips: a motion clip is a component plus props, never a flattened
MP4.

Status: under construction. Read `SPEC.md` (what, done means, lanes), `docs/decisions.md` (architecture decisions)
and `docs/status.md` (where the build stands).

## Run it

```sh
pnpm install
pnpm dev          # server on http://127.0.0.1:4317, editor on http://127.0.0.1:5173
```

Checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, and `python3 tools/privacy_guard.py scan --tree`.

Data lives in `~/.motion-studio/` (override with `MOTION_STUDIO_HOME`).

## Connect an agent

| Agent                      | Setup                                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codex CLI                  | Install and log in to `codex`. The editor runs `codex exec --json` with its MCP server passed per run. Override the binary with `MOTION_CODEX_BIN`.                                                          |
| Claude Code                | Install and log in to `claude`. The editor runs `claude -p --output-format stream-json` with a per-run `--mcp-config`. Override the binary with `MOTION_CLAUDE_BIN`.                                         |
| OpenAI-compatible endpoint | Set `MOTION_OPENAI_BASE_URL` (e.g. `http://nuc.example.ts.net:8317/v1`), `MOTION_OPENAI_API_KEY` and `MOTION_OPENAI_MODEL` in your shell or in `~/.motion-studio/config.json` (mode 600). Never commit them. |
| Any MCP client             | Point it at `http://127.0.0.1:4317/mcp` with `Authorization: Bearer <token from ~/.motion-studio/token>`.                                                                                                    |

Agents only **propose** edits. You preview each proposal and apply or reject it in the editor. A proposal made
against an older revision is rejected as stale.

Trust boundary (v1): the server binds to 127.0.0.1, checks Host and Origin, and accepts MCP tokens only at `/mcp`.
Other programs running as your user are trusted, because they can read `~/.motion-studio` anyway. Agent-written TSX
runs only inside a QuickJS WebAssembly sandbox and returns inert data (`docs/decisions.md`, ADR-005).

## Licenses

- **Remotion** is not MIT. It uses the [Remotion License](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md): free for individuals and for companies with up to 3 people. Larger teams need a company license.
- Ideas were borrowed, but no code was copied, from OpenChatCut, OpenMotion and Concat. Check each project's license before reusing its code.
- `tools/privacy_guard.py` adapts a pattern list from t3-tots (MIT); the notice is in the file.
- QuickJS (quickjs-emscripten) is MIT.
