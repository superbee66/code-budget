#!/usr/bin/env node
// The gate: a commit may not add net canonical code units ( ; and { ) to
// the staged diff. Each file is first canonicalized through Oxc (the same
// engine rs-js drives): no mangling, compress with DCE of unreferenced
// top-levels off (a dead const must still cost its unit, or the count
// depends on the reference graph) and statement sequencing off (otherwise
// any number of statements in one block become one comma list, so function
// bodies cost ~1 unit and growth hides). Canonicalization erases
// single-statement block braces, optional semicolons, while-loops (folded
// to for), and else branches (folded to ternaries) — brace/semicolon
// rewrites of existing code are invisible to the count. It does NOT erase
// statement lists: every statement in a multi-statement block still costs.
// Only real reductions or removals move the number. A staged file that
// parses at HEAD but fails the staged parse is rejected (exit 2); a file
// unparseable on one side falls back to raw counting with a warning.
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { minifySync } from "oxc-minify";
import { isMainModule } from "./is-main-module.mjs";
// Count code units: ; and { outside non-code spans. One leftmost-wins
// alternation strips single/double-quoted strings, backtick templates
// (code inside ${} holes is stripped with the template, and a template
// nested inside a hole breaks backtick parity — documented undercount),
// line/block comments, and regex literals. A / starts a regex only where
// an expression can start: after ( [ { = : , ! & | ? ; an operator, the
// keywords return/typeof/new/delete/void/case/throw, or file start — so
// division is never misread.
export const unitsText = (s) =>
  (
    s.replace(
      /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?:(?:^)|(?<=[{([=(:,!&|?;<>+\-*%~^]\s*|\b(?:return|typeof|new|delete|void|case|throw)\s*))\/(?:\\.|[^\/\\\n])*?\/[dgimsuvy]*/g,
      " "
    ).match(/[;{]/g)?.length || 0
  );
// Canonicalize through Oxc, then count the canonical text. Returns null
// when Oxc reports an Error-severity diagnostic.
export const canonicalUnitsJs = (s, p = "input.mjs") =>
  ((r) =>
    r.errors.some((e) => e.severity === "Error") ? null : unitsText(r.code))(
    minifySync(p, s, { mangle: false, compress: { unused: false, sequences: false } })
  );

const git = (a, o = {}) =>
  execFileSync("git", a, {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    ...o,
  });

if (isMainModule(import.meta.url)) {
  const strategies = fileURLToPath(new URL("./reduction-strategies.md", import.meta.url));
  const root = git(["rev-parse", "--show-toplevel"]).trimEnd();
  const files = git(
    ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=ADM", "-z"],
    { cwd: root }
  )
    .split("\0")
    .filter(
      (p) =>
        /\.(mjs|js|cjs|jsx|ts|mts|cts|tsx)$/i.test(p) &&
        !/\.d\.(ts|mts|cts|mjs)$/i.test(p) &&
        !p.split("/").some((s) => /test|generated/i.test(s))
    );
  const read = (ref, p) =>
    spawnSync("git", ["show", `${ref}:${p}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    }).stdout ?? "";
  let before = 0,
    after = 0;
  for (const p of files) {
    const h = canonicalUnitsJs(read("HEAD", p), p),
      s = canonicalUnitsJs(read("", p), p);
    if (s === null && h !== null)
      (console.error(
        `COMMIT REJECTED: ${p} parses at HEAD but the staged version fails to parse — fix the syntax error; the budget cannot be measured otherwise.`
      ),
        process.exit(2));
    if (h === null || s === null)
      console.error(`WARNING: ${p} unparseable by oxc on one side — raw counting`);
    before += h !== null && s !== null ? h : unitsText(read("HEAD", p)),
      after += h !== null && s !== null ? s : unitsText(read("", p));
  }
  if (after > before)
    (console.error(
      `COMMIT REJECTED: +${after - before} canonical code units (; and { after Oxc canonicalization, outside strings/templates/comments). Syntactic rewrites (braces, semicolons, commas) are invisible to the counter — find other code to reduce. Point some subagent(s) to ${strategies} for directions as to how other code might be reduced.`
    ),
      process.exit(1));
}
