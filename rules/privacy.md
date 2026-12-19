# Privacy guard

`tools/privacy_guard.py` keeps personal data out of git. CI (`privacy` workflow, `.github/workflows/privacy.yml`)
runs it on every PR: the whole tree, every added line, path and message in the PR's commits (merge commits too:
their messages and what `--remerge-diff` shows they changed beyond git's automatic merge), and the PR title and
body. A finding fails the PR. Output names the path, line, layer and fix, never the value.

| Layer   | Catches                                                                                                                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path    | `*diary*`, `*journal*`, `.obsidian/`, `MEMORY.local.md`, `.ics .vcf .eml .mbox .pdf`; `.csv .xlsx .jsonl` outside fixtures and tests; images anywhere except `apps/web/public/icons/` and the `evidence` branch (`evidence/pr-<n>/`) unless allowlisted |
| pattern | non-example emails, `*.ts.net` names, `100.64.0.0/10` IPs, PH mobiles, Luhn-valid cards, government and student ID shapes, peso and dollar amounts and bank or e-wallet numbers outside fixtures, home folders, Mac computer names, secret keys         |
| term    | private words (client and company names, the owner's handle, the tailnet name, vault folder names), checked as salted hashes                                                                                                                            |

The guard fails closed (exit 2) when the salt or `rules/privacy-terms.hashes` is missing, when the salt does not
match the hashes, and, on the Mac, when the plaintext list is missing or has terms that are not hashed yet.

## Where the secrets live

- Plaintext terms: `~/.config/gelly/privacy-terms.txt` on Julian's Mac, mode 600. Never commit or paste it.
- Salt: `~/.config/gelly/privacy-salt` on the Mac, mode 600, and the `PRIVACY_GUARD_SALT` Actions secret.
- In git: only `rules/privacy-terms.hashes` (keyed BLAKE2b of each normalised term).

Text is normalised before hashing: NFKC, invisible characters and accents removed, camelCase split, casefold,
punctuation to spaces. Each term is 1 to 3 words. The guard checks every 1- to 3-word run of the text, its joined
form, and runs of single letters, so `Acme Labs`, `ACME-LABS`, `AcmeLabs`, `Ácme labs` and `A.C.M.E` all match.

## Add a term (Mac only)

```sh
python3 tools/privacy_guard.py init                 # first time only: creates the salt and the list, mode 600
$EDITOR ~/.config/gelly/privacy-terms.txt           # one term per line, 1 to 3 words
python3 tools/privacy_guard.py hash                 # rewrites rules/privacy-terms.hashes
python3 tools/privacy_guard.py scan --tree          # fix anything it finds before committing
git add rules/privacy-terms.hashes && git commit -m "Update privacy term hashes"
```

The commit message and PR must not name the term. If you create a new salt, run `hash` again and update the secret:
`gh secret set PRIVACY_GUARD_SALT < ~/.config/gelly/privacy-salt`.

## When it finds something

Replace the value with a placeholder (`you@example.com`, `nuc.example.ts.net`, `100.64.0.x`, `/Users/REPLACE_ME`)
or read it from env or config outside the repo. Money belongs only in `fixtures/` or `tests/`, as fake round numbers.
Only fake values may go in `rules/privacy-allow.txt` (format in the file). The allowlist is tier A. The
`privacy-allowlist` check (`allow-diff`) fails any PR that adds or changes an entry, labels it `high-risk`, and
shows a warning: Julian must confirm each value is fake before merging. Removing entries is fine. Do not rewrite history to hide a finding; tell Julian.

Optional pre-commit hook: `printf '#!/bin/sh\nexec python3 tools/privacy_guard.py scan --staged\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit`

## This repo

The salt, the plaintext term list and the hashes are shared with the gelly repo on purpose: one term list covers all
of Julian's repos. The guard reads them from `~/.config/gelly/` (override with `PRIVACY_GUARD_HOME`). The
`PRIVACY_GUARD_SALT` Actions secret on this repo holds the same salt.
