Writer: <model>
Lane: <lane letter and name>
Milestone: <M1-M8>

## What and why

<one paragraph; link the SPEC.md section>

## Evidence

<!-- UI PRs: Playwright screenshots from the sample projects, desktop (1440x900) and 9:16, pushed to the
     `evidence` branch under evidence/pr-<n>/ and linked here. Non-UI PRs: the test command and its output. -->

- Commands run and their results:
- Screenshots (desktop, 9:16):

## Checklist

- [ ] I touched only the files my lane owns (or the PR says which shared file I need and why).
- [ ] I did not edit any locked acceptance test under `tests/acceptance/` (only `tests/acceptance/enabled.json`, append-only).
- [ ] `pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass locally.
- [ ] Every state change goes through a `Command`; no direct mutation of the project document.
- [ ] Animation is driven by the frame (`useCurrentFrame` or the frame input), never by timers, CSS animations or `Date`.
- [ ] No keys, tokens, personal data, real hostnames or tailnet addresses (the privacy guard passes).
- [ ] Review by a different model family: verdict accepted, rejected or outstanding (posted as a PR comment).
