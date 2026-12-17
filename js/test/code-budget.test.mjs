// tests/code-budget.test.mjs
// Locks the canonicalization semantics the code budget depends on: what the
// counter erases (single-statement braces, ASI, while/else), what it
// preserves (statement lists, dead top-levels, TS type braces), and the
// documented caveats (template-hole undercount, .cjs require, parse errors).

import { pass, fail, finish } from "./helpers.mjs";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { unitsText, canonicalUnitsJs, ensureHook } from "../code-budget.mjs";

// ── 1. Canonicalization erases single-statement block braces ──────────
const braceForms = [
  canonicalUnitsJs("if (a) { b(); }"),
  canonicalUnitsJs("if (a) b();"),
  canonicalUnitsJs("a && b();"),
];
if (braceForms.every((n) => n === braceForms[0])) {
  pass("single-statement block braces are invisible to the count");
} else {
  fail(`brace forms disagree: ${JSON.stringify(braceForms)}`);
}

// ── 2. else branches fold to ternaries ────────────────────────────────
if (
  canonicalUnitsJs("if (a) { b(); } else { c(); }") ===
  canonicalUnitsJs("a ? b() : c();")
) {
  pass("if/else and the ternary cost the same");
} else {
  fail("if/else vs ternary cost differs");
}

// ── 3. while loops fold to for loops ──────────────────────────────────
if (canonicalUnitsJs("while (i < 3) { i++; }") === canonicalUnitsJs("for (; i < 3;) i++;")) {
  pass("while and the equivalent for cost the same");
} else {
  fail("while vs for cost differs");
}

// ── 4. for-of single-statement body is brace-insensitive ──────────────
if (canonicalUnitsJs("for (const k of xs) { f(k); }") === canonicalUnitsJs("for (let k of xs) f(k);")) {
  pass("for-of single-statement body is brace-insensitive");
} else {
  fail("for-of brace forms disagree");
}

// ── 5. Arrow function bodies: block-return vs concise ─────────────────
if (canonicalUnitsJs("const f = () => { return x; };") === canonicalUnitsJs("const f = () => x;")) {
  pass("arrow block-return and concise body cost the same");
} else {
  fail("arrow body forms disagree");
}

// ── 6. ASI invariance: semicolons are re-emitted by canonicalization ──
if (canonicalUnitsJs("const a = 1\nconst b = 2;") === canonicalUnitsJs("const a = 1;\nconst b = 2;")) {
  pass("optional semicolons (ASI) are invisible to the count");
} else {
  fail("ASI forms disagree");
}

// ── 7. Growth in a multi-statement block IS visible ───────────────────
// Sequencing is OFF, so a statement list is not comma-joined: each added
// statement costs a unit. This is the property that makes the budget able
// to see real growth hiding inside blocks.
if (canonicalUnitsJs("if (a) { b(); c(); }") > canonicalUnitsJs("if (a) { b(); }")) {
  pass("adding a statement to a block increases the count");
} else {
  fail("a second statement in a block costs nothing — growth hides (sequences must be off)");
}

// ── 8. Growth in a function body IS visible ───────────────────────────
if (
  canonicalUnitsJs("function f() { b(); c(); }") >
  canonicalUnitsJs("function f() { b(); }")
) {
  pass("adding a statement to a function body increases the count");
} else {
  fail("a second statement in a function body costs nothing — growth hides (sequences must be off)");
}

// ── 9. DCE is off: dead top-levels still cost their units ─────────────
if (canonicalUnitsJs("const a = 1;") === 1) {
  pass("an unreferenced top-level const still costs its unit (unused: false)");
} else {
  fail("unreferenced top-level const does not cost 1 unit (DCE must be off)");
}
if (canonicalUnitsJs("function f() { return 1; }") === 1) {
  pass("an unreferenced top-level function still costs its units (unused: false)");
} else {
  fail("unreferenced top-level function does not cost 1 unit (DCE must be off)");
}
if (canonicalUnitsJs("const a = 1;\nconst b = 2;") === 2) {
  pass("two top-level consts cost two units (joinVars off)");
} else {
  fail(`two top-level consts cost ${canonicalUnitsJs("const a = 1;\nconst b = 2;")} units (joinVars must be off)`);
}

// ── 10. Strings, comments and regexes contribute nothing ──────────────
if (
  canonicalUnitsJs('const s = "};{";') === 1 &&
  canonicalUnitsJs("/* }; */ const a = 1;") === 1 &&
  canonicalUnitsJs("const r = /};/;") === 1
) {
  pass("; and { inside strings, comments and regexes are stripped");
} else {
  fail("; or { inside a string/comment/regex leaked into the count");
}

// ── 11. Documented undercount: ${} holes are stripped with the template ─
if (
  canonicalUnitsJs("const t = `${{a: 1}.a}`;") ===
  canonicalUnitsJs("const t = `x`;")
) {
  pass("code inside a ${} hole is stripped with the template (documented undercount)");
} else {
  fail("template-hole handling changed");
}

// ── 12. TypeScript: types are NOT stripped, so type braces count ──────
if (canonicalUnitsJs("const x: { a: number } = { a: 1 };", "input.ts") === 4) {
  pass("TS type braces count (types are preserved by the minifier)");
} else {
  fail(`TS type braces: expected 4, got ${canonicalUnitsJs("const x: { a: number } = { a: 1 };", "input.ts")}`);
}

// ── 13. TSX: block-return and concise body are equal ──────────────────
if (
  canonicalUnitsJs("const f = () => { return <div />; };", "input.tsx") ===
  canonicalUnitsJs("const f = () => <div />;", "input.tsx")
) {
  pass("TSX arrow block-return and concise body cost the same");
} else {
  fail("TSX arrow body forms disagree");
}

// ── 14. .cjs with require parses ──────────────────────────────────────
if (canonicalUnitsJs('module.exports = require("fs");', "input.cjs") === 1) {
  pass(".cjs with require parses and counts");
} else {
  fail(".cjs with require did not parse to 1 unit");
}

// ── 15. Parse errors return null; unitsText is the raw fallback ───────
if (canonicalUnitsJs("if (", "input.mjs") === null) {
  pass("a syntax error yields null, not a count");
} else {
  fail("a syntax error did not yield null");
}
if (unitsText("if (a) { b(); }") === 2) {
  pass("unitsText raw fallback counts the un-canonicalized text (2 units)");
} else {
  fail("unitsText raw fallback did not count 2 units");
}

// ── 16. ensureHook bootstraps the pre-commit gate ─────────────
const td = fs.mkdtempSync(path.join(os.tmpdir(), "cb-hook-"));
execFileSync("git", ["init", "-q"], { cwd: td });
ensureHook(td);
const hk = path.join(td, ".githooks", "pre-commit");
if (
  fs.existsSync(hk) &&
  fs.readFileSync(hk, "utf8").includes("npx code-budget") &&
  execFileSync("git", ["config", "core.hooksPath"], { cwd: td, encoding: "utf8" }).trim() === ".githooks"
) {
  pass("ensureHook creates .githooks/pre-commit and sets core.hooksPath");
} else {
  fail("ensureHook bootstrap failed");
}
ensureHook(td);
if (fs.readFileSync(hk, "utf8").split("npx code-budget").length === 2) {
  pass("ensureHook is idempotent");
} else {
  fail("ensureHook duplicated the gate line");
}
fs.rmSync(td, { recursive: true, force: true });
finish();
