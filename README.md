# motion-studio

Remotion motion graphics, a CapCut-style multi-track timeline, and a bring-your-own-agent chat. Whatever the agent
makes lands on the timeline as normal, editable clips: a motion clip is a component plus props, never a flattened
MP4.

Status: v1 milestones M1 to M7 are merged (see `docs/status.md`). Read `SPEC.md` (what, done means, lanes), `docs/decisions.md` (architecture decisions)
and `docs/status.md` (where the build stands).

## Run it

```sh
pnpm install
pnpm dev          # server on http://127.0.0.1:4317, editor on http://127.0.0.1:5173
```

Checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, and `python3 tools/privacy_guard.py scan --tree`.

Data lives in `~/.motion-studio/` (override with `MOTION_STUDIO_HOME`).

Requirements: Node 24 and pnpm 12. Importing video or audio needs `ffprobe` on `PATH`. Export uses Remotion's
renderer, which downloads Chrome Headless Shell on the first render. Exports are written to
`~/.motion-studio/exports/<project>/`.

Set `MOTION_STUDIO_DEV=1` to show the offline **Mock** agent in the chat picker (for demos and tests).


## Connect an agent

| Agent                      | Setup                                                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codex CLI                  | Install and log in to `codex`. The editor runs `codex exec --json` with its MCP server passed per run. Override the binary with `MOTION_CODEX_BIN`.                                                          |
| Claude Code                | Install and log in to `claude`. The editor runs `claude -p --output-format stream-json` with a per-run `--mcp-config`. Override the binary with `MOTION_CLAUDE_BIN`.                                         |
| OpenAI-compatible endpoint | Set `MOTION_OPENAI_BASE_URL` (e.g. `http://nuc.example.ts.net:8317/v1`), `MOTION_OPENAI_API_KEY` and `MOTION_OPENAI_MODEL` in your shell or in `~/.motion-studio/config.json` (mode 600). Never commit them. |
| Any MCP client             | Point it at `http://127.0.0.1:4317/mcp` with `Authorization: Bearer <token from ~/.motion-studio/token>`.                                                                                                    |
| Stdio-only MCP client      | Run `pnpm --filter @motion-studio/server mcp`. It bridges stdio to `/mcp` using the token from `~/.motion-studio/token` (or `MOTION_STUDIO_MCP_TOKEN`).                                                     |

`~/.motion-studio/config.json` may hold `{"openai": {"baseURL": "...", "model": "...", "apiKey": "..."}}`. It is ignored
if group or others can read it. Env settings win, and are used only when both the base URL and the model are set.

Agents only **propose** edits. You preview each proposal and apply or reject it in the editor. A proposal made
against an older revision is rejected as stale.

Trust boundary (v1): the server binds to 127.0.0.1, checks Host and Origin, and accepts MCP tokens only at `/mcp`.
Other programs running as your user are trusted, because they can read `~/.motion-studio` anyway. Agent-written TSX
runs only inside a QuickJS WebAssembly sandbox and returns inert data (`docs/decisions.md`, ADR-005).

## Image generation

Motion Studio can generate images (covers, avatars, halftone sources) through any OpenAI-compatible endpoint that serves `POST <baseURL>/images/generations`. It reads the same endpoint settings as the OpenAI-compatible agent: `MOTION_OPENAI_BASE_URL` and `MOTION_OPENAI_API_KEY`, or `~/.motion-studio/config.json` (mode 600). Example base URL: `http://nuc.example.ts.net:8317/v1`.

- Library: **Generate image** takes a prompt and a size (`1024x1024`, `1024x1536`, `1536x1024`, `auto`). The **Image model** picker lists models from `<baseURL>/models` whose id contains `image`, `imagine`, `dall-e`, `flux` or `sd`, and saves the choice as `imageModel` in `config.json`. The key is never sent to the browser.
- HTTP: `POST /api/projects/:id/images/generate` with `{prompt, size, model?, background?}` returns `{asset, revision}` (one undoable `asset.register`). `GET /api/settings/image-models`, `GET/PUT /api/settings`.
- Agents: the `image_generate` tool `{projectId, prompt, size?, model?, name?}` stores the file but does not change the project. It returns the asset and a ready `asset.register` command; the agent puts that command in its `edit_propose` batch before the clips that use the image, and `frame_preview` of the pending proposal shows it.
- Limits: at most 2 generations at once per server, 120 s timeout, URL results are downloaded with a 25 MiB limit. Errors name the cause: no endpoint configured, 401, 429, other 4xx, timeout.

## Licenses

- **Remotion** is not MIT. It uses the [Remotion License](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md): free for individuals and for companies with up to 3 people. Larger teams need a company license.
- Ideas were borrowed, but no code was copied, from OpenChatCut, OpenMotion and Concat. Check each project's license before reusing its code.
- `tools/privacy_guard.py` adapts a pattern list from t3-tots (MIT); the notice is in the file.
- QuickJS (quickjs-emscripten) is MIT.
