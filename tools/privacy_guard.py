#!/usr/bin/env python3
"""Privacy guard: block personal data before it reaches git. How to use it and add a term: rules/privacy.md.

  python3 tools/privacy_guard.py scan --tree                    every tracked file
  python3 tools/privacy_guard.py scan --staged                  added lines in the index (pre-commit)
  python3 tools/privacy_guard.py scan --commits BASE..HEAD      added lines, paths and messages of each commit
  python3 tools/privacy_guard.py scan --text-env PR_TITLE       text held in an environment variable
  python3 tools/privacy_guard.py scan FILE...                   given files
  python3 tools/privacy_guard.py allow-diff BASE                fail if rules/privacy-allow.txt gained entries since BASE
  python3 tools/privacy_guard.py init                           Mac only: create the salt and the empty term list
  python3 tools/privacy_guard.py hash                           Mac only: rewrite rules/privacy-terms.hashes

Layers: path (file names and images), pattern (regexes), term (salted hashes of private words).
Output names the path, line, layer, kind and fix. It never prints the matched value.
Exit 0 clean, 1 findings, 2 the guard cannot run (missing salt, hashes or term list): it fails closed.

The pattern list is adapted from t3-tots scripts/scan-private.py:
  MIT License. Copyright (c) 2026 Deepusleepy.
  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
  documentation files (the "Software"), to deal in the Software without restriction, including without limitation
  the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
  permit persons to whom the Software is furnished to do so, subject to the following conditions: The above
  copyright notice and this permission notice shall be included in all copies or substantial portions of the
  Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
  LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT
  SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
  OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
  DEALINGS IN THE SOFTWARE.
"""
import argparse
import hashlib
import os
import re
import secrets
import stat
import subprocess
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HASHES = ROOT / "rules" / "privacy-terms.hashes"
ALLOW = ROOT / "rules" / "privacy-allow.txt"
CONFIG = Path(os.environ.get("PRIVACY_GUARD_HOME") or Path.home() / ".config" / "gelly")
SALT_FILE = CONFIG / "privacy-salt"
TERMS_FILE = CONFIG / "privacy-terms.txt"
SALT_ENV = "PRIVACY_GUARD_SALT"
CHECK_LABEL = "privacy-guard salt check v1"
MAX_GRAM = 3


class GuardError(Exception):
    """The guard cannot run safely. Exit 2."""


# ---------- normalisation and term hashing ----------

def normalise(text):
    """NFKC, accents and invisible characters removed, camelCase split, casefold, punctuation to spaces."""
    text = unicodedata.normalize("NFKC", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Cf")  # zero-width joiners and friends
    text = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text)
    text = unicodedata.normalize("NFKD", text.casefold())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = unicodedata.normalize("NFKC", text)
    return " ".join("".join(c if c.isalnum() else " " for c in text).split())


def digest(salt, value):
    return hashlib.blake2b(value.encode("utf-8"), key=salt, digest_size=16).hexdigest()


def term_hashes(salt, term):
    words = normalise(term).split()
    if not words:
        return set()
    if len(words) > MAX_GRAM:
        raise GuardError(f"a term has more than {MAX_GRAM} words after normalising; split it")
    return {digest(salt, " ".join(words)), digest(salt, "".join(words))}


def term_hits(salt, hashes, tokens):
    """tokens: [(word, line)]. Yields lines where a 1- to 3-gram, its joined form, or a run of single
    letters (A.C.M.E, a c m e) hashes to a listed term."""
    words = [w for w, _ in tokens]
    for i in range(len(words)):
        for n in range(1, MAX_GRAM + 1):
            gram = words[i:i + n]
            if len(gram) < n:
                break
            if digest(salt, " ".join(gram)) in hashes or (n > 1 and digest(salt, "".join(gram)) in hashes):
                yield tokens[i][1]
                break
    i = 0
    while i < len(words):
        j = i
        while j < len(words) and len(words[j]) == 1:
            j += 1
        if j - i >= 2:
            for a in range(i, j):
                for b in range(a + 2, min(j, a + 24) + 1):
                    if digest(salt, "".join(words[a:b])) in hashes:
                        yield tokens[a][1]
        i = max(j, i + 1)


def read_private(path):
    """Read a Mac-only file that must be mode 600 or stricter."""
    if not path.is_file():
        return None
    if stat.S_IMODE(path.stat().st_mode) & 0o077:
        raise GuardError(f"{path} must be mode 600 (chmod 600 {path})")
    return path.read_text(encoding="utf-8")


def load_salt():
    value = os.environ.get(SALT_ENV) or read_private(SALT_FILE)
    if not value or not value.strip():
        raise GuardError(f"no salt: set {SALT_ENV} (Actions secret) or create {SALT_FILE} with `init`")
    salt = value.strip().encode("utf-8")
    if len(salt) > 64:
        salt = hashlib.blake2b(salt, digest_size=64).digest()
    return salt


def load_terms():
    text = read_private(TERMS_FILE)
    if text is None:
        return None
    return [line.strip() for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]


def load_hashes(salt, in_ci):
    """Read the committed hashes. Fails closed when they are missing, empty, made with another salt or, on the
    Mac, older than the plaintext list."""
    if not HASHES.is_file():
        raise GuardError(f"{HASHES.relative_to(ROOT)} is missing")
    check, hashes = None, set()
    for line in HASHES.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("check "):
            check = line.split()[1]
        elif re.fullmatch(r"[0-9a-f]{32}", line):
            hashes.add(line)
    if not hashes:
        raise GuardError(f"{HASHES.relative_to(ROOT)} has no term hashes")
    if check != digest(salt, CHECK_LABEL):
        raise GuardError(f"the salt does not match {HASHES.relative_to(ROOT)} (wrong {SALT_ENV}?)")
    if not in_ci:
        terms = load_terms()
        if terms is None:
            raise GuardError(f"the plaintext term list {TERMS_FILE} is missing (see rules/privacy.md)")
        stale = sum(1 for t in terms if not term_hashes(salt, t) <= hashes)
        if stale:
            raise GuardError(f"{stale} term(s) in {TERMS_FILE} are not hashed yet: run `python3 tools/privacy_guard.py hash`")
    return hashes


# ---------- patterns (adapted from t3-tots scan-private.py) ----------

SECRET_KEYS = (r"sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_[a-z]+_[A-Za-z0-9_]{16,}|whsec_[A-Za-z0-9+/=_-]{20,}"
               r"|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abposr]-[A-Za-z0-9-]{10,}"
               r"|xapp-[A-Za-z0-9-]{10,}|npm_[A-Za-z0-9]{30,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}"
               r"|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|https://hooks\.slack\.com/services/[A-Za-z0-9/]+"
               r"|https://(?:ptb\.|canary\.)?discord(?:app)?\.com/api/webhooks/\d+/[\w-]+")
HOME_VAR = r"(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%|\$env:USERPROFILE)"
CGNAT = r"100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}"


def luhn(match):
    digits = [int(c) for c in re.sub(r"\D", "", match)]
    total = sum(d if i % 2 == 0 else (d * 2 - 9 if d > 4 else d * 2) for i, d in enumerate(reversed(digits)))
    return total % 10 == 0


# (kind, regex, allow regex for the whole match or None, extra test or None, fixtures exempt, fix)
PATTERNS = [
    ("email", r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
     r"(?i)[A-Za-z0-9._%+-]+@(?:(?:[a-z0-9-]+\.)*example(?:\.[a-z]+)*|[a-z0-9.-]+\.(?:test|invalid|localhost|example)"
     r"|users\.noreply\.github\.com)|git@github\.com|no-?reply@[\w.-]+|[\w.-]+@[\w.-]+\.(?:service|timer|socket|target|mount|path)",
     None, False, "use an @example.com address, or read the real one from env or config"),
    ("tailnet name", r"\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.ts\.net\b", r"(?i)(?:[\w-]+\.)*example\.ts\.net", None, False,
     "write nuc.example.ts.net or <tailnet>.ts.net"),
    ("tailnet ip", r"(?<![\d.])" + CGNAT + r"(?![\d.])", r"100\.64\.0\.\d{1,3}|100\.100\.100\.100", None, False,
     "use a placeholder in 100.64.0.0/24, or read the address from env"),
    ("phone", r"(?<![\d+])(?:\+?63[ -]?|0)9\d{2}[ -]?\d{3}[ -]?\d{4}(?!\d)", None, None, False,
     "remove the number; use a clearly fake one only in fixtures"),
    ("card number", r"(?<![\d-])(?:[3-6]\d{3}[ -]?\d{4}[ -]?\d{4}[ -]?\d{3,4}|3[47]\d{2}[ -]?\d{6}[ -]?\d{5})(?![\d-])",
     None, luhn, False, "remove the card number"),
    ("gov or school id", r"(?<![\w-])(?:\d{2}-\d{7}-\d|\d{2}-\d{9}-\d|\d{4}-\d{7}-\d|\d{3}-\d{3}-\d{3}(?:-\d{3,5})?"
     r"|\d{4}-\d{4}-\d{4}(?:-\d{4})?|\d{3}-\d{2}-\d{4}|20\d{2}-\d{5,6})(?![\w-])"
     r"|(?i:\b(?:student|employee|tin|sss|philhealth|pag-?ibig|umid|passport|license)\s*(?:no\.?|number|id|#)"
     r"\s*[:#]?\s*(?=[A-Z0-9-]{6,})[A-Z0-9-]*\d[A-Z0-9-]*)",
     None, None, False, "remove the ID"),
    ("money", r"(?:₱|\bPHP ?|\bPhp ?|\bUSD ?)\d[\d,]*(?:\.\d{1,2})?|\$\s?\d{1,3}(?:,\d{3})+(?:\.\d{2})?"
     r"|\$\s?\d+\.\d{2}\b|\$\d{3,}\b|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:pesos?|PHP|php)\b"
     r"|\bcost_\w+[\"']?\s*[:=]\s*[\"']?[1-9]",
     None, None, True, "keep amounts in fixtures/ or tests/ with fake round numbers, or use 0 as a placeholder"),
    ("bank or e-wallet", r"(?i)\b(?:acct|account\s*(?:no|number|#)|iban|bpi|bdo|metrobank|unionbank|landbank|gcash|maya"
     r"|paymaya)\b[^\d\n]{0,20}\d[\d -]{7,}\d", None, None, True, "remove the account number"),
    ("home folder", r"(?i)(?<![\w*.-])/(?:Users|home)/[A-Za-z][A-Za-z0-9._-]*|[A-Za-z]:(?:\\{1,2}|/)Users(?:\\{1,2}|/)[A-Za-z][A-Za-z0-9._-]*",
     r"(?i)/(?:Users|home)/(?:you|me|name|user|REPLACE_ME|Shared|linuxbrew|runner)|[A-Za-z]:(?:\\{1,2}|/)Users(?:\\{1,2}|/)(?:you|me|name|user|Public)",
     None, False, "use ~ or a placeholder such as /Users/REPLACE_ME"),
    ("computer name", r"\b[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*-(?:MacBook|Mac-mini|iMac|Mac-Studio|Mac-Pro)[A-Za-z0-9-]*"
     r"|\bMac(?:Book|mini|Studio)-?(?:Pro|Air)?-?\d*\.local\b|\b(?i:DESKTOP|LAPTOP)-(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{5,15}\b",
     None, None, False, "remove the computer name"),
    # No fixture exemption for secrets in this repo: tests use obviously fake tokens that match no key pattern.
    ("secret key", SECRET_KEYS, None, None, False, "remove the secret and rotate it"),
]
PATTERNS = [(k, re.compile(rx), re.compile(allow) if allow else None, extra, fx, fix)
            for k, rx, allow, extra, fx, fix in PATTERNS]

IMAGE = re.compile(r"(?i)\.(?:png|jpe?g|webp|gif|heic|heif|bmp|tiff?|avif)$")
# Images can hold personal data no text scanner reads. Only app icons and fixture-generated evidence
# (the orphan `evidence` branch, laid out as evidence/pr-<n>/) may hold them.
IMAGE_OK_DIRS = ("apps/web/public/icons/", "evidence/")
PATH_RULES = [
    ("diary or journal", re.compile(r"(?i)diary|journal|\.obsidian(?:/|$)|(?:^|/)MEMORY\.local\.md$"), False),
    ("personal file type", re.compile(r"(?i)\.(?:ics|vcf|eml|mbox|pdf)$"), False),
    ("data export", re.compile(r"(?i)\.(?:csv|xlsx|jsonl)$"), True),
    # Bytecode and other build output embed absolute paths, and binary files skip the text scan.
    ("compiled output", re.compile(r"(?i)(?:^|/)__pycache__/|\.py[cod]$|\.(?:class|o|so|dylib|dll|exe)$"), False),
]
FIXTURE_PATH = re.compile(r"(?:^|/)(?:fixtures|tests?)(?:/|$)|(?:^|/)test_[^/]*$|\.test\.[a-z]+$")
SKIP_TEXT = {"rules/privacy-terms.hashes"}


def is_fixture(path):
    return bool(FIXTURE_PATH.search(path))


def sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode("utf-8")).hexdigest()


def parse_allow(text):
    """rules/privacy-allow.txt: `<path> <kind> <sha256>` per line. The hash is of the matched value, the image
    bytes, or the path for path findings. An entry allows that one value in that one file only."""
    allow = set()
    for line in text.splitlines():
        parts = line.split("#", 1)[0].split()
        if len(parts) >= 3:
            allow.add((parts[0], " ".join(parts[1:-1]), parts[-1]))
    return allow


def load_allow():
    return parse_allow(ALLOW.read_text(encoding="utf-8")) if ALLOW.is_file() else set()


# ---------- scanning ----------

class Scanner:
    def __init__(self, salt, hashes, allow):
        self.salt, self.hashes, self.allow, self.findings = salt, hashes, allow, []

    def report(self, where, line, layer, kind, fix):
        loc = f"{where}:{line}" if line else where
        self.findings.append(f"{loc}: {layer}: {kind}: {fix}")

    def path(self, where, path, blob=None):
        """Path layer. blob: the file bytes, needed for images."""
        for kind, rx, fixtures_ok in PATH_RULES:
            if rx.search(path) and not (fixtures_ok and is_fixture(path)) and (path, kind, sha(path)) not in self.allow:
                self.report(where, 0, "path", kind, "keep this file out of git (add it to .gitignore)")
        if IMAGE.search(path) and not path.startswith(IMAGE_OK_DIRS):
            if blob is None or (path, "image", sha(blob)) not in self.allow:
                self.report(where, 0, "path", "image", f"images live only in {', '.join(IMAGE_OK_DIRS)}, or add an allow entry for "
                                                       "this exact file to rules/privacy-allow.txt")

    def lines(self, where, path, numbered):
        """numbered: [(line number, text)]. Pattern and term layers."""
        if path in SKIP_TEXT:
            return
        fixture = is_fixture(path)
        tokens = []
        for n, text in numbered:
            for kind, rx, allow, extra, fixtures_ok, fix in PATTERNS:
                if fixtures_ok and fixture:
                    continue
                for m in rx.finditer(text):
                    value = m.group(0)
                    if (allow and allow.fullmatch(value)) or (extra and not extra(value)):
                        continue
                    if (path, kind, sha(value)) in self.allow:
                        continue
                    self.report(where, n, "pattern", kind, fix)
            tokens.extend((w, n) for w in normalise(text).split())
        for n in sorted(set(term_hits(self.salt, self.hashes, tokens))):
            self.report(where, n, "term", "private term",
                        "replace it with a placeholder, or read it from env or config outside the repo")


def git(*args, data=False):
    out = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=False)
    if out.returncode:
        raise GuardError(f"git {args[0]} failed: {out.stderr.decode(errors='replace').strip()}")
    return out.stdout if data else out.stdout.decode("utf-8", "replace")


def is_binary(data):
    return b"\0" in data[:8192]


def scan_file(scanner, path):
    full = ROOT / path
    try:
        data = full.read_bytes()
    except OSError:
        return
    scanner.path(path, path, data)
    if not is_binary(data):
        scanner.lines(path, path, enumerate(data.decode("utf-8", "replace").splitlines(), 1))


def scan_patch(scanner, patch, label, read_blob):
    """Added lines of a unified diff (-U0). read_blob(path) returns the new file bytes, for images."""
    path, added, n = None, [], 0

    def flush():
        if path is not None and added:
            scanner.lines(f"{label}{path}", path, added)

    for raw in patch.splitlines():
        if raw.startswith("+++ "):
            flush()
            added = []
            target = raw[4:]
            path = target[2:] if target.startswith("b/") else None
            if path:
                scanner.path(f"{label}{path}", path, read_blob(path) if IMAGE.search(path) else None)
        elif raw.startswith("Binary files ") and " and b/" in raw:
            p = raw.rsplit(" and b/", 1)[1].rsplit(" differ", 1)[0]
            scanner.path(f"{label}{p}", p, read_blob(p) if IMAGE.search(p) else None)
        elif raw.startswith("@@"):
            m = re.search(r"\+(\d+)", raw)
            n = int(m.group(1)) if m else 0
        elif raw.startswith("+") and path:
            added.append((n, raw[1:]))
            n += 1
    flush()


def scan_commits(scanner, rng):
    """Every commit in the range, merges included. A merge's own content is what --remerge-diff shows: the change
    between git's automatic merge of the parents and the committed result (conflict resolutions and anything slipped
    in). What it brings from its parents is scanned in those parents' commits, which are in the range too."""
    for line in git("rev-list", "--reverse", "--parents", rng).splitlines():
        commit, *parents = line.split()
        short = commit[:9]
        scanner.lines(f"commit {short} message", "<commit message>",
                      enumerate(git("log", "-1", "--format=%B", commit).splitlines(), 1))
        merge = ["--remerge-diff"] if len(parents) > 1 else []
        patch = git("show", "--format=", *merge, "--no-renames", "--no-ext-diff", "-U0", commit)
        scan_patch(scanner, patch, f"commit {short} ", lambda p, c=commit: git("show", f"{c}:{p}", data=True))


def scan_staged(scanner):
    patch = git("diff", "--cached", "--no-renames", "--no-ext-diff", "-U0")
    scan_patch(scanner, patch, "staged ", lambda p: git("show", f":{p}", data=True))


# ---------- commands ----------

def cmd_scan(args):
    salt = load_salt()
    hashes = load_hashes(salt, in_ci=bool(os.environ.get("CI")))
    scanner = Scanner(salt, hashes, load_allow())
    if args.tree:
        for path in git("ls-files", "-z").split("\0"):
            if path:
                scan_file(scanner, path)
    if args.staged:
        scan_staged(scanner)
    for rng in args.commits or []:
        scan_commits(scanner, rng)
    for name in args.text_env or []:
        scanner.lines(name, "<text>", enumerate(os.environ.get(name, "").splitlines(), 1))
    for f in args.files:
        p = Path(f).resolve()
        try:
            rel = p.relative_to(ROOT).as_posix()
        except ValueError:
            rel = f
        scan_file(scanner, rel) if p.is_relative_to(ROOT) else scanner.lines(f, f, enumerate(
            p.read_text(encoding="utf-8", errors="replace").splitlines(), 1))
    for finding in scanner.findings:
        print(finding)
    status = f"FOUND {len(scanner.findings)} problem(s)" if scanner.findings else "clean"
    print(f"privacy guard: {status} ({len(hashes)} term hashes checked)")
    return 1 if scanner.findings else 0


def cmd_allow_diff(args):
    """Allowlist entries that are new since BASE. Each one can hide a real value, so the PR is high-risk and needs
    Julian to check that the value is fake. Exit 1 when there are any."""
    rel = ALLOW.relative_to(ROOT).as_posix()
    try:
        base = parse_allow(git("show", f"{args.base}:{rel}"))
    except GuardError:
        if git("cat-file", "-t", args.base).strip() != "commit":
            raise
        base = set()  # the file does not exist at BASE
    added = sorted(load_allow() - base)
    if not added:
        print(f"privacy allowlist: no new entries in {rel}")
        return 0
    title = "High-risk PR: new privacy allowlist entries need Julian"
    lines = [f"{rel}: new entry for {path} ({kind})" for path, kind, _ in added]
    message = (f"This PR adds {len(added)} entry(ies) to {rel}. Each one lets a matched value through the privacy "
               "guard. Julian must confirm every value is fake before merging.")
    for line in lines:
        print(f"::error file={rel},title={title}::{line}" if os.environ.get("GITHUB_ACTIONS") else line)
    print(message)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"## :warning: {title}\n\n{message}\n\n" + "".join(f"- {line}\n" for line in lines))
    return 1


def cmd_init(_args):
    CONFIG.mkdir(parents=True, exist_ok=True)
    for path, content in ((SALT_FILE, secrets.token_hex(32) + "\n"),
                          (TERMS_FILE, "# One private term per line (1 to 3 words). Never commit this file.\n")):
        if path.exists():
            print(f"{path} already exists, left alone")
            continue
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
        print(f"created {path} (mode 600)")
    print(f"next: add terms to {TERMS_FILE}, run `hash`, and set the Actions secret: "
          f"gh secret set {SALT_ENV} < {SALT_FILE}")
    return 0


def cmd_hash(_args):
    salt = load_salt()
    terms = load_terms()
    if not terms:
        raise GuardError(f"{TERMS_FILE} is missing or empty")
    hashes = set()
    for term in terms:
        hashes |= term_hashes(salt, term)
    HASHES.parent.mkdir(parents=True, exist_ok=True)
    HASHES.write_text("# Salted hashes of private terms (tools/privacy_guard.py). Regenerate with `hash`; "
                      "see rules/privacy.md.\n"
                      f"check {digest(salt, CHECK_LABEL)}\n" + "".join(h + "\n" for h in sorted(hashes)), encoding="utf-8")
    print(f"wrote {len(hashes)} hashes for {len(terms)} terms to {HASHES.relative_to(ROOT)}")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    scan = sub.add_parser("scan")
    scan.add_argument("--tree", action="store_true")
    scan.add_argument("--staged", action="store_true")
    scan.add_argument("--commits", action="append", metavar="BASE..HEAD")
    scan.add_argument("--text-env", action="append", metavar="VAR")
    scan.add_argument("files", nargs="*")
    allow_diff = sub.add_parser("allow-diff")
    allow_diff.add_argument("base", help="base commit of the PR")
    sub.add_parser("init")
    sub.add_parser("hash")
    args = parser.parse_args(argv)
    try:
        return {"scan": cmd_scan, "allow-diff": cmd_allow_diff, "init": cmd_init, "hash": cmd_hash}[args.command](args)
    except GuardError as error:
        print(f"privacy guard cannot run (failing closed): {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
