"""Tests for tools/privacy_guard.py. Run: python3 -m unittest discover -s tools/tests

Private-looking values are built at runtime (joined from pieces) so this file passes the guard itself.
The terms here are made up; the real list never leaves the Mac.
"""
import contextlib
import hashlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import privacy_guard as pg  # noqa: E402

SALT = "test-salt-" + "0123456789abcdef"
TERMS = ["Zephyrine Foods", "Quokkasoft", "Brindle@42"]
AT = "@"


def j(*parts):
    return "".join(parts)


class GuardCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name).resolve()
        self.repo = root / "repo"
        self.config = root / "config"
        (self.repo / "rules").mkdir(parents=True)
        self.config.mkdir()
        self.patches = [
            mock.patch.object(pg, "ROOT", self.repo),
            mock.patch.object(pg, "HASHES", self.repo / "rules" / "privacy-terms.hashes"),
            mock.patch.object(pg, "ALLOW", self.repo / "rules" / "privacy-allow.txt"),
            mock.patch.object(pg, "SALT_FILE", self.config / "privacy-salt"),
            mock.patch.object(pg, "TERMS_FILE", self.config / "privacy-terms.txt"),
            mock.patch.dict(os.environ, {pg.SALT_ENV: "", "CI": ""}),
        ]
        for p in self.patches:
            p.start()
        self.write_private(pg.SALT_FILE, SALT)
        self.write_private(pg.TERMS_FILE, "# comment\n" + "\n".join(TERMS) + "\n")
        self.run_guard("hash")
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.email", j("t", AT, "example.com"))
        self.git("config", "user.name", "t")

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    @staticmethod
    def write_private(path, text):
        path.write_text(text, encoding="utf-8")
        path.chmod(0o600)

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True)

    def run_guard(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = pg.main(list(argv))
        return code, out.getvalue() + err.getvalue()

    def scan_text(self, text, path="notes/a.md"):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        return self.run_guard("scan", str(target))


class NormaliseTest(unittest.TestCase):
    def test_folds_case_width_accents_invisibles_and_punctuation(self):
        self.assertEqual(pg.normalise("Ｚéphyríne\u200b-Foods!"), "zephyrine foods")
        self.assertEqual(pg.normalise("ZephyrineFoods"), "zephyrine foods")
        self.assertEqual(pg.normalise("STRASSE  straße"), "strasse strasse")


class TermTest(GuardCase):
    def test_finds_plain_split_accented_punctuated_and_spelled_out_forms(self):
        for text in ("we met Zephyrine Foods today", "ZEPHYRINE-FOODS", "zéphyrïne   foods", "ZephyrineFoods",
                     "zephyrinefoods", "Zephyrine\nFoods", "Q.U.O.K.K.A.S.O.F.T", "q u o k k a s o f t ok",
                     "quokka_soft".replace("_", ""), "Brindle 42", "brindle@42", "Ｑｕｏｋｋａｓｏｆｔ",
                     "Quo\u200bkkasoft"):
            code, out = self.scan_text(text)
            self.assertEqual(code, 1, text)
            self.assertIn("term: private term", out)

    def test_ignores_partial_words(self):
        for text in ("Foods and more foods", "zephyr", "quokka software", "brindle 421"):
            code, out = self.scan_text(text)
            self.assertEqual(code, 0, (text, out))

    def test_never_prints_the_value(self):
        code, out = self.scan_text("Zephyrine Foods sent " + j("ana", AT, "gmail.com"))
        self.assertEqual(code, 1)
        self.assertNotIn("zephyrine", out.lower())
        self.assertNotIn("ana", out)
        self.assertIn("notes/a.md:1: pattern: email", out)


class FailClosedTest(GuardCase):
    def test_missing_hashes(self):
        pg.HASHES.unlink()
        self.assertEqual(self.scan_text("hi")[0], 2)

    def test_hashes_without_terms(self):
        pg.HASHES.write_text("check abc\n")
        self.assertEqual(self.scan_text("hi")[0], 2)

    def test_missing_salt(self):
        pg.SALT_FILE.unlink()
        self.assertEqual(self.scan_text("hi")[0], 2)

    def test_wrong_salt(self):
        with mock.patch.dict(os.environ, {pg.SALT_ENV: "another-salt", "CI": "true"}):
            code, out = self.scan_text("hi")
        self.assertEqual(code, 2)
        self.assertIn("salt does not match", out)

    def test_ci_needs_only_salt_and_hashes(self):
        pg.TERMS_FILE.unlink()
        with mock.patch.dict(os.environ, {pg.SALT_ENV: SALT, "CI": "true"}):
            self.assertEqual(self.scan_text("hi")[0], 0)
            self.assertEqual(self.scan_text("Quokkasoft")[0], 1)

    def test_mac_needs_the_plaintext_list(self):
        pg.TERMS_FILE.unlink()
        code, out = self.scan_text("hi")
        self.assertEqual(code, 2)
        self.assertIn("plaintext term list", out)

    def test_stale_hashes_after_adding_a_term(self):
        self.write_private(pg.TERMS_FILE, "\n".join([*TERMS, "Newterm"]))
        code, out = self.scan_text("hi")
        self.assertEqual(code, 2)
        self.assertIn("not hashed yet", out)

    def test_loose_file_mode(self):
        pg.SALT_FILE.chmod(0o644)
        self.assertEqual(self.scan_text("hi")[0], 2)

    def test_terms_longer_than_three_words(self):
        self.write_private(pg.TERMS_FILE, "one two three four\n")
        self.assertEqual(self.run_guard("hash")[0], 2)


class PatternTest(GuardCase):
    HITS = {
        "email": j("juan.dela.cruz", AT, "gmail.com"),
        "tailnet name": j("nuc.tail1a2b3c", ".ts", ".net"),
        "tailnet ip": j("100.", "119.", "4.81"),
        "phone": j("+63 9", "17 555 1234"),
        "card number": j("4111 1111 ", "1111 1111"),
        "gov or school id": j("2019", "-12345"),
        "student no": j("Student No: ", "A2019", "-0042"),
        "money": j("₱", "12,500"),
        "bank or e-wallet": j("GCash 09", "17 555 1234 5"),
        "home folder": j("/Users/", "juan/notes"),
        "computer name": j("Juans-", "MacBook-Pro"),
        "secret key": j("gh", "p_", "a" * 30),
    }
    CLEAN = [j("you", AT, "example.com"), j("a", AT, "fake.test"), j("gelly-brief", AT, "morning.service"), j("noreply", AT, "anthropic.com"),
             "nuc.example.ts.net", "nuc.<tailnet>.ts.net", j("100.", "64.0.2"), "100.128.0.1", "$1 and $2",
             "cost_php_month: 0", "2026-12-20", j("/Users/", "REPLACE_ME/x"), "*" + j("/home/", "projects"),
             "1700000000000", j("4111 1111 ", "1111 1112"), "student ID shapes"]

    def test_each_pattern_hits(self):
        for kind, value in self.HITS.items():
            code, out = self.scan_text(f"x {value} y")
            self.assertEqual(code, 1, kind)
            self.assertIn(f"pattern: {kind if kind != 'student no' else 'gov or school id'}", out)
            self.assertNotIn(value, out)

    def test_placeholders_pass(self):
        for value in self.CLEAN:
            code, out = self.scan_text(f"x {value} y")
            self.assertEqual(code, 0, (value, out))

    def test_money_is_fine_in_fixtures_but_keys_never_are(self):
        self.assertEqual(self.scan_text(self.HITS["money"], "app/fixtures/plans.yaml")[0], 0)
        # This repo has no fixture exemption for secrets (a test path must not hide a real key).
        self.assertEqual(self.scan_text(self.HITS["secret key"], "collector/tests/t.py")[0], 1)
        self.assertEqual(self.scan_text(self.HITS["secret key"], "tests/acceptance/m6/fixtures/x.mjs")[0], 1)
        self.assertEqual(self.scan_text(self.HITS["email"], "collector/tests/t.py")[0], 1)

    def test_bytecode_is_flagged_by_path(self):
        for path in ("tools/__pycache__/x.cpython-315.pyc", "a/b.pyc", "lib/native.so"):
            code, out = self.scan_text("x", path)
            self.assertEqual(code, 1, (path, out))

    def test_allow_entry_covers_one_value_in_one_file(self):
        value = self.HITS["phone"]
        pg.ALLOW.write_text(f"notes/a.md phone {hashlib.sha256(value.encode()).hexdigest()}\n")
        self.assertEqual(self.scan_text(value)[0], 0)
        self.assertEqual(self.scan_text(value, "notes/b.md")[0], 1)
        self.assertEqual(self.scan_text(j("+63 9", "17 555 0000"))[0], 1)


class PathAndGitTest(GuardCase):
    def commit(self, path, data):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        self.git("add", path)
        self.git("commit", "-q", "-m", f"add {path}")

    def test_tree_flags_images_outside_icons_unless_allowed(self):
        png = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
        self.commit("apps/web/public/icons/i.png", png)
        self.commit("docs/shot.png", png)
        code, out = self.run_guard("scan", "--tree")
        self.assertEqual(code, 1)
        self.assertIn("docs/shot.png: path: image", out)
        self.assertNotIn("i.png", out)
        pg.ALLOW.write_text(f"docs/shot.png image {hashlib.sha256(png).hexdigest()}\n")
        self.assertEqual(self.run_guard("scan", "--tree")[0], 0)
        self.commit("docs/shot.png", png + b"changed")
        self.assertEqual(self.run_guard("scan", "--tree")[0], 1)

    def test_tree_flags_private_file_types(self):
        self.commit("notes/2026 Diary.md", b"x")
        self.commit("export/contacts.vcf", b"x")
        self.commit("app/fixtures/usage.csv", b"a,b")
        code, out = self.run_guard("scan", "--tree")
        self.assertIn("notes/2026 Diary.md: path: diary or journal", out)
        self.assertIn("export/contacts.vcf: path: personal file type", out)
        self.assertNotIn("usage.csv", out)

    def test_commits_scan_added_lines_messages_and_images(self):
        self.commit("README.md", b"hello\n")
        base = subprocess.run(["git", "rev-parse", "HEAD"], cwd=self.repo, capture_output=True, text=True).stdout.strip()
        self.commit("src/a.ts", b"ok\nconst repo = 'quokkasoft';\n")
        self.commit("src/a.ts", b"ok\n")  # removed again: still in history, still flagged
        self.commit("docs/x.webp", b"RIFF\0\0\0\0WEBP")
        (self.repo / "b.txt").write_text("x\n")
        self.git("add", "b.txt")
        self.git("commit", "-q", "-m", "Mention Zephyrine Foods")
        code, out = self.run_guard("scan", "--commits", f"{base}..HEAD")
        self.assertEqual(code, 1)
        self.assertRegex(out, r"commit \w+ src/a\.ts:2: term")
        self.assertRegex(out, r"commit \w+ docs/x\.webp: path: image")
        self.assertRegex(out, r"commit \w+ message:1: term")
        self.assertEqual(self.run_guard("scan", "--tree")[0], 1)  # the webp is still there

    def head(self):
        return subprocess.run(["git", "rev-parse", "HEAD"], cwd=self.repo, capture_output=True, text=True).stdout.strip()

    def test_commits_scan_merge_commits(self):
        self.commit("README.md", b"hello\n")
        base = self.head()
        self.git("checkout", "-q", "-b", "side")
        self.commit("side.txt", b"side\n")
        self.git("checkout", "-q", "main")
        self.commit("main.txt", b"main\n")
        self.git("merge", "-q", "--no-ff", "--no-commit", "side")
        (self.repo / "main.txt").write_text("main\nslipped in: Quokkasoft\n")  # evil merge: only in the merge
        self.git("add", "main.txt")
        self.git("commit", "-q", "-m", "Merge side into main for Zephyrine Foods")
        code, out = self.run_guard("scan", "--commits", f"{base}..HEAD")
        self.assertEqual(code, 1)
        self.assertRegex(out, r"commit \w+ main\.txt:2: term")
        self.assertRegex(out, r"commit \w+ message:1: term")
        self.assertNotIn("side.txt", out)

    def test_allow_diff_flags_new_entries_only(self):
        entry = "docs/a.png image " + "a" * 64 + "\n"
        self.commit("README.md", b"x\n")
        no_file = self.head()
        self.commit("rules/privacy-allow.txt", b"# header\n")
        empty = self.head()
        self.assertEqual(self.run_guard("allow-diff", empty)[0], 0)
        pg.ALLOW.write_text("# header\n" + entry)
        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true", "GITHUB_STEP_SUMMARY": str(self.repo / "summary.md")}):
            code, out = self.run_guard("allow-diff", empty)
        self.assertEqual(code, 1)
        self.assertIn("::error file=rules/privacy-allow.txt,title=High-risk PR", out)
        self.assertIn("docs/a.png (image)", out)
        self.assertNotIn("a" * 64, out)
        self.assertIn("need Julian", (self.repo / "summary.md").read_text())
        self.assertEqual(self.run_guard("allow-diff", no_file)[0], 1)  # file new since base: every entry counts
        self.commit("rules/privacy-allow.txt", ("# header\n" + entry).encode())
        with_entry = self.head()
        pg.ALLOW.write_text("# header, entry removed\n")
        self.assertEqual(self.run_guard("allow-diff", with_entry)[0], 0)  # removing entries is fine
        pg.ALLOW.write_text("# header\n" + entry.replace("a" * 64, "b" * 64))
        self.assertEqual(self.run_guard("allow-diff", with_entry)[0], 1)  # a changed hash is a new entry
        self.assertEqual(self.run_guard("allow-diff", "0" * 40)[0], 2)  # unknown base fails closed

    def test_pr_text_from_env(self):
        with mock.patch.dict(os.environ, {"PR_BODY": "Fixes the Quokkasoft importer"}):
            code, out = self.run_guard("scan", "--text-env", "PR_BODY")
        self.assertEqual(code, 1)
        self.assertIn("PR_BODY:1: term", out)


if __name__ == "__main__":
    unittest.main()
