# Rules for agents working on Motion Studio

Every agent (Codex, Claude Code, any other) reads this before editing. The root `AGENTS.md` and `CLAUDE.md` point here.

## R1. Commands only

- Every change to a project document goes through a `Command` from `@motion-studio/core`, applied by the single writer (`commit` in `packages/core/src/writer.ts`, called only by the server).
- The UI, the inspector, the chat, MCP tools and tests all use the same commands. No direct state mutation: no editing `project.json`, no `store.setState` of project fields, no ad-hoc patches.
- A new kind of edit means a new `Command` variant with a Zod schema, a reducer case, an inverse (through the history) and tests.

## R2. Frame-driven animation only

- Every animation is a pure function of the frame: `useCurrentFrame()` in trusted components, or the `frame` input in generated scenes.
- Never use timers, `requestAnimationFrame` for content, CSS animations or transitions, `Date`, or unseeded `Math.random` in anything that renders a frame. Export must match the preview frame for frame.

## R3. Generated code is untrusted

- Agent-written TSX never runs in the editor realm, the server, or the export page realm. It runs only inside the QuickJS sandbox (`packages/sandbox`) and returns an inert element tree that trusted code validates.
- Do not add an escape hatch: no `eval`, `new Function`, `vm`, dynamic `import()` of agent code, or "trusted mode" flag.

## R4. Secrets and personal data never enter git

- No API keys, tokens, base URLs of private hosts, tailnet names or IPs, emails, home folder paths or personal data in code, tests, fixtures, docs, commit messages or PR text.
- Endpoint settings come from env (`MOTION_OPENAI_BASE_URL`, `MOTION_OPENAI_API_KEY`, `MOTION_OPENAI_MODEL`) or `~/.motion-studio/config.json`. Use placeholders such as `http://nuc.example.ts.net:8317/v1` in docs.
- `tools/privacy_guard.py` and gitleaks run in CI. Do not allowlist a real value; tell the lead.

## R5. Lanes, locked tests and evidence

- Edit only the files your lane owns (see `SPEC.md`, section Lanes). For a shared file (root config, lockfile, `package.json` outside your package), say so in the PR.
- Never edit locked acceptance tests under `tests/acceptance/`. You may append your milestone to `tests/acceptance/enabled.json` when its tests pass. A PR that edits a locked test to make it pass is reverted.
- UI PRs attach Playwright screenshots from the sample projects, desktop and 9:16.
- PR body starts with `Writer: <model>`. A different model family reviews it. Merge needs green checks and an accepted review.

## Commands

```sh
pnpm install
pnpm dev                 # server on 127.0.0.1:4317, web on 127.0.0.1:5173
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm test:acceptance     # locked acceptance tests for enabled milestones
python3 tools/privacy_guard.py scan --tree
```
