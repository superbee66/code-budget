#!/usr/bin/env python3
"""The gate: a commit may not add net canonical code units (AST statement
nodes) to the staged diff. Canonicalization is ast.parse — the AST is the
canonical form of Python, so whitespace, line-wrapping, comments, and string
contents are invisible to the count. A leading string constant in a
module/class/function body is a docstring — Python's comment — and is free,
like JS comments. else/elif are nested If nodes and
count as statements — collapsing an if/elif ladder into a dispatch table
saves their units, like the JS gate rewards structural changes. Only real
reductions or removals move the number. A staged file that parses at HEAD but fails the staged parse is
rejected (exit 2); a file unparseable on one side falls back to raw counting
(non-blank, non-comment lines) with a warning.
"""

import ast
import os
import re
import subprocess
import sys
from pathlib import Path

# Bodies whose first statement may be a docstring (Python's comment — free,
# like JS comments).
_DOC_BODIES = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)

# Count statement nodes. Returns None on a syntax error.
# The AST never contains comments, whitespace, or string contents, so
# reformatting and comment/string edits cost nothing. Docstrings are
# subtracted: a leading string constant in a module/class/function body.
def units(src: bytes) -> int | None:
    try:
        tree = ast.parse(src)
    except (SyntaxError, ValueError):
        return None
    n = 0
    for node in ast.walk(tree):
        if isinstance(node, ast.stmt):
            n += 1
        if isinstance(node, _DOC_BODIES) and node.body:
            first = node.body[0]
            if (
                isinstance(first, ast.Expr)
                and isinstance(first.value, ast.Constant)
                and isinstance(first.value.value, str)
            ):
                n -= 1
    return n

# Fallback for an unparseable side: non-blank, non-comment lines.
def raw_units(src: bytes) -> int:
    return sum(
        1
        for line in src.decode("utf8", "replace").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    )

# Bootstrap the pre-commit gate: create the hooks dir + pre-commit when
# missing (setting core.hooksPath when unset), append the gate line when the
# hook exists without it. Never edits existing lines.
def ensure_hook(root: str) -> None:
    try:
        hooks_dir = git(["config", "core.hooksPath"], cwd=root).decode().strip()
    except subprocess.CalledProcessError:
        hooks_dir = ""
    if not hooks_dir:
        git(["config", "core.hooksPath", ".githooks"], cwd=root)
        hooks_dir = ".githooks"
        print("code-budget-py: set core.hooksPath=.githooks", file=sys.stderr)
    hook = Path(root) / hooks_dir / "pre-commit"
    if not hook.exists():
        hook.parent.mkdir(parents=True, exist_ok=True)
        hook.write_text("#!/bin/sh\nset -e\ncode-budget-py\n")
        os.chmod(hook, 0o755)
        print(f"code-budget-py: created {hook}", file=sys.stderr)
    elif "code-budget-py" not in hook.read_text():
        with hook.open("a") as f:
            f.write("code-budget-py\n")
        print(f"code-budget-py: added gate line to {hook}", file=sys.stderr)

def git(args: list[str], cwd: str | None = None) -> bytes:
    return subprocess.run(
        ["git", *args], cwd=cwd, capture_output=True, check=True
    ).stdout

def read(root: str, ref: str, p: str) -> bytes:
    r = subprocess.run(
        ["git", "show", f"{ref}:{p}"], cwd=root, capture_output=True
    )
    return r.stdout if r.returncode == 0 else b""

def selftest() -> None:
    assert units(b"x = 1\n") == 1
    # if + b() + c() + elif-as-If + e()
    assert units(b"if a:\n    b()\n    c()\nelif d:\n        e()\n") == 5
    assert units(b"for i in range(3):\n    pass\n") == 2
    # dict literals are invisible (statements-only policy)
    assert units(b'd = {"a": 1}\n') == 1
    # docstring is Python's comment — free; def + pass
    assert units(b'def f():\n    """docs"""\n    pass\n') == 2
    # orphan string expression (not first in body) still costs
    assert units(b'x = 1\n"orphan"\n') == 2
    assert units(b"if") is None
    assert raw_units(b"# c\n\nx = 1\n") == 1

def main() -> None:
    if "--selftest" in sys.argv:
        selftest()
        return
    root = git(["rev-parse", "--show-toplevel"]).decode().rstrip("\n")
    ensure_hook(root)
    files = [
        p
        for p in git(
            ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=ADM", "-z"],
            cwd=root,
        ).decode().split("\0")
        if p.endswith(".py") and not any(re.search(r"test|generated", s) for s in p.split("/"))
    ]
    before = after = 0
    for p in files:
        h = units(read(root, "HEAD", p))
        s = units(read(root, "", p))  # empty ref = index: git show :<path>
        if s is None and h is not None:
            print(
                f"COMMIT REJECTED: {p} parses at HEAD but the staged version fails to parse — fix the syntax error; the budget cannot be measured otherwise.",
                file=sys.stderr,
            )
            sys.exit(2)
        if h is None or s is None:
            print(f"WARNING: {p} unparseable on one side — raw counting", file=sys.stderr)
        before += h if h is not None and s is not None else raw_units(read(root, "HEAD", p))
        after += s if h is not None and s is not None else raw_units(read(root, "", p))
    if after > before:
        print(
            f"COMMIT REJECTED: +{after - before} canonical code units (AST statement nodes after ast.parse canonicalization; comments, whitespace, and string contents are invisible). Reformatting and line-wrapping are invisible to the counter — find other code to reduce.",
            file=sys.stderr,
        )
        sys.exit(1)

if __name__ == "__main__":
    main()  # pragma: no cover
