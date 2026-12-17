# Code-Reduction Strategies

Goal: make the staged code-budget net `<= 0` using behavior-preserving reductions.

## Hard Rules

- Preserve behavior, public contracts, tests, validation, error handling, and security checks.
- Preserve the meaning of code comments. Move comments with the code they explain.
- Stage only files needed for the reduction.
- The gate measures staged files only — reductions that pay for this commit must be staged in the same commit.
- Never weaken the gate, skip hooks, delete tests, move code to hide growth, or add unrelated formatting churn.
- Do not target gate-excluded files to pay for the budget; their changes do not affect the staged net. See `code-budget.mjs` (same directory) for the current exclusions.

## When the Gate Rejects

A rejection has the form:

```text
COMMIT REJECTED: +N code units...
```

- `N` is the overage that must be removed from the staged diff.
- The primary/orchestrator agent should treat the message as a delegation trigger.
- If subagents are available, the primary agent should not read or execute this document directly.
- Spawn subagent(s) with read+execute permission to:
  1. read this file
  2. inspect the staged diff
  3. apply safe reductions until the staged net is `<= 0`
  4. stage only the intended files
  5. rerun `code-budget`
  6. report the new staged net
- If subagents are unavailable, follow this document directly.

## Code Units

Covered files: `*.mjs/js/cjs/jsx/ts/mts/cts/tsx` (excluding `*.d.ts`-style declaration files and any path segment matching `test`/`generated`).

Each file is canonicalized through Oxc before counting: no mangling, `compress` with `unused: false` (DCE of unreferenced top-levels off — a dead const must still cost its unit, or the count depends on the reference graph), `sequences: false` (statement lists are not comma-joined — otherwise any number of statements in one block costs one unit and growth hides in function bodies), and `joinVars: false` (declarations are not merged — otherwise `const a = 1; const b = 2;` becomes one declaration and costs one unit). The canonical text is then counted by a leftmost-wins regex that strips `//` and `/* */` comments, `'`/`"` string literals, backtick template text, and regex literals (a `/` starts a regex only where an expression can start: after `(`, `[`, `{`, `=`, `:`, `,`, `!`, `&`, `|`, `?`, `;`, an operator, the keywords `return`/`typeof`/`new`/`delete`/`void`/`case`/`throw`, or file start — so division is never misread).

Canonicalization erases these (never count on them to pay the budget):

- single-statement block braces (`if (a) { b(); }` → `a&&b();`)
- optional semicolons (ASI)
- `while` loops (folded to `for`)
- `else` branches (folded to ternaries)

Canonicalization preserves these (what the budget actually counts):

- every statement in a multi-statement block (sequencing is off)
- unused top-level declarations are NOT deleted (`unused: false`), so removing a dead const/function/import saves its units — one dead `import {x} from "…"` statement is 2 units
- TypeScript type annotations are not stripped; `{` inside a type counts

Known deviations from a full parser: code inside `${ }` substitution holes is stripped with the template and does not count, and a template nested inside a hole breaks backtick parity (two builder files in this repo); the per-file offset is constant, so it cancels in the staged-vs-HEAD comparison. `;`/`{` inside JSX text count (rare in this repo).

## Parse Failure

- A staged file that parses at HEAD but fails the staged parse is rejected with exit 2 — the budget cannot be measured until the syntax error is fixed.
- A file unparseable on one side (and parseable on the other) falls back to raw counting (`unitsText`) for that file, with a warning.

## Search Scope

Work outward from the staged commit. At each scope, inspect code block by block and apply the reduction priority below before moving farther out.

1. Files being committed.
2. Direct callers and dependencies.
3. Sibling files in the same directory.
4. Shared libraries or utilities used by those files.
5. Broader project areas only if closer layers cannot cover the difference.

## Reduction Priority

Use the first techniques that work. Stop when the staged net is `<= 0`.

1. **Remove dead code.** Delete unused imports, variables, functions, unreachable branches, obsolete shims, duplicate diagnostics, and dead feature flags.
2. **Consolidate repeated code.** Extract or parameterize a shared helper only when it removes more units than it adds.
3. **Replace a structure with a cheaper equivalent.** Use a smaller structure that passes the same tests and remains recognizable: parallel flags to one state value, manual loops to built-ins, condition ladders to tables or early exits, verbose wrappers to lighter value types.
4. **Remove redundant side effects.** Delete non-required progress logs, success summaries, repeated warnings, debug counters, and caches that are cheaply recomputed elsewhere.
5. **Inline single-caller reusable blocks.** Inline a function, method, or other reusable block only when it has exactly one real caller and is not public, exported, reflected, called dynamically, used as a test seam, or reused through a plugin/convention boundary.
6. **Simplify local logic.** Merge related guards, remove intermediate state, inline single-use values, replace nested control flow with early exits, and collapse obvious multi-step sequences.
7. **Last resort: statement-joining micro-reductions.** Only forms that survive canonicalization pay here: merging two real statements into one with a comma (sequencing is off, so a statement list is not auto-joined — this still saves 1 unit), or deleting a standalone no-op statement. Braceless single-statement blocks, semicolon omission, and formatting tweaks save 0 units — canonicalization already erases them. Syntactic rewrites of existing code cannot pay the budget; use #1–#6.

## Verify

1. Syntax-check changed files.
2. Run the repo linter.
3. Run the repo typechecker.
4. Run targeted tests for touched modules.
5. Run `code-budget`.
6. Commit only when the gate passes and the staged diff contains only intended changes.
