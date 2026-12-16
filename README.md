# code-budget

Commit gate: a commit may not add net canonical code units (`;` and `{` after
Oxc canonicalization, outside strings/templates/comments). Syntactic rewrites
are invisible to the counter — only real reductions or removals move the number.

One repo, one policy per language. Current packages:

| Language | Directory | Registry (GitLab, project) |
|----------|-----------|----------------------------|
| JS/TS    | `js/`     | npm — `code-budget`        |

## Using the JS package

```sh
# .npmrc
//code.progablab.com/api/v4/projects/19/packages/npm/:_authToken=<token>

npm i -D code-budget --registry=https://code.progablab.com/api/v4/projects/19/packages/npm/
```

Pre-commit hook:

```sh
code-budget
```

Or programmatically: `import { unitsText, canonicalUnitsJs } from "code-budget"`.

## CI/CD

Every push to `main` runs the test suite and publishes the next patch version
to the project's npm registry (registry latest + 1). No local publishing.

## Development

```sh
git config core.hooksPath .githooks  # enables the pre-push test hook
```
