#!/usr/bin/env python3
"""Tests for code_budget: units/raw_units semantics, ensure_hook, and the
gate CLI e2e (pass, reject, exit 2, raw fallback, file filters).

Run: python3 test/code_budget_test.py
"""

import io
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import code_budget as cb

passed = 0
failed = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global passed, failed
    if cond:
        passed += 1
        print(f"  ✅ {name}")
    else:
        failed += 1
        print(f"  ❌ {name} {detail}")


# ── units: statement counting ──────────────────────────────────────────
check("one statement", cb.units(b"x = 1\n") == 1)
check("two statements on one line", cb.units(b"a(); b()\n") == 2)
check("if/elif/else: elif is a nested If and counts", cb.units(b"if a:\n    b()\nelif c:\n    d()\nelse:\n    e()\n") == 5)
check("while", cb.units(b"while a:\n    b()\n") == 2)
check("for", cb.units(b"for i in xs:\n    b()\n") == 2)
check("try/except/else/finally", cb.units(b"try:\n    a()\nexcept E:\n    b()\nelse:\n    c()\nfinally:\n    d()\n") == 5)
check("with two contexts is one statement", cb.units(b"with open(f) as a, open(g) as b:\n    c()\n") == 2)
check("class with two methods", cb.units(b"class C:\n    def m(self):\n        pass\n    def n(self):\n        pass\n") == 5)
check("comprehension is one statement", cb.units(b"xs = [f(i) for i in ys if i]\n") == 1)
check("lambda is one statement", cb.units(b"f = lambda a, b: a if a > b else b\n") == 1)
check("dict literal does not add units", cb.units(b"d = {'a': 1, 'b': 2, 'c': 3}\n") == 1)
check("match/case", cb.units(b"match x:\n    case 1:\n        a()\n    case _:\n        b()\n") == 3)
check("decorator and defaults add nothing", cb.units(b"@dec(arg=1)\ndef f(a=1, b=2):\n    return a\n") == 2)
check("empty file", cb.units(b"") == 0)
check("comments only", cb.units(b"# just a comment\n") == 0)

# ── units: docstrings are Python's comments — free ─────────────────────
check("function docstring is free", cb.units(b'def f():\n    """docs"""\n    pass\n') == 2)
check("module docstring is free", cb.units(b'"""mod"""\nx = 1\n') == 1)
check("class docstring is free", cb.units(b'class C:\n    """docs"""\n    pass\n') == 2)
check("orphan string expression still costs", cb.units(b'x = 1\n"orphan"\n') == 2)
check("non-string Expr is not a docstring", cb.units(b"def f():\n    1 + 1\n    pass\n") == 3)

# ── units: parse failures and encodings ────────────────────────────────
check("syntax error is None", cb.units(b"if") is None)
check("unclosed paren is None", cb.units(b"x = (\n") is None)
check("null bytes are None", cb.units(b"x = 1\n\x00\n") is None)
check("PEP 263 coding declaration", cb.units("# -*- coding: utf-8 -*-\nx = 'sé'\n".encode("utf8")) == 1)
check("python2 syntax is None", cb.units(b"print 'hi'\n") is None)

# ── raw_units fallback ─────────────────────────────────────────────────
check("raw: non-blank non-comment lines", cb.raw_units(b"# c\n\nx = 1\n") == 1)
check("raw: indented comment is a comment", cb.raw_units(b"    # c\nx = 1\n") == 1)
check("raw: whitespace-only line is blank", cb.raw_units(b"   \nx = 1\n") == 1)
check("raw: empty", cb.raw_units(b"") == 0)

# ── ensure_hook ────────────────────────────────────────────────────────
def repo() -> str:
    td = tempfile.mkdtemp(prefix="cb-repo-")
    subprocess.run(["git", "init", "-q"], cwd=td, check=True)
    subprocess.run(["git", "config", "user.email", "t@t"], cwd=td, check=True)
    subprocess.run(["git", "config", "user.name", "t"], cwd=td, check=True)
    return td


td = repo()
cb.ensure_hook(td)
hk = Path(td) / ".githooks" / "pre-commit"
check(
    "ensure_hook creates .githooks/pre-commit and sets core.hooksPath",
    hk.exists()
    and "code-budget-py" in hk.read_text()
    and subprocess.run(["git", "config", "core.hooksPath"], cwd=td, capture_output=True, text=True).stdout.strip()
    == ".githooks",
)
cb.ensure_hook(td)
check("ensure_hook is idempotent", hk.read_text().count("code-budget-py") == 1)
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
(Path(td) / ".githooks").mkdir()
(Path(td) / ".githooks" / "pre-commit").write_text("#!/bin/sh\necho hi\n")
cb.ensure_hook(td)
hk = (Path(td) / ".githooks" / "pre-commit").read_text()
check("ensure_hook appends the gate line to an existing hook", "echo hi" in hk and "code-budget-py" in hk)
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
subprocess.run(["git", "config", "core.hooksPath", ".customhooks"], cwd=td, check=True)
cb.ensure_hook(td)
check(
    "ensure_hook respects an existing core.hooksPath",
    (Path(td) / ".customhooks" / "pre-commit").exists()
    and subprocess.run(["git", "config", "core.hooksPath"], cwd=td, capture_output=True, text=True).stdout.strip()
    == ".customhooks",
)
subprocess.run(["rm", "-rf", td], check=True)

# ── gate CLI e2e ───────────────────────────────────────────────────────
def write(td: str, p: str, s: str) -> None:
    fp = Path(td, p)
    fp.parent.mkdir(parents=True, exist_ok=True)
    fp.write_text(s)


def commit(td: str, *files: str) -> None:
    for f in files:
        subprocess.run(["git", "add", f], cwd=td, check=True)
    subprocess.run(["git", "commit", "-qm", "x"], cwd=td, check=True)


def stage(td: str, *files: str) -> None:
    for f in files:
        subprocess.run(["git", "add", f], cwd=td, check=True)


def run_gate(td: str):
    """Run the gate in-process in a scratch repo; return (exit code, stderr)."""
    cwd = os.getcwd()
    os.chdir(td)
    buf = io.StringIO()
    old = sys.stderr
    sys.stderr = buf
    try:
        try:
            cb.main()
            code = 0
        except SystemExit as e:
            code = e.code or 0
    finally:
        sys.stderr = old
        os.chdir(cwd)
    return code, buf.getvalue()


# main()'s --selftest branch
old_argv = sys.argv
sys.argv = ["code_budget.py", "--selftest"]
try:
    cb.main()
finally:
    sys.argv = old_argv
check("main --selftest runs the self-check", True)


td = repo()
write(td, "a.py", "x = 1\n")
commit(td, "a.py")
write(td, "a.py", "x = 1\ny = 2\n")
stage(td, "a.py")
code, err = run_gate(td)
check("growth is rejected with exit 1 and the overage", code == 1 and "COMMIT REJECTED: +1" in err, f"exit {code}: {err}")
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
write(td, "a.py", "x = 1\ny = 2\n")
commit(td, "a.py")
write(td, "a.py", "x = 1\n")
stage(td, "a.py")
code, err = run_gate(td)
check("shrink passes", code == 0, f"exit {code}: {err}")
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
write(td, "a.py", "x = 1\n")
commit(td, "a.py")
write(td, "a.py", "x = (\n")
stage(td, "a.py")
code, err = run_gate(td)
check(
    "staged syntax error is rejected with exit 2",
    code == 2 and "parses at HEAD but the staged version fails" in err,
    f"exit {code}: {err}",
)
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
write(td, "a.py", "x = (\n")  # unparseable at HEAD; raw count 1
commit(td, "a.py")
write(td, "a.py", "x = 1")  # parseable; raw count 1 → net 0
stage(td, "a.py")
code, err = run_gate(td)
check(
    "unparseable HEAD falls back to raw counting with a warning",
    code == 0 and "WARNING" in err and "raw counting" in err,
    f"exit {code}: {err}",
)
subprocess.run(["rm", "-rf", td], check=True)

td = repo()
write(td, "a.py", "x = 1\n")
commit(td, "a.py")
write(td, "test/x.py", "x = 1\ny = 2\nz = 3\n")
write(td, "generated/y.py", "x = 1\ny = 2\n")
write(td, "notes.md", "not code")
write(td, "a.js", "const a = 1;\nconst b = 2;\n")
stage(td, "test/x.py", "generated/y.py", "notes.md", "a.js")
code, err = run_gate(td)
check("test/, generated/, and non-Python files are excluded", code == 0, f"exit {code}: {err}")
subprocess.run(["rm", "-rf", td], check=True)

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
