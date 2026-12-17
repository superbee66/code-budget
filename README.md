# code-budget

Commit gate: a commit may not add net canonical code units (`;` and `{` after
Oxc canonicalization, outside strings/templates/comments). Syntactic rewrites
are invisible to the counter — only real reductions or removals move the number.

One repo, one policy per language. Current packages:

| Language | Directory | Registry (GitLab, project) |
|----------|-----------|----------------------------|
| JS/TS    | `js/`     | npm — `@garage/code-budget`|

## Using the JS package

```sh
# .npmrc
@garage:registry=https://code.progablab.com/api/v4/groups/11/-/packages/npm/
//code.progablab.com/api/v4/groups/11/-/packages/npm/:_authToken=<token>

npm i -D @garage/code-budget
```

Pre-commit hook:

```sh
code-budget
```

Or programmatically: `import { unitsText, canonicalUnitsJs } from "@garage/code-budget"`.

## CI/CD

Every push to `main` runs the test suite and publishes the next patch version
to the project's npm registry (registry latest + 1). No local publishing.

## Development

```sh
git config core.hooksPath .githooks  # enables the pre-push test hook
```
