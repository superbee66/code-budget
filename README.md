# code-budget

## Usage

```sh
npm i -D @progablab/code-budget
```

Python:

```sh
pip install code-budget
```

Pre-commit hook:

```sh
npx code-budget
```

Or programmatically: `import { unitsText, canonicalUnitsJs } from "@progablab/code-budget"`.

## What it does

A commit gate: a commit may not add net canonical code units. A unit is a
`;` or `{` in the staged diff, counted after Oxc canonicalization and outside
strings, templates, and comments. Canonicalization erases single-statement
block braces, optional semicolons, while-loops (folded to for), and else
branches (folded to ternaries) — so syntactic rewrites of existing code are
invisible to the count. Only real reductions or removals move the number.

A staged file that parses at HEAD but fails the staged parse is rejected
(exit 2); a file unparseable on one side falls back to raw counting with a
warning.

## Packages

One repo, one policy per language.

| Language | Directory | Registry |
|----------|-----------|----------|
| JS/TS    | `js/`     | npm — `@progablab/code-budget` |
| Python   | `python/` | PyPI — `code-budget` |

## CI/CD

Tests run on every push and pull request. A `vX.Y.Z` tag publishes both
packages at that version; pushes to other branches publish rc prereleases
(npm dist-tag `rc`, PEP 440 `rc`), which plain installs never pick up.
Publishing uses GitHub Actions OIDC trusted publishing — no tokens.

## Development

```sh
git config core.hooksPath .githooks  # enables the pre-push test hook
```
