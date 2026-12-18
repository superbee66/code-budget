# code-budget

## Usage

```sh
# .npmrc
@garage:registry=https://code.progablab.com/api/v4/groups/11/-/packages/npm/
//code.progablab.com/api/v4/groups/11/-/packages/npm/:_authToken=<token>

npm i -D @garage/code-budget
```

Python:

```sh
# ~/.netrc
machine code.progablab.com
login <user>
password <token>

pip install code-budget \
  --index-url https://code.progablab.com/api/v4/groups/11/-/packages/pypi/simple \
  --extra-index-url https://pypi.org/simple
```

Pre-commit hook:

```sh
npx code-budget
```

Or programmatically: `import { unitsText, canonicalUnitsJs } from "@garage/code-budget"`.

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

| Language | Directory | Registry (GitLab) |
|----------|-----------|-------------------|
| JS/TS    | `js/`     | npm — `@garage/code-budget` |
| Python   | `python/` | pypi — `code-budget` |

## CI/CD

Every push to `main` runs the test suite and publishes the next patch version
to the project's npm registry (registry latest + 1). No local publishing.

## Development

```sh
git config core.hooksPath .githooks  # enables the pre-push test hook
```
